import { askClaude } from './ask-claude.mjs';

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
  /** An open session listens, or works on what it was handed and will listen again. */
  let attended = false;
  let busy = false;
  const hand = () => {
    if (!queue.length || !waiting.length) return;
    const body = JSON.stringify(queue);
    queue = [];
    waiting.forEach((res) => res.end(body));
    waiting = [];
  };
  return {
    name: 'comments',
    apply: 'serve',
    configureServer(server) {
      const stop = new AbortController();
      server.httpServer?.on('close', () => stop.abort());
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
      server.middlewares.use('/__comments', async (req, res) => {
        if (req.method === 'GET' && req.url === '/wait') {
          waiting.push(res);
          attended = true;
          res.on('close', () => {
            waiting = waiting.filter((other) => other !== res);
            if (res.writableEnded) return;
            // The session went away without an answer: the comments are ours again.
            attended = waiting.length > 0;
            work();
          });
          return hand();
        }
        // A comment is an instruction to an agent: take one only from this page, never another site.
        const { origin } = req.headers;
        if (req.method !== 'POST' || (origin && new URL(origin).host !== req.headers.host)) {
          res.statusCode = 403;
          return res.end("Comments come only from this dev server's own page.");
        }
        let text = '';
        req.setEncoding('utf8');
        for await (const chunk of req) text += chunk;
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          res.statusCode = 400;
          return res.end('Not JSON.');
        }
        if (req.url === '/result') {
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
