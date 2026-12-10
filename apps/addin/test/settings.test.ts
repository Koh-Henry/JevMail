import { describe, expect, it } from 'vitest';
import { DEFAULT_USER_SETTINGS, MAX_VIP_SENDERS, type UserSettings } from '#contracts';
import { ApiClientError, describeError, errorMessage } from '../src/api/client.ts';
import {
  addVipSender,
  parseScanLimit,
  provisionError,
  removeVipSender,
} from '../src/features/settings/useSettings.ts';
import {
  createLocalStore,
  createRoamingStore,
  MAX_SETTINGS_BYTES,
  type RoamingSettingsLike,
  SETTINGS_KEY,
  SettingsError,
  type StorageLike,
} from '../src/office/settings.ts';

function fakeRoaming(initial?: unknown, status: 'succeeded' | 'failed' = 'succeeded') {
  const values = new Map<string, unknown>();
  if (initial !== undefined) values.set(SETTINGS_KEY, initial);
  let saves = 0;
  const roaming: RoamingSettingsLike = {
    get: (name) => values.get(name),
    set: (name, value) => {
      values.set(name, value);
    },
    saveAsync: (callback) => {
      saves += 1;
      queueMicrotask(() => callback?.({ status }));
    },
  };
  return { roaming, values, saves: () => saves };
}

function fakeStorage(initial: Record<string, string> = {}): StorageLike & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

const custom: UserSettings = { vipSenders: ['ceo@contoso.com'], scanLimit: 20, flagP1: true };

async function settingsError(promise: Promise<unknown>): Promise<SettingsError> {
  const error = await promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(SettingsError);
  return error as SettingsError;
}

describe('roaming settings store', () => {
  it('loads valid settings', () => {
    const { roaming } = fakeRoaming(custom);
    expect(createRoamingStore(roaming).load()).toEqual(custom);
  });

  it('falls back to defaults for missing or invalid data', () => {
    expect(createRoamingStore(fakeRoaming().roaming).load()).toEqual(DEFAULT_USER_SETTINGS);
    const invalid = fakeRoaming({ vipSenders: 'nope', scanLimit: 99 });
    expect(createRoamingStore(invalid.roaming).load()).toEqual(DEFAULT_USER_SETTINGS);
    expect(createRoamingStore(fakeRoaming('{not json').roaming).load()).toEqual(
      DEFAULT_USER_SETTINGS,
    );
  });

  it('normalizes and saves valid settings', async () => {
    const { roaming, values, saves } = fakeRoaming();
    const saved = await createRoamingStore(roaming).save({
      ...custom,
      vipSenders: ['  CEO@Contoso.com '],
    });
    expect(saved.vipSenders).toEqual(['ceo@contoso.com']);
    expect(values.get(SETTINGS_KEY)).toEqual(saved);
    expect(saves()).toBe(1);
  });

  it('refuses invalid settings without touching storage', async () => {
    const { roaming, values, saves } = fakeRoaming(custom);
    const error = await settingsError(
      createRoamingStore(roaming).save({ ...custom, scanLimit: 0 }),
    );
    expect(error.reason).toBe('invalid');
    expect(values.get(SETTINGS_KEY)).toEqual(custom);
    expect(saves()).toBe(0);
  });

  it('refuses settings above the size limit', async () => {
    const { roaming, saves } = fakeRoaming();
    // 200 long but valid addresses (about 200 characters each) serialize to about 40 KB.
    const vipSenders = Array.from(
      { length: MAX_VIP_SENDERS },
      (_, i) => `${'a'.repeat(60)}${i}@${'b'.repeat(60)}.${'c'.repeat(60)}.example.com`,
    );
    expect(JSON.stringify(vipSenders).length).toBeGreaterThan(MAX_SETTINGS_BYTES);
    const error = await settingsError(createRoamingStore(roaming).save({ ...custom, vipSenders }));
    expect(error.reason).toBe('too_large');
    expect(saves()).toBe(0);
  });

  it('restores the previous value when saveAsync fails', async () => {
    const { roaming, values } = fakeRoaming(custom, 'failed');
    const error = await settingsError(
      createRoamingStore(roaming).save({ ...custom, flagP1: false }),
    );
    expect(error.reason).toBe('storage_failed');
    expect(values.get(SETTINGS_KEY)).toEqual(custom);
  });
});

describe('localStorage fallback', () => {
  it('round-trips settings as JSON under the same key', async () => {
    const storage = fakeStorage();
    const store = createLocalStore(storage);
    await store.save(custom);
    expect(JSON.parse(storage.data[SETTINGS_KEY] ?? '')).toEqual(custom);
    expect(store.load()).toEqual(custom);
  });

  it('returns defaults when storage is unreadable or invalid', () => {
    expect(createLocalStore(fakeStorage({ [SETTINGS_KEY]: '{oops' })).load()).toEqual(
      DEFAULT_USER_SETTINGS,
    );
    const blocked: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(createLocalStore(blocked).load()).toEqual(DEFAULT_USER_SETTINGS);
  });

  it('reports a storage failure on save', async () => {
    const full: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect((await settingsError(createLocalStore(full).save(custom))).reason).toBe(
      'storage_failed',
    );
  });
});

describe('addVipSender', () => {
  it('normalizes entries', () => {
    expect(addVipSender([], '  Boss@Contoso.COM ')).toEqual({
      list: ['boss@contoso.com'],
      error: null,
    });
    expect(addVipSender(['a@contoso.com'], '@Fabrikam.com').list).toEqual([
      'a@contoso.com',
      '@fabrikam.com',
    ]);
  });

  it('rejects duplicates after normalization', () => {
    const result = addVipSender(['boss@contoso.com'], 'BOSS@contoso.com');
    expect(result.list).toEqual(['boss@contoso.com']);
    expect(result.error).toContain('already');
  });

  it.each(['', '   ', 'not-an-email', 'contoso.com', '@', '@contoso', 'a@b@c.com'])(
    'rejects %j',
    (input) => {
      const result = addVipSender(['x@contoso.com'], input);
      expect(result.error).not.toBeNull();
      expect(result.list).toEqual(['x@contoso.com']);
    },
  );

  it('rejects the 201st entry', () => {
    const full = Array.from({ length: MAX_VIP_SENDERS }, (_, i) => `user${i}@contoso.com`);
    const result = addVipSender(full, 'new@contoso.com');
    expect(result.error).toContain(String(MAX_VIP_SENDERS));
    expect(result.list).toHaveLength(MAX_VIP_SENDERS);
    expect(addVipSender(full.slice(1), 'new@contoso.com').list).toHaveLength(MAX_VIP_SENDERS);
  });

  it('does not mutate the input list', () => {
    const list = ['a@contoso.com'];
    addVipSender(list, 'b@contoso.com');
    expect(list).toEqual(['a@contoso.com']);
  });
});

describe('removeVipSender and parseScanLimit', () => {
  it('removes one entry', () => {
    expect(removeVipSender(['a@x.com', '@y.com'], 'a@x.com')).toEqual(['@y.com']);
  });

  it.each([
    [1, 1],
    [25, 25],
    ['10', 10],
    [0, null],
    [26, null],
    [2.5, null],
    ['abc', null],
    [null, null],
  ])('parseScanLimit(%j) = %j', (input, expected) => {
    expect(parseScanLimit(input)).toBe(expected);
  });
});

describe('provisionError', () => {
  it('explains a missing provisioning route instead of a missing message', () => {
    const result = provisionError(new ApiClientError('not_found', 'Not Found', { status: 404 }));
    expect(result).toEqual({
      kind: 'unavailable',
      message: 'Category setup isn’t available on this server yet.',
    });
    expect(result.message).not.toBe(errorMessage('not_found'));
  });

  it('keeps the admin-approval text for consent_required', () => {
    const result = provisionError(new ApiClientError('consent_required', 'x'));
    expect(result.kind).toBe('consent');
    expect(result.message).toContain('MailboxSettings');
  });

  it('uses the generic mapping for other codes', () => {
    for (const code of ['graph_error', 'rate_limited', 'network_error'] as const) {
      const error = new ApiClientError(code, 'x', { retryAfterSeconds: 5 });
      expect(provisionError(error)).toEqual({ kind: 'error', message: describeError(error) });
    }
    expect(provisionError(new Error('boom')).message).toBe(errorMessage('internal_error'));
  });
});
