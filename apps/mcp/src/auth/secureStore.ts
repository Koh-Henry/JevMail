import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { ICachePlugin } from '@azure/msal-node';

export interface SecretPersistence {
  save(value: string): Promise<void>;
  load(): Promise<string | null>;
  delete(): Promise<boolean>;
  verifyPersistence(): Promise<boolean>;
}

export interface ExtensionsApi {
  createPersistence(options: {
    cachePath: string;
    serviceName: string;
    accountName: string;
  }): Promise<SecretPersistence>;
  createCachePlugin(persistence: SecretPersistence): ICachePlugin;
}

export interface SecureStore {
  cachePlugin: ICachePlugin;
  readKey(): Promise<string | null>;
  writeKey(key: string): Promise<void>;
  clearKey(): Promise<void>;
}

const SERVICE_NAME = 'JevMail';

/** Loads the optional native package lazily so a missing install only disables encrypted storage. */
export async function loadExtensionsApi(): Promise<ExtensionsApi> {
  const ext = await import('@azure/msal-node-extensions');
  return {
    createPersistence: (options) =>
      ext.PersistenceCreator.createPersistence({
        cachePath: options.cachePath,
        dataProtectionScope: ext.DataProtectionScope.CurrentUser,
        serviceName: options.serviceName,
        accountName: options.accountName,
        usePlaintextFileOnLinux: false,
      }),
    createCachePlugin: (persistence) =>
      new ext.PersistenceCachePlugin(
        persistence as ConstructorParameters<typeof ext.PersistenceCachePlugin>[0],
      ),
  };
}

/** Returns null when OS-encrypted storage is unavailable; callers then keep secrets in memory only. */
export async function openSecureStore(
  dataDir: string,
  loadApi: () => Promise<ExtensionsApi> = loadExtensionsApi,
): Promise<SecureStore | null> {
  try {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const api = await loadApi();
    const cache = await api.createPersistence({
      cachePath: path.join(dataDir, 'msal-cache.bin'),
      serviceName: SERVICE_NAME,
      accountName: 'msal-cache',
    });
    const key = await api.createPersistence({
      cachePath: path.join(dataDir, 'typesafe-key.bin'),
      serviceName: SERVICE_NAME,
      accountName: 'typesafe-key',
    });
    if (!(await cache.verifyPersistence()) || !(await key.verifyPersistence())) return null;
    return {
      cachePlugin: api.createCachePlugin(cache),
      async readKey() {
        try {
          const value = await key.load();
          return value ? value : null;
        } catch {
          // A missing or undecryptable file means there is no usable stored key.
          return null;
        }
      },
      async writeKey(value) {
        await key.save(value);
      },
      async clearKey() {
        try {
          await key.delete();
        } catch {
          // Nothing to delete.
        }
      },
    };
  } catch {
    return null;
  }
}
