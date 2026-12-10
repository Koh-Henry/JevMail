// Starts the pinned jevmail npm package through npx. stdout belongs to the MCP channel,
// so this file only ever writes to stderr.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MIN_NODE_MAJOR = 22;

/** @param {string} version */
export function nodeTooOldMessage(version) {
  return `JevMail needs Node.js ${MIN_NODE_MAJOR} or later (found ${version}). Install the current LTS from https://nodejs.org, then restart your AI app.`;
}

/** @param {string} spec */
export function isAllowedSpec(spec) {
  return /^jevmail@\d+\.\d+\.\d+$/.test(spec);
}

/**
 * @param {string} execPath
 * @param {string} platform
 * @param {(p: string) => boolean} exists
 * @returns {string | null}
 */
export function findNpxCli(execPath, platform, exists) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const dir = p.dirname(execPath);
  const candidates =
    platform === 'win32'
      ? [p.join(dir, 'node_modules', 'npm', 'bin', 'npx-cli.js')]
      : [p.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js')];
  for (const candidate of candidates) {
    if (exists(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function main() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < MIN_NODE_MAJOR) {
    console.error(nodeTooOldMessage(process.versions.node));
    process.exit(1);
  }
  const spec = process.argv[2] ?? '';
  if (!isAllowedSpec(spec)) {
    console.error('JevMail launcher: expected a pinned package such as jevmail@0.1.0.');
    process.exit(1);
  }
  const npxCli = findNpxCli(process.execPath, process.platform, existsSync);
  const child = npxCli
    ? spawn(process.execPath, [npxCli, '-y', spec], { stdio: 'inherit' })
    : spawn('npx', ['-y', spec], { stdio: 'inherit', shell: process.platform === 'win32' });
  child.on('error', (error) => {
    console.error(`JevMail launcher: could not start npx (${error.message}).`);
    process.exit(1);
  });
  child.on('exit', (code) => {
    process.exit(code ?? 1);
  });
  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
    process.on(signal, () => {
      child.kill(signal);
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
