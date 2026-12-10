import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TRIAGE_ROUTINE } from '../../apps/mcp/src/routine.ts';
import { JEVMAIL_MCP_VERSION } from '../../apps/mcp/src/version.ts';
import { findNpxCli, isAllowedSpec, nodeTooOldMessage } from '../../plugin/launcher.mjs';
import { MCP_REGISTRY_NAME } from '../mcpPackage.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readText = (p: string) => readFileSync(resolve(root, p), 'utf8');
const readJson = (p: string) => JSON.parse(readText(p));

describe('plugin.json', () => {
  const plugin = readJson('plugin/.claude-plugin/plugin.json');

  it('has the plugin version', () => {
    expect(plugin.name).toBe('jevmail');
    expect(plugin.version).toBe(JEVMAIL_MCP_VERSION);
  });

  it('gives every userConfig option a default', () => {
    for (const option of Object.values<{ default?: unknown; required?: boolean }>(
      plugin.userConfig,
    )) {
      expect(option.default).not.toBeUndefined();
      expect(option.required).toBe(false);
    }
    expect(plugin.userConfig.typesafe_api_key.sensitive).toBe(true);
  });
});

describe('.mcp.json', () => {
  const mcp = readJson('plugin/.mcp.json');
  const server = mcp.mcpServers.jevmail;

  it('launches the pinned package through the launcher', () => {
    expect(server.args).toEqual([
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a literal placeholder, not a template
      '${CLAUDE_PLUGIN_ROOT}/launcher.mjs',
      `jevmail@${JEVMAIL_MCP_VERSION}`,
    ]);
  });

  it('passes exactly the four settings as env', () => {
    expect(Object.keys(server.env).sort()).toEqual([
      'JEVMAIL_FLAG_P1',
      'JEVMAIL_SCAN_LIMIT',
      'JEVMAIL_VIP_SENDERS',
      'TYPESAFE_API_KEY',
    ]);
  });
});

describe('skill and marketplace', () => {
  it('SKILL.md carries the routine verbatim', () => {
    const skill = readText('plugin/skills/triage-inbox/SKILL.md');
    expect(skill).toContain(TRIAGE_ROUTINE);
    expect(skill).toContain('name: triage-inbox');
  });

  it('marketplace points at ./plugin', () => {
    expect(readJson('.claude-plugin/marketplace.json').plugins[0].source).toBe('./plugin');
  });
});

describe('server.json', () => {
  const server = readJson('server.json');

  it('matches the npm mcpName', () => {
    expect(server.name).toBe(MCP_REGISTRY_NAME);
  });

  it('keeps descriptions within 100 characters', () => {
    expect(server.description.length).toBeLessThanOrEqual(100);
    for (const env of server.packages[0].environmentVariables) {
      expect(env.description.length).toBeLessThanOrEqual(100);
      expect(env.isRequired).toBe(false);
      expect(env.format).toBe('string');
    }
  });

  it('marks only the API key secret', () => {
    const secret = server.packages[0].environmentVariables
      .filter((e: { isSecret: boolean }) => e.isSecret)
      .map((e: { name: string }) => e.name);
    expect(secret).toEqual(['TYPESAFE_API_KEY']);
  });
});

describe('launcher', () => {
  it('reproduces the Node-too-old text', () => {
    expect(nodeTooOldMessage('20.11.0')).toBe(
      'JevMail needs Node.js 22 or later (found 20.11.0). Install the current LTS from https://nodejs.org, then restart your AI app.',
    );
  });

  it('only allows pinned jevmail specs', () => {
    expect(isAllowedSpec('jevmail@0.1.0')).toBe(true);
    expect(isAllowedSpec('jevmail@latest')).toBe(false);
    expect(isAllowedSpec('evil@1.0.0')).toBe(false);
  });

  it('finds npx-cli next to node on Windows', () => {
    expect(
      findNpxCli('C:\\Program Files\\nodejs\\node.exe', 'win32', (p) => p.endsWith('npx-cli.js')),
    ).toBe('C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js');
  });

  it('finds npx-cli under lib on POSIX, or null', () => {
    expect(findNpxCli('/usr/local/bin/node', 'linux', (p) => p.endsWith('npx-cli.js'))).toBe(
      '/usr/local/lib/node_modules/npm/bin/npx-cli.js',
    );
    expect(findNpxCli('/usr/local/bin/node', 'linux', () => false)).toBeNull();
  });
});
