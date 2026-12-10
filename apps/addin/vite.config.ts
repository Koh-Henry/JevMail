import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { getHttpsServerOptions } from 'office-addin-dev-certs';
import { defineConfig, loadEnv } from 'vite';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

// Dev: https://localhost:3000 serves the task pane and proxies /api to the API on loopback.
// Build: emits dist/addin, which the API serves from the same origin in production.
export default defineConfig(async ({ command, mode }) => {
  const env = loadEnv(mode, repoRoot, 'API_');
  return {
    plugins: [react()],
    build: {
      outDir: fileURLToPath(new URL('../../dist/addin', import.meta.url)),
      emptyOutDir: true,
      rolldownOptions: {
        input: fileURLToPath(new URL('taskpane.html', import.meta.url)),
        output: {
          // Stable vendor code in its own chunks, so it stays cached across releases.
          // MSAL isn't listed: it's a lazy import that loads only on first sign-in.
          codeSplitting: {
            groups: [
              {
                name: 'react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              { name: 'zod', test: /node_modules[\\/]zod[\\/]/, priority: 30 },
              {
                name: 'fluent-icons',
                test: /node_modules[\\/]@fluentui[\\/]react-icons[\\/]/,
                priority: 20,
              },
              {
                name: 'fluent',
                test: /node_modules[\\/](@fluentui|@griffel|@floating-ui|tabster|keyborg|@swc[\\/]helpers)[\\/]/,
                priority: 10,
              },
            ],
          },
        },
      },
    },
    server: {
      port: 3000,
      strictPort: true,
      https: command === 'serve' ? await getHttpsServerOptions() : undefined,
      proxy: {
        '/api': `http://127.0.0.1:${env.API_PORT ?? '3001'}`,
      },
    },
  };
});
