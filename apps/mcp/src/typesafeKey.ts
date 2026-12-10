import type { SecureStore } from './auth/secureStore.ts';

export async function resolveTypeSafeKey(
  envKey: string | null,
  store: SecureStore | null,
): Promise<{ key: string | null; source: 'env' | 'stored' | 'none' }> {
  if (envKey && envKey.trim() !== '') return { key: envKey, source: 'env' };
  const stored = store ? await store.readKey() : null;
  if (stored && stored.trim() !== '') return { key: stored, source: 'stored' };
  return { key: null, source: 'none' };
}
