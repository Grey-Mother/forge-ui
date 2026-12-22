import { askClaude } from './ask-claude.mjs';

/** How long a session that took comments may be silent before the dev server gives up on it. */
const QUIET_MS = 10 * 60_000;
const QUIET_NOTE = `The Claude session that took this went quiet for ${QUIET_MS / 60_000} minutes. It may be half done: look at the diff, then reply to ask again.`;

/**
 * A comment is an instruction to an agent: only this page may send or take one, never another site.
 * A browser says where a request comes from in one of these two, and curl sends neither.
 */
const isAllowed = ({ headers }) => {
  const { origin, 'sec-fetch-site': site = 'same-origin' } = headers;
  // Over https Vite speaks HTTP/2, which has no Host header.
  const host = headers.host ?? headers[':authority'];
  const own = [undefined, `http://${host}`, `https://${host}`];
  return site === 'same-origin' && own.includes(origin);
};

const isWait = ({ method, url }) => method === 'GET' && url === '/wait';

/** What the page can put on a pin. */
const isResult = (body) => typeof body?.id === 'string' && typeof body.note === 'string';

const readJson = async (req) => {
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req) text += chunk;
  return JSON.parse(text);
};

const refuse = (res, status, why) => {
  res.statusCode = status;
  res.end(why);
};

/** The comments of one dev server, and who is on them. */
// ponytail: in memory, so a dev-server restart drops the comments nobody took yet.
const newDesk = (server) => ({
  server,
  queue: [],
  /** The open requests of sessions that listen. */
  waiting: [],
  /** Handed to an open session, which has not answered them yet. */
  taken: [],
  /** An open session listens, or works on what it was handed and will listen again. */
  attended: false,
  busy: false,
  /** Runs out when the session has been silent for too long. */
  quiet: undefined,
  stop: new AbortController(),
});

const tellPage = ({ server }, result) => server.ws.send('comment:done', result);

/** Has Claude handle one comment, and tells the page how it went. */
async function ask(desk, comment) {
  const id = comment?.id;
  try {
    const cwd = `${desk.server.config.root}/src`;
    const note = await askClaude(comment, { cwd, signal: desk.stop.signal });
    tellPage(desk, { id, note });
  } catch (error) {
    const note = error instanceof Error ? error.message : 'no answer';
    tellPage(desk, { id, note, failed: true });
  }
}

/** Goes through the queue, one comment at a time, while no session is on it. */
async function work(desk) {
  if (desk.busy) return;
  desk.busy = true;
  while (!desk.attended && desk.queue.length) await ask(desk, desk.queue.shift());
  desk.busy = false;
}

/** The session went quiet: what it took has failed, and the rest is ours. */
function giveUp(desk) {
  for (const comment of desk.taken) {
    tellPage(desk, { id: comment?.id, note: QUIET_NOTE, failed: true });
  }
  desk.taken = [];
  desk.attended = desk.waiting.length > 0;
  work(desk);
}

/** The session was heard of: its time starts over. */
function heard(desk) {
  clearTimeout(desk.quiet);
  desk.quiet = setTimeout(giveUp, QUIET_MS, desk);
  desk.quiet.unref();
}

/** Gives the queue to the sessions that listen. */
function hand(desk) {
  if (!desk.queue.length || !desk.waiting.length) return;
  const body = JSON.stringify(desk.queue);
  desk.taken.push(...desk.queue);
  desk.queue = [];
  desk.waiting.forEach((res) => res.end(body));
  desk.waiting = [];
  heard(desk);
}

/** `GET /wait`: a session listens until there are comments. */
function listen(desk, res) {
  desk.waiting.push(res);
  desk.attended = true;
  heard(desk);
  res.on('close', () => {
    desk.waiting = desk.waiting.filter((other) => other !== res);
    if (res.writableEnded) return;
    // The session went away without an answer: the comments are ours again.
    desk.attended = desk.waiting.length > 0;
    work(desk);
  });
  hand(desk);
}

/** `POST /result`: a session says what it did about one comment. */
function takeResult(desk, body, res) {
  if (!isResult(body)) return refuse(res, 400, 'A result needs an id and a note.');
  const at = desk.taken.findIndex((comment) => comment?.id === body.id);
  if (at >= 0) desk.taken.splice(at, 1);
  heard(desk);
  tellPage(desk, body);
  res.end();
}

/** `POST /`: the page sends a comment. */
function takeComment(desk, body, res) {
  desk.queue.push(body);
  res.end(JSON.stringify({ listening: desk.waiting.length > 0 || !desk.attended }));
  hand(desk);
  work(desk);
}

async function handle(desk, req, res) {
  if (!isAllowed(req) || (!isWait(req) && req.method !== 'POST')) {
    return refuse(res, 403, "Comments come only from this dev server's own page.");
  }
  if (isWait(req)) return listen(desk, res);
  let body;
  try {
    body = await readJson(req);
  } catch {
    // Not JSON, or cut off midway: then nobody reads this.
    return refuse(res, 400, 'Not JSON.');
  }
  if (req.url === '/result') return takeResult(desk, body, res);
  takeComment(desk, body, res);
}

/**
 * Dev only: takes the comments of the page's comment mode (C) to Claude Code (README). It starts
 * Claude for them, one at a time, unless a session you have open listens for them itself:
 * `GET /__comments/wait` answers it once there are some, and `POST /__comments/result` tells the
 * page what it did.
 */
export function comments() {
  return {
    name: 'comments',
    apply: 'serve',
    configureServer(server) {
      const desk = newDesk(server);
      server.httpServer?.on('close', () => {
        desk.stop.abort();
        clearTimeout(desk.quiet);
      });
      server.middlewares.use('/__comments', (req, res) => handle(desk, req, res));
    },
  };
}
