import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { JEVMAIL_MCP_VERSION } from '../apps/mcp/src/version.ts';
import { buildMcpPackageJson, findExternalImports } from './mcpPackage.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = `${root}dist/mcp`;

await build({ configFile: `${root}apps/mcp/vite.config.ts`, logLevel: 'warn' });

await mkdir(`${outDir}/bin`, { recursive: true });
await copyFile(`${root}apps/mcp/bin/jevmail.js`, `${outDir}/bin/jevmail.js`);
await copyFile(`${root}apps/mcp/README.md`, `${outDir}/README.md`);
await copyFile(`${root}LICENSE`, `${outDir}/LICENSE`);

const rootPackage = JSON.parse(await readFile(`${root}package.json`, 'utf8'));
const packageJson = buildMcpPackageJson(rootPackage, JEVMAIL_MCP_VERSION);
await writeFile(`${outDir}/package.json`, `${JSON.stringify(packageJson, null, 2)}\n`);

const code = await readFile(`${outDir}/server.js`, 'utf8');
const declared = new Set([
  ...Object.keys(packageJson.dependencies as Record<string, string>),
  ...Object.keys(packageJson.optionalDependencies as Record<string, string>),
]);
const external = findExternalImports(code);
const undeclared = external.filter((name) => !declared.has(name));
if (undeclared.length > 0) {
  console.error(
    `dist/mcp/server.js imports packages that are not declared: ${undeclared.join(', ')}`,
  );
  process.exit(1);
}
console.log(`built dist/mcp/server.js (${(code.length / 1024).toFixed(0)} KB)`);
console.log(`external imports: ${external.join(', ')}`);
