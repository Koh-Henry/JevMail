import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ICachePlugin } from '@azure/msal-node';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type ExtensionsApi,
  openSecureStore,
  type SecretPersistence,
} from '../src/auth/secureStore.ts';

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(path.join(os.tmpdir(), 'jevmail-ss-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function persistenceError(code: string): Error {
  // Same shape as msal-node-extensions PersistenceError.createFileSystemError
  return Object.assign(new Error(`${code}: boom`), { name: 'PersistenceError', errorCode: code });
}

function fakeApi(
  opts: { verify?: boolean; failCreate?: boolean; loadError?: Error; deleteError?: Error } = {},
) {
  const store = new Map<string, string>();
  const plugin = { beforeCacheAccess: async () => {}, afterCacheAccess: async () => {} };
  const created: { cachePath: string; serviceName: string; accountName: string }[] = [];
  const api: ExtensionsApi = {
    async createPersistence(options) {
      if (opts.failCreate) throw new Error('no keychain');
      created.push(options);
      const p: SecretPersistence = {
        async save(v) {
          store.set(options.accountName, v);
        },
        async load() {
          const v = store.get(options.accountName);
          if (v === undefined && opts.loadError) throw opts.loadError;
          return v ?? null;
        },
        async delete() {
          if (opts.deleteError) throw opts.deleteError;
          return store.delete(options.accountName);
        },
        async verifyPersistence() {
          return opts.verify ?? true;
        },
      };
      return p;
    },
    createCachePlugin: () => plugin as unknown as ICachePlugin,
  };
  return { api, plugin, created };
}

describe('openSecureStore', () => {
  it('returns null when loadApi rejects', async () => {
    expect(
      await openSecureStore(tmp(), async () => {
        throw new Error('missing native');
      }),
    ).toBeNull();
  });
  it('returns null when createPersistence throws', async () => {
    const { api } = fakeApi({ failCreate: true });
    expect(await openSecureStore(tmp(), async () => api)).toBeNull();
  });
  it('returns null when verification fails', async () => {
    const { api } = fakeApi({ verify: false });
    expect(await openSecureStore(tmp(), async () => api)).toBeNull();
  });
  it('round-trips the key and clears it', async () => {
    const { api } = fakeApi();
    const s = await openSecureStore(tmp(), async () => api);
    expect(s).not.toBeNull();
    expect(await s?.readKey()).toBeNull();
    await s?.writeKey('ts-123');
    expect(await s?.readKey()).toBe('ts-123');
    await s?.clearKey();
    expect(await s?.readKey()).toBeNull();
  });
  it('treats an empty stored value as no key', async () => {
    const { api } = fakeApi();
    const s = await openSecureStore(tmp(), async () => api);
    await s?.writeKey('');
    expect(await s?.readKey()).toBeNull();
  });
  it('treats a missing key file as no key and clears it without error', async () => {
    const missing = persistenceError('ENOENT');
    const { api } = fakeApi({ loadError: missing, deleteError: missing });
    const s = await openSecureStore(tmp(), async () => api);
    expect(await s?.readKey()).toBeNull();
    await expect(s?.clearKey()).resolves.toBeUndefined();
  });
  it('does not swallow other read or delete errors', async () => {
    const bad = persistenceError('EPERM');
    const { api } = fakeApi({ loadError: bad, deleteError: bad });
    const s = await openSecureStore(tmp(), async () => api);
    await expect(s?.readKey()).rejects.toBe(bad);
    await expect(s?.clearKey()).rejects.toBe(bad);
    const generic = new Error('ENOENT');
    const { api: api2 } = fakeApi({ loadError: generic });
    const s2 = await openSecureStore(tmp(), async () => api2);
    await expect(s2?.readKey()).rejects.toBe(generic);
  });
  it('exposes the cache plugin and uses the expected names', async () => {
    const { api, plugin, created } = fakeApi();
    const dir = tmp();
    const s = await openSecureStore(dir, async () => api);
    expect(s?.cachePlugin).toBe(plugin);
    expect(created.map((c) => [path.basename(c.cachePath), c.serviceName, c.accountName])).toEqual([
      ['msal-cache.bin', 'JevMail', 'msal-cache'],
      ['typesafe-key.bin', 'JevMail', 'typesafe-key'],
    ]);
  });
  it('creates the data folder', async () => {
    const { api } = fakeApi();
    const dir = path.join(tmp(), 'a', 'b');
    await openSecureStore(dir, async () => api);
    expect(existsSync(dir)).toBe(true);
  });
});
