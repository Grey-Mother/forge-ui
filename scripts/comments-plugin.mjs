import { askClaude } from './ask-claude.mjs';

/** How long a session that took comments may be silent before the dev server gives up on it. */
const QUIET_MS = 10 * 60_000;
const QUIET_NOTE =
  'The Claude session that took this went quiet for 10 minutes. It may be half done: look at the diff, then reply to ask again.';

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

const readJson = async (req) => {
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req) text += chunk;
  return JSON.parse(text);
};

/**
 * Dev only: takes the comments of the page's comment mode (C) to Claude Code (README). It starts
 * Claude for them, one at a time, unless a session you have open listens for them itself:
 * `GET /__comments/wait` answers it once there are some, and `POST /__comments/result` tells the
 * page what it did.
 */
export function comments() {
  // ponytail: in memory, so a dev-server restart drops the comments nobody took yet.
  let queue = [];
  let waiting = [];
  /** Handed to an open session, which has not answered them yet. */
  let taken = [];
  /** An open session listens, or works on what it was handed and will listen again. */
  let attended = false;
  let busy = false;
  return {
    name: 'comments',
    apply: 'serve',
    configureServer(server) {
      const stop = new AbortController();
      let quiet;
      server.httpServer?.on('close', () => {
        stop.abort();
        clearTimeout(quiet);
      });
      const work = async () => {
        if (busy || attended || !queue.length) return;
        busy = true;
        const comment = queue.shift();
        const id = comment?.id;
        try {
          const cwd = `${server.config.root}/src`;
          const note = await askClaude(comment, { cwd, signal: stop.signal });
          server.ws.send('comment:done', { id, note });
        } catch (error) {
          const note = error instanceof Error ? error.message : 'no answer';
          server.ws.send('comment:done', { id, note, failed: true });
        }
        busy = false;
        work();
      };
      const giveUp = () => {
        for (const comment of taken) {
          server.ws.send('comment:done', { id: comment?.id, note: QUIET_NOTE, failed: true });
        }
        taken = [];
        attended = waiting.length > 0;
        work();
      };
      /** The session was heard of: its time starts over. */
      const heard = () => {
        clearTimeout(quiet);
        quiet = setTimeout(giveUp, QUIET_MS);
        quiet.unref();
      };
      const hand = () => {
        if (!queue.length || !waiting.length) return;
        const body = JSON.stringify(queue);
        taken.push(...queue);
        queue = [];
        waiting.forEach((res) => res.end(body));
        waiting = [];
        heard();
      };
      const listen = (res) => {
        waiting.push(res);
        attended = true;
        heard();
        res.on('close', () => {
          waiting = waiting.filter((other) => other !== res);
          if (res.writableEnded) return;
          // The session went away without an answer: the comments are ours again.
          attended = waiting.length > 0;
          work();
        });
        hand();
      };
      server.middlewares.use('/__comments', async (req, res) => {
        const isWait = req.method === 'GET' && req.url === '/wait';
        if (!isAllowed(req) || (!isWait && req.method !== 'POST')) {
          res.statusCode = 403;
          return res.end("Comments come only from this dev server's own page.");
        }
        if (isWait) return listen(res);
        let body;
        try {
          body = await readJson(req);
        } catch {
          // Not JSON, or cut off midway: then nobody reads this.
          res.statusCode = 400;
          return res.end('Not JSON.');
        }
        if (req.url === '/result') {
          const at = taken.findIndex((comment) => comment?.id === body?.id);
          if (at >= 0) taken.splice(at, 1);
          heard();
          server.ws.send('comment:done', body);
          return res.end();
        }
        queue.push(body);
        res.end(JSON.stringify({ listening: waiting.length > 0 || !attended }));
        hand();
        work();
      });
    },
  };
}
