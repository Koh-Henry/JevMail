import { describe, expect, it, vi } from 'vitest';
import { type JevClient, MOCK_MODEL } from '#jev';
import { DEMO_USER_ADDRESS } from '#mailbox';
import { SignInError } from '../src/auth/microsoft.ts';
import type { SecureStore } from '../src/auth/secureStore.ts';
import { loadMcpConfig } from '../src/config.ts';
import { createLogger } from '../src/log.ts';
import { createRuntime } from '../src/runtime.ts';

function config(env: Record<string, string | undefined>, clientId = 'client-1') {
  return loadMcpConfig(env, { dataDir: 'unused', clientId });
}

function fakeStore(key: string | null): SecureStore {
  return {
    cachePlugin: { beforeCacheAccess: async () => {}, afterCacheAccess: async () => {} },
    readKey: async () => key,
    writeKey: async () => {},
    clearKey: async () => {},
  };
}

function mutableStore(initial: string | null) {
  const state = { key: initial as string | null, failing: false };
  const store: SecureStore = {
    ...fakeStore(null),
    readKey: async () => {
      if (state.failing) throw Object.assign(new Error('locked'), { name: 'PersistenceError' });
      return state.key;
    },
  };
  return { state, store };
}

const jev = {} as JevClient;
const log = createLogger('silent');

describe('createRuntime', () => {
  it('demo mode uses the demo account and key source', async () => {
    const { deps } = await createRuntime({
      config: config({ JEVMAIL_DEMO: 'true' }),
      secureStore: null,
      log,
    });
    expect(deps.demo).toBe(true);
    expect(deps.keySource).toBe('demo');
    // The mock answers in demo mode, so status names it rather than a real Jev model.
    expect(deps.model).toBe(MOCK_MODEL);
    expect(deps.jev).not.toBeNull();
    expect(await deps.account()).toEqual({
      username: DEMO_USER_ADDRESS,
      accountType: 'work_or_school',
    });
    expect(await deps.mailbox()).toBe(await deps.mailbox());
  });

  it('live mode with no key has no jev', async () => {
    const { deps } = await createRuntime({ config: config({}), secureStore: fakeStore(null), log });
    expect(deps.jev).toBeNull();
    expect(deps.keySource).toBe('none');
    expect(deps.keyState).toEqual({ rejected: false });
    expect(deps.jevConcurrency).toBe(4);
  });

  it('an env key builds jev with the model', async () => {
    const jevFactory = vi.fn(() => jev);
    const { deps } = await createRuntime({
      config: config({ TYPESAFE_API_KEY: 'ts-env' }),
      secureStore: fakeStore(null),
      jevFactory,
      log,
    });
    expect(deps.keySource).toBe('env');
    expect(deps.jev).toBe(jev);
    expect(jevFactory).toHaveBeenCalledWith('ts-env', 'jev-1.13.0');
  });

  it('a stored key is used', async () => {
    const { deps } = await createRuntime({
      config: config({}),
      secureStore: fakeStore('ts-stored'),
      jevFactory: () => jev,
      log,
    });
    expect(deps.keySource).toBe('stored');
  });

  it('picks up a newly stored key on refresh and forgets an earlier rejection', async () => {
    const { state, store } = mutableStore(null);
    const built = {} as JevClient;
    const jevFactory = vi.fn(() => built);
    const { deps } = await createRuntime({
      config: config({}),
      secureStore: store,
      jevFactory,
      log,
    });
    expect(deps.jev).toBeNull();
    expect(deps.keySource).toBe('none');
    state.key = 'ts-new';
    deps.keyState.rejected = true;
    await deps.refreshKey?.();
    expect(deps.jev).toBe(built);
    expect(deps.keySource).toBe('stored');
    expect(deps.keyState.rejected).toBe(false);
    expect(jevFactory).toHaveBeenCalledWith('ts-new', 'jev-1.13.0');
  });

  it('drops a cleared key on refresh', async () => {
    const { state, store } = mutableStore('ts-old');
    const { deps } = await createRuntime({
      config: config({}),
      secureStore: store,
      jevFactory: () => jev,
      log,
    });
    expect(deps.keySource).toBe('stored');
    state.key = null;
    await deps.refreshKey?.();
    expect(deps.jev).toBeNull();
    expect(deps.keySource).toBe('none');
  });

  it('keeps the same key, and its rejection, when the stored key is unchanged', async () => {
    const { store } = mutableStore('ts-old');
    const jevFactory = vi.fn(() => jev);
    const { deps } = await createRuntime({
      config: config({}),
      secureStore: store,
      jevFactory,
      log,
    });
    deps.keyState.rejected = true;
    await deps.refreshKey?.();
    expect(jevFactory).toHaveBeenCalledTimes(1);
    expect(deps.keyState.rejected).toBe(true);
    expect(deps.keySource).toBe('stored');
  });

  it('keeps the current key when the store cannot be read', async () => {
    const { state, store } = mutableStore('ts-old');
    const { deps } = await createRuntime({
      config: config({}),
      secureStore: store,
      jevFactory: () => jev,
      log,
    });
    state.failing = true;
    await deps.refreshKey?.();
    expect(deps.jev).toBe(jev);
    expect(deps.keySource).toBe('stored');
  });

  it('never replaces an env key on refresh', async () => {
    const { state, store } = mutableStore('ts-stored');
    const jevFactory = vi.fn(() => jev);
    const { deps } = await createRuntime({
      config: config({ TYPESAFE_API_KEY: 'ts-env' }),
      secureStore: store,
      jevFactory,
      log,
    });
    state.key = 'ts-other';
    await deps.refreshKey?.();
    expect(deps.keySource).toBe('env');
    expect(jevFactory).toHaveBeenCalledTimes(1);
    expect(jevFactory).toHaveBeenCalledWith('ts-env', 'jev-1.13.0');
  });

  it('demo mode has no key refresh', async () => {
    const { deps } = await createRuntime({
      config: config({ JEVMAIL_DEMO: 'true' }),
      secureStore: null,
      log,
    });
    expect(deps.refreshKey).toBeUndefined();
  });

  it('an empty client id rejects mailbox calls with not_configured', async () => {
    const { deps } = await createRuntime({
      config: config({}, ''),
      secureStore: null,
      log,
    });
    const mailbox = await deps.mailbox();
    await expect(mailbox.getProfile()).rejects.toMatchObject({
      constructor: SignInError,
      code: 'not_configured',
    });
    expect(await deps.account()).toBeNull();
  });

  it('memoizes the live mailbox', async () => {
    const { deps } = await createRuntime({ config: config({}), secureStore: null, log });
    expect(await deps.mailbox()).toBe(await deps.mailbox());
  });

  it('account() returns null when auth fails', async () => {
    const { deps } = await createRuntime({
      config: config({}),
      secureStore: null,
      tokenApp: {
        getAllAccounts: async () => {
          throw new Error('boom');
        },
      } as never,
      log,
    });
    expect(await deps.account()).toBeNull();
  });
});
