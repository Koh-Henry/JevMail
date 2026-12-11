import { describe, expect, it } from 'vitest';
import { createLogger, safeLabel } from '../src/log.ts';

describe('logger', () => {
  it('writes one JSON line', () => {
    const lines: string[] = [];
    createLogger('info', (l) => lines.push(l)).event('info', 'scan', { count: 3 });
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] as string);
    expect(parsed).toMatchObject({ level: 'info', event: 'scan', count: 3 });
    expect(typeof parsed.time).toBe('string');
  });
  it('drops events below the level', () => {
    const lines: string[] = [];
    const log = createLogger('warn', (l) => lines.push(l));
    log.event('info', 'x');
    log.event('error', 'y');
    expect(lines).toHaveLength(1);
  });
  it('silent drops everything', () => {
    const lines: string[] = [];
    createLogger('silent', (l) => lines.push(l)).event('error', 'x');
    expect(lines).toHaveLength(0);
  });
  it('safeLabel strips unsafe characters and truncates', () => {
    expect(safeLabel('a b@c<d>.e-f_1')).toBe('abc' + 'd.e-f_1');
    expect(safeLabel('a'.repeat(100))).toHaveLength(40);
  });
});
