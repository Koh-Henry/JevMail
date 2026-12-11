import type { AuthenticationResult, PopupRequest, SilentRequest } from '@azure/msal-browser';
import { InteractionRequiredAuthError } from '@azure/msal-browser';
import { describe, expect, it } from 'vitest';
import { ApiClientError } from '../src/api/client.ts';
import { createNaaAuth, type NaaClient } from '../src/auth/naa.ts';

const token = (accessToken: string) => ({ accessToken }) as AuthenticationResult;

type FakeOptions = {
  silent?: (request: SilentRequest) => Promise<AuthenticationResult>;
  popup?: (request: PopupRequest) => Promise<AuthenticationResult>;
};

function setup(fake: FakeOptions = {}) {
  const calls = { init: 0, silent: [] as SilentRequest[], popup: [] as PopupRequest[] };
  const pca: NaaClient = {
    acquireTokenSilent: async (request) => {
      calls.silent.push(request);
      return fake.silent ? fake.silent(request) : token('silent-token');
    },
    acquireTokenPopup: async (request) => {
      calls.popup.push(request);
      return fake.popup ? fake.popup(request) : token('popup-token');
    },
  };
  const auth = createNaaAuth({
    clientId: 'client-id',
    authority: 'https://login.microsoftonline.com/organizations',
    apiScope: 'api://api-id/access_as_user',
    createPca: async (configuration) => {
      calls.init += 1;
      expect(configuration.auth.clientId).toBe('client-id');
      expect(configuration.cache?.cacheLocation).toBe('localStorage');
      return pca;
    },
  });
  return { auth, calls };
}

async function authError(promise: Promise<unknown>): Promise<ApiClientError> {
  const error = await promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiClientError);
  return error as ApiClientError;
}

describe('createNaaAuth', () => {
  it('returns a silent token for the API scope only', async () => {
    const { auth, calls } = setup();
    await expect(auth.getToken()).resolves.toBe('silent-token');
    expect(calls.silent).toEqual([
      { scopes: ['api://api-id/access_as_user'], forceRefresh: false },
    ]);
    expect(calls.popup).toEqual([]);
  });

  it('falls back to a popup when interaction is required', async () => {
    const { auth, calls } = setup({
      silent: async () => {
        throw new InteractionRequiredAuthError('consent_required', 'correlation-id');
      },
    });
    await expect(auth.getToken()).resolves.toBe('popup-token');
    expect(calls.popup).toEqual([{ scopes: ['api://api-id/access_as_user'] }]);
  });

  it('turns a popup failure into auth_required without MSAL text', async () => {
    const { auth } = setup({
      silent: async () => {
        throw new InteractionRequiredAuthError('interaction_required', 'correlation-id');
      },
      popup: async () => {
        throw new Error('user_cancelled: tenant 1234 account alex@contoso.com');
      },
    });
    const error = await authError(auth.getToken());
    expect(error.code).toBe('auth_required');
    expect(error.message).toBe('Sign-in failed');
    expect(error.cause).toBeUndefined();
  });

  it('does not open a popup for other silent failures', async () => {
    const { auth, calls } = setup({
      silent: async () => {
        throw new Error('network_error');
      },
    });
    expect((await authError(auth.getToken())).code).toBe('auth_required');
    expect(calls.popup).toEqual([]);
  });

  it('initializes MSAL once across concurrent calls', async () => {
    const { auth, calls } = setup();
    await Promise.all([auth.getToken(), auth.getToken(), auth.getToken()]);
    await auth.getToken();
    expect(calls.init).toBe(1);
    expect(calls.silent).toHaveLength(4);
  });

  it('retries initialization after a failure', async () => {
    let attempts = 0;
    const auth = createNaaAuth({
      clientId: 'c',
      authority: 'https://login.microsoftonline.com/organizations',
      apiScope: 'api://a/access_as_user',
      createPca: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('init failed');
        return {
          acquireTokenSilent: async () => token('t'),
          acquireTokenPopup: async () => token('p'),
        };
      },
    });
    expect((await authError(auth.getToken())).code).toBe('auth_required');
    await expect(auth.getToken()).resolves.toBe('t');
    expect(attempts).toBe(2);
  });

  it('passes forceRefresh through to the silent request', async () => {
    const { auth, calls } = setup();
    await auth.getToken({ forceRefresh: true });
    expect(calls.silent[0]?.forceRefresh).toBe(true);
  });
});
