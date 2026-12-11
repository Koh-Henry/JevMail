import type { SecureStore } from './auth/secureStore.ts';
import { type Logger, safeLabel } from './log.ts';

export async function resolveTypeSafeKey(
  envKey: string | null,
  store: SecureStore | null,
  log?: Logger,
): Promise<{ key: string | null; source: 'env' | 'stored' | 'none'; unreadable?: true }> {
  if (envKey && envKey.trim() !== '') return { key: envKey, source: 'env' };
  let stored: string | null = null;
  if (store) {
    try {
      stored = await store.readKey();
    } catch (error) {
      log?.event('warn', 'typesafe_key.unreadable', {
        errName: safeLabel(error instanceof Error ? error.name : 'unknown'),
      });
      return { key: null, source: 'none', unreadable: true };
    }
  }
  if (stored && stored.trim() !== '') return { key: stored, source: 'stored' };
  return { key: null, source: 'none' };
}
