import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// A specifier as written in source. Relative, absolute and Windows drive paths and `#` subpath
// imports (the shared repo packages) are bundled; every other bare specifier stays external.
function isBundled(id: string): boolean {
  return (
    id.startsWith('.') || id.startsWith('/') || id.startsWith('#') || /^[a-zA-Z]:[\\/]/.test(id)
  );
}

// Builds the MCP server into one ESM file.
export default defineConfig({
  build: {
    ssr: fileURLToPath(new URL('src/main.ts', import.meta.url)),
    outDir: fileURLToPath(new URL('../../dist/mcp', import.meta.url)),
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rolldownOptions: {
      external: (id) => !isBundled(id),
      output: { format: 'esm', entryFileNames: 'server.js' },
    },
  },
  ssr: { target: 'node' },
});
