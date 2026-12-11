import { describe, expect, it } from 'vitest';
import type { SecureStore } from '../src/auth/secureStore.ts';
import { createLogger } from '../src/log.ts';
import { resolveTypeSafeKey } from '../src/typesafeKey.ts';

function store(value: string | null): SecureStore {
  return {
    cachePlugin: {} as SecureStore['cachePlugin'],
    readKey: async () => value,
    writeKey: async () => {},
    clearKey: async () => {},
  };
}

describe('resolveTypeSafeKey', () => {
  it('prefers the env key', async () => {
    expect(await resolveTypeSafeKey('env-k', store('stored-k'))).toEqual({
      key: 'env-k',
      source: 'env',
    });
  });
  it('falls back to the stored key', async () => {
    expect(await resolveTypeSafeKey(null, store('stored-k'))).toEqual({
      key: 'stored-k',
      source: 'stored',
    });
    expect(await resolveTypeSafeKey('  ', store('stored-k'))).toEqual({
      key: 'stored-k',
      source: 'stored',
    });
  });
  it('returns none for a blank stored key', async () => {
    expect(await resolveTypeSafeKey(null, store('   '))).toEqual({ key: null, source: 'none' });
  });
  it('works without a store', async () => {
    expect(await resolveTypeSafeKey('e', null)).toEqual({ key: 'e', source: 'env' });
    expect(await resolveTypeSafeKey(null, null)).toEqual({ key: null, source: 'none' });
  });
  it('falls back to none and logs once when the stored key is unreadable', async () => {
    const lines: string[] = [];
    const failing: SecureStore = {
      ...store(null),
      readKey: async () => {
        throw Object.assign(new Error('secret-ish message'), { name: 'PersistenceError' });
      },
    };
    const result = await resolveTypeSafeKey(
      null,
      failing,
      createLogger('warn', (l) => lines.push(l)),
    );
    expect(result).toEqual({ key: null, source: 'none', unreadable: true });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] as string)).toMatchObject({
      level: 'warn',
      event: 'typesafe_key.unreadable',
      errName: 'PersistenceError',
    });
    expect(lines[0]).not.toContain('secret-ish');
    expect(await resolveTypeSafeKey(null, failing)).toEqual({
      key: null,
      source: 'none',
      unreadable: true,
    });
  });
});
