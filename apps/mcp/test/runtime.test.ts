import { describe, expect, it, vi } from 'vitest';
import type { JevClient } from '#jev';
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
