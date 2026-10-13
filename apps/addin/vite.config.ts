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
