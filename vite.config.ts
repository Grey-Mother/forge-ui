/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { comments } from './scripts/comments-plugin.mjs';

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
        '^/mcp$': { target: forge, changeOrigin: true },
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
