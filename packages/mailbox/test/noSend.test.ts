import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const FORBIDDEN = /\/send\b|sendMail|createReplyAll|Mail\.Send/;

function tsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsFiles(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

describe('JevMail never sends mail', () => {
  const files = ['packages/mailbox/src', 'packages/jev/src', 'apps/mcp/src'].flatMap((d) =>
    tsFiles(join(ROOT, d)),
  );

  it('scans the mailbox sources', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [f.slice(ROOT.length + 1), f]))('%s has no send call', (_name, file) => {
    expect(readFileSync(file as string, 'utf8')).not.toMatch(FORBIDDEN);
  });
});
