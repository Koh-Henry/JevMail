import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JEVMAIL_PUBLIC_CLIENT_ID } from '../apps/mcp/src/auth/clientId.ts';
import { JEVMAIL_MCP_VERSION } from '../apps/mcp/src/version.ts';
import { releaseProblems, versionMismatches } from './versions.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (relative: string): unknown =>
  JSON.parse(readFileSync(path.join(root, relative), 'utf8'));

const problems = versionMismatches(JEVMAIL_MCP_VERSION, {
  pluginJson: readJson('plugin/.claude-plugin/plugin.json'),
  mcpJson: readJson('plugin/.mcp.json'),
  serverJson: readJson('server.json'),
});
if (process.argv.includes('--release')) {
  problems.push(
    ...releaseProblems(JEVMAIL_PUBLIC_CLIENT_ID, process.env.GITHUB_REF_NAME, JEVMAIL_MCP_VERSION),
  );
}
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
