/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { comments } from './scripts/comments-plugin.mjs';
import { scaleQuery, scaleValue } from './src/lib/scale';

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
    css: {
      postcss: {
        plugins: [
          {
            postcssPlugin: 'ui-scale',
            // NOTE: `Once`, so a value is scaled one time: PostCSS visits what a visitor changed again.
            Once(root) {
              root.walkAtRules(/^(media|container)$/, (rule) => {
                rule.params = scaleQuery(rule.params);
              });
              root.walkDecls((decl) => {
                // NOTE: a registered property's initial value may not use a variable.
                const { parent } = decl;
                const isRegistered =
                  parent?.type === 'atrule' && 'name' in parent && parent.name === 'property';
                if (!isRegistered) decl.value = scaleValue(decl.value);
              });
            },
          },
        ],
      },
    },
    // The voice of the tour (src/lib/voice.worker.ts) is an ES module.
    worker: { format: 'es' },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '^/mcp$': { target: forge, changeOrigin: true },
        '^/(oauth|\\.well-known)/': { target: forge, changeOrigin: true },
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
