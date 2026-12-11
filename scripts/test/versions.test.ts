import { describe, expect, it } from 'vitest';
import { releaseProblems, versionMismatches } from '../versions.ts';

const mcp = (v: string) => ({
  mcpServers: { jevmail: { args: ['x/launcher.mjs', `jevmail@${v}`] } },
});
const server = (v: string) => ({ version: v, packages: [{ version: v }] });

describe('versionMismatches', () => {
  it('is empty when everything agrees', () => {
    expect(
      versionMismatches('0.1.0', {
        pluginJson: { version: '0.1.0' },
        mcpJson: mcp('0.1.0'),
        serverJson: server('0.1.0'),
      }),
    ).toEqual([]);
  });

  it('names plugin.json when its version differs', () => {
    const problems = versionMismatches('0.1.0', {
      pluginJson: { version: '0.1.1' },
      mcpJson: mcp('0.1.0'),
      serverJson: server('0.1.0'),
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('plugin.json');
  });

  it('reports .mcp.json and server.json mismatches', () => {
    const problems = versionMismatches('0.1.0', {
      pluginJson: { version: '0.1.0' },
      mcpJson: mcp('0.2.0'),
      serverJson: { version: '0.3.0', packages: [{ version: '0.4.0' }] },
    });
    expect(problems).toHaveLength(3);
  });
});

describe('releaseProblems', () => {
  it('reports an empty client id', () => {
    expect(releaseProblems('', 'mcp-v0.1.0', '0.1.0')).toEqual([
      'JEVMAIL_PUBLIC_CLIENT_ID is empty',
    ]);
  });

  it('reports a mismatched tag', () => {
    expect(releaseProblems('id', 'mcp-v0.2.0', '0.1.0')).toEqual([
      'tag mcp-v0.2.0 does not match mcp-v0.1.0',
    ]);
  });

  it('accepts a good client id and no tag', () => {
    expect(releaseProblems('id', undefined, '0.1.0')).toEqual([]);
  });
});
