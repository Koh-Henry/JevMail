import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { TriageInboxOutputSchema } from '#contracts';
import { JEVMAIL_MCP_VERSION } from '../apps/mcp/src/version.ts';

const NPM_TIMEOUT_MS = 120_000;
const SESSION_TIMEOUT_MS = 30_000;
const EXPECTED_TOOLS = 7;

const root = fileURLToPath(new URL('..', import.meta.url));
const nodeFlag = process.argv.indexOf('--node');
const nodeBinary =
  nodeFlag >= 0 ? (process.argv[nodeFlag + 1] ?? process.execPath) : process.execPath;

function quote(arg: string): string {
  return `"${arg.replaceAll('"', '\\"')}"`;
}

function run(
  command: string,
  args: string[],
  options: { shell?: boolean; timeoutMs: number },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = options.shell
      ? spawn([command, ...args].map(quote).join(' '), {
          shell: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      : spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Timed out after ${options.timeoutMs} ms: ${command} ${args.join(' ')}`));
    }, options.timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} ${args.join(' ')} exited with ${code}\n${stderr}`));
    });
  });
}

function npm(args: string[]): Promise<string> {
  const execPath = process.env.npm_execpath;
  if (execPath) {
    return run(process.execPath, [execPath, ...args], { timeoutMs: NPM_TIMEOUT_MS });
  }
  return run('npm', args, { shell: process.platform === 'win32', timeoutMs: NPM_TIMEOUT_MS });
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function session(binPath: string, dataDir: string): Promise<void> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'TYPESAFE_API_KEY') env[key] = value;
  }
  env.JEVMAIL_DEMO = 'true';
  env.JEVMAIL_DATA_DIR = dataDir;
  const transport = new StdioClientTransport({ command: nodeBinary, args: [binPath], env });
  const client = new Client({ name: 'jevmail-smoke', version: '0.0.0' });
  let timedOut = false;
  // Closing the client closes the transport, which ends the child and fails any pending request.
  const timer = setTimeout(() => {
    timedOut = true;
    void client.close().catch(() => undefined);
  }, SESSION_TIMEOUT_MS);
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert(
      tools.length === EXPECTED_TOOLS,
      `expected ${EXPECTED_TOOLS} tools, got ${tools.length}`,
    );
    const triage = await client.callTool({ name: 'triage_inbox', arguments: {} });
    assert(!triage.isError, 'triage_inbox returned an error');
    const output = TriageInboxOutputSchema.parse(triage.structuredContent);
    const first = output.messages[0];
    assert(first, 'triage_inbox returned no messages');
    const read = await client.callTool({
      name: 'read_message',
      arguments: { messageId: first.messageId },
    });
    assert(!read.isError, 'read_message returned an error');
  } catch (error) {
    if (timedOut) throw new Error('MCP session timed out');
    throw error;
  } finally {
    clearTimeout(timer);
    await client.close().catch(() => undefined);
  }
}

async function main(): Promise<void> {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'jevmail-smoke-'));
  try {
    const packOutput = await npm([
      'pack',
      path.join(root, 'dist', 'mcp'),
      '--pack-destination',
      tmp,
      '--json',
    ]);
    const tarballName = (JSON.parse(packOutput) as { filename: string }[])[0]?.filename;
    assert(tarballName, 'npm pack reported no tarball');
    const tarball = path.join(tmp, path.basename(tarballName));
    const appDir = path.join(tmp, 'app');
    await mkdir(appDir, { recursive: true });
    await npm([
      'install',
      tarball,
      '--prefix',
      appDir,
      '--no-audit',
      '--no-fund',
      '--ignore-scripts',
    ]);
    const binPath = path.join(appDir, 'node_modules', 'jevmail', 'bin', 'jevmail.js');
    const version = (
      await run(nodeBinary, [binPath, '--version'], { timeoutMs: SESSION_TIMEOUT_MS })
    ).trim();
    assert(
      version === JEVMAIL_MCP_VERSION,
      `--version printed "${version}", expected ${JEVMAIL_MCP_VERSION}`,
    );
    await session(binPath, path.join(tmp, 'data'));
    console.log('smoke ok');
  } finally {
    await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(
      (error) => {
        console.error(`Couldn't remove ${tmp}: ${error instanceof Error ? error.message : error}`);
      },
    );
  }
}

try {
  await main();
  process.exit(0);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
