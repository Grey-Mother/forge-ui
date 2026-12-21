/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import { askClaude } from './scripts/ask-claude.mjs';

type Answer = Parameters<Connect.NextHandleFunction>[1];

/**
 * Dev only: takes the comments of the page's comment mode (C) to Claude Code (README). It starts
 * Claude for them, one at a time, unless a session you have open listens for them itself:
 * `GET /__comments/wait` answers it once there are some, and `POST /__comments/result` tells the
 * page what it did.
 */
function comments(): Plugin {
  // ponytail: in memory, so a dev-server restart drops the comments nobody took yet.
  let queue: unknown[] = [];
  let waiting: Answer[] = [];
  /** An open session listens, or works on what it was handed and will listen again. */
  let attended = false;
  let busy = false;
  const hand = (): void => {
    if (!queue.length || !waiting.length) return;
    const body: string = JSON.stringify(queue);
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
      const work = async (): Promise<void> => {
        if (busy || attended || !queue.length) return;
        busy = true;
        const comment: unknown = queue.shift();
        const id: unknown =
          typeof comment === 'object' && comment && 'id' in comment ? comment.id : undefined;
        try {
          const cwd = `${server.config.root}/src`;
          const note: string = await askClaude(comment, { cwd, signal: stop.signal });
          server.ws.send('comment:done', { id, note });
        } catch (error) {
          const note: string = error instanceof Error ? error.message : 'no answer';
          server.ws.send('comment:done', { id, note, failed: true });
        }
        busy = false;
        void work();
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
            void work();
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
        let body: unknown;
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
        void work();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', ['FORGE_', 'COMPANY_']);
  // The browser calls /api on this origin, so forge needs no CORS. FORGE_API_URL says where forge is.
  const forge = env.FORGE_API_URL || 'http://localhost:4500';
  return {
    plugins: [
      react(),
      tailwindcss(),
      comments(),
      {
        // Dev only: the built page stays empty, for nginx to fill in (docker/default.conf.template).
        name: 'company-name',
        apply: 'serve',
        transformIndexHtml: (html) =>
          html.replace(
            '<meta name="company" content=""',
            () => `<meta name="company" content="${env.COMPANY_NAME ?? ''}"`,
          ),
      },
    ],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: forge,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
    test: {
      projects: [
        {
          extends: true,
          test: {
            name: 'unit',
            include: ['{src,scripts}/**/*.test.{ts,tsx,mjs}'],
            environment: 'jsdom',
            globals: true,
            setupFiles: ['src/test/setup.ts'],
            css: false,
          },
        },
        // The built image in front of a real forge: `pnpm devstack --app-image <image>` first.
        { test: { name: 'integration', include: ['tests/integration/**/*.test.ts'] } },
      ],
    },
  };
});
