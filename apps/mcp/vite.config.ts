import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Builds the MCP server into one ESM file. Shared #packages are bundled; third-party packages stay external.
export default defineConfig({
  build: {
    ssr: fileURLToPath(new URL('src/main.ts', import.meta.url)),
    outDir: fileURLToPath(new URL('../../dist/mcp', import.meta.url)),
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rolldownOptions: {
      output: { format: 'esm', entryFileNames: 'server.js' },
    },
  },
  ssr: { target: 'node' },
});
