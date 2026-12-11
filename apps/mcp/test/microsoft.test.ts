import type {
  AccountInfo,
  AuthenticationResult,
  DeviceCodeRequest,
  SilentFlowRequest,
} from '@azure/msal-node';
import { ServerError } from '@azure/msal-node';
import { describe, expect, it, vi } from 'vitest';
import {
  createMicrosoftAuth,
  MAIL_SCOPES,
  PERSONAL_TENANT_ID,
  SETTINGS_SCOPES,
  SignInError,
  type TokenApp,
  unconfiguredAuth,
} from '../src/auth/microsoft.ts';

const AUTH_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?x=1';

function account(tenantId = 'contoso'): AccountInfo {
  return { username: 'a@b.test', tenantId, homeAccountId: tenantId } as AccountInfo;
}
function result(token = 'tok', tenantId = 'contoso'): AuthenticationResult {
  return { accessToken: token, account: account(tenantId) } as AuthenticationResult;
}

function fakeApp(overrides: Partial<TokenApp> = {}, accounts: AccountInfo[] = []) {
  const base = {
    getAllAccounts: vi.fn(async () => accounts),
    acquireTokenSilent: vi.fn(async () => result('silent')),
    acquireTokenInteractive: vi.fn(async (req) => {
      await req.openBrowser(AUTH_URL);
      await new Promise((r) => setTimeout(r, 10));
      return result('interactive');
    }),
    acquireTokenByDeviceCode: vi.fn(async (req) => {
      req.deviceCodeCallback({ message: 'go to the page' } as never);
      return result('device');
    }),
    removeAccount: vi.fn(async () => {}),
  } satisfies TokenApp;
  return Object.assign(base, overrides) as typeof base;
}

const openBrowser = async () => {};

describe('getToken', () => {
  it('uses the silent token for a cached account', async () => {
    const app = fakeApp({}, [account()]);
    const auth = createMicrosoftAuth({ app, openBrowser });
    expect(await auth.getToken(MAIL_SCOPES)).toBe('silent');
    expect(app.acquireTokenInteractive).not.toHaveBeenCalled();
  });

  it('shares one interactive sign-in between concurrent callers', async () => {
    const app = fakeApp();
    const opened = vi.fn(async () => {});
    const auth = createMicrosoftAuth({ app, openBrowser: opened });
    const tokens = await Promise.all([auth.getToken(MAIL_SCOPES), auth.getToken(MAIL_SCOPES)]);
    expect(tokens).toEqual(['interactive', 'interactive']);
    expect(app.acquireTokenInteractive).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('lets a later call retry after a failure', async () => {
    const app = fakeApp();
    app.acquireTokenInteractive.mockRejectedValueOnce(
      Object.assign(new Error('x'), { errorCode: 'boom' }),
    );
    const auth = createMicrosoftAuth({ app, openBrowser });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'failed' });
    expect(await auth.getToken(MAIL_SCOPES)).toBe('interactive');
  });

  it('falls back to interactive on InteractionRequiredAuthError', async () => {
    const app = fakeApp({}, [account()]);
    app.acquireTokenSilent.mockRejectedValue(
      Object.assign(new Error('x'), { name: 'InteractionRequiredAuthError' }),
    );
    const auth = createMicrosoftAuth({ app, openBrowser });
    expect(await auth.getToken(MAIL_SCOPES)).toBe('interactive');
  });

  it('maps other silent errors to failed', async () => {
    const app = fakeApp({}, [account()]);
    app.acquireTokenSilent.mockRejectedValue(new Error('network'));
    const auth = createMicrosoftAuth({ app, openBrowser });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'failed' });
  });

  it('times out a sign-in that never finishes', async () => {
    const app = fakeApp({ acquireTokenInteractive: () => new Promise(() => {}) });
    const auth = createMicrosoftAuth({ app, openBrowser, timeoutMs: 20 });
    const error = await auth.getToken(MAIL_SCOPES).catch((e) => e);
    expect(error).toBeInstanceOf(SignInError);
    expect(error.code).toBe('timed_out');
    expect(error.message).toContain('timed out');
  });

  it('maps AADSTS65001 to consent_required', async () => {
    const app = fakeApp({
      acquireTokenInteractive: async () => {
        throw new Error('AADSTS65001: The user has not consented');
      },
    });
    const auth = createMicrosoftAuth({ app, openBrowser });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'consent_required' });
  });

  // Loopback errors arrive as ServerError(error, correlationId, error_description).
  it.each([
    'AADSTS65001: The user or administrator has not consented to use the application.',
    'AADSTS90094: An administrator of Contoso has set a policy that prevents you from granting JevMail the permissions it is requesting.',
    'AADSTS90095: An administrator of Contoso has set a policy that prevents you from granting JevMail the permissions it is requesting.',
  ])('maps an access_denied admin-approval error to consent_required (%s)', async (description) => {
    const app = fakeApp({
      acquireTokenInteractive: async () => {
        throw new ServerError('access_denied', 'corr-1', description);
      },
    });
    const auth = createMicrosoftAuth({ app, openBrowser });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'consent_required' });
  });

  it('keeps a declined consent (AADSTS65004) as cancelled', async () => {
    const app = fakeApp({
      acquireTokenInteractive: async () => {
        throw new ServerError(
          'access_denied',
          'corr-1',
          'AADSTS65004: User declined to consent to access the app.',
        );
      },
    });
    const auth = createMicrosoftAuth({ app, openBrowser });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'cancelled' });
  });

  it.each(['user_cancelled', 'access_denied'])('maps %s to cancelled', async (errorCode) => {
    const app = fakeApp({
      acquireTokenInteractive: async () => {
        throw Object.assign(new Error('x'), { errorCode });
      },
    });
    const auth = createMicrosoftAuth({ app, openBrowser });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'cancelled' });
  });
});

describe('sign-in when no browser can open', () => {
  const CODE_TEXT =
    'To sign in, use a web browser to open the page https://microsoft.com/devicelogin and enter the code ABC123 to authenticate.';
  const CODE_MESSAGE = `Microsoft sign-in is needed. ${CODE_TEXT} Then ask again.`;
  const NO_BROWSER_MESSAGE =
    "JevMail couldn't open a browser or start sign-in with a code. Check your internet connection and try again.";
  const noBrowser = async () => {
    throw new Error('No display is available to open a browser.');
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));

  /** Cached accounts need interaction (except one a code sign-in added); each code flow waits for the test. */
  function headlessApp(initial: AccountInfo[] = []) {
    const accounts = [...initial];
    const flows: {
      request: DeviceCodeRequest;
      finish(tenantId?: string): void;
      fail(e: unknown): void;
    }[] = [];
    const app = fakeApp({
      getAllAccounts: vi.fn(async () => [...accounts]),
      removeAccount: vi.fn(async (a: AccountInfo) => {
        accounts.splice(accounts.indexOf(a), 1);
      }),
      acquireTokenSilent: vi.fn(async (req: SilentFlowRequest) => {
        if (initial.includes(req.account)) {
          throw Object.assign(new Error('x'), { name: 'InteractionRequiredAuthError' });
        }
        return result('silent');
      }),
      acquireTokenByDeviceCode: vi.fn(
        (request: DeviceCodeRequest) =>
          new Promise<AuthenticationResult | null>((resolve, reject) => {
            request.deviceCodeCallback({ message: CODE_TEXT } as never);
            flows.push({
              request,
              finish: (tenantId = 'B') => {
                const signedIn = result('device', tenantId);
                accounts.push(signedIn.account as AccountInfo);
                resolve(signedIn);
              },
              fail: reject,
            });
          }),
      ),
    });
    return { app, flows, accounts };
  }

  it('starts a code sign-in for the same scopes and returns its instructions', async () => {
    const { app } = headlessApp();
    const auth = createMicrosoftAuth({ app, openBrowser: noBrowser });
    const error = await auth.getToken(MAIL_SCOPES).catch((e) => e);
    expect(error).toBeInstanceOf(SignInError);
    expect(error.code).toBe('device_code');
    expect(error.message).toBe(CODE_MESSAGE);
    expect(app.acquireTokenByDeviceCode).toHaveBeenCalledTimes(1);
    expect(app.acquireTokenByDeviceCode.mock.calls[0]?.[0].scopes).toEqual([...MAIL_SCOPES]);
  });

  it('gives concurrent callers the same code from one flow', async () => {
    const { app } = headlessApp();
    const auth = createMicrosoftAuth({ app, openBrowser: noBrowser });
    const settled = await Promise.allSettled([
      auth.getToken(MAIL_SCOPES),
      auth.getToken(MAIL_SCOPES),
      auth.getToken(['User.Read']),
    ]);
    for (const s of settled) {
      expect(s.status).toBe('rejected');
      expect((s as PromiseRejectedResult).reason).toMatchObject({
        code: 'device_code',
        message: CODE_MESSAGE,
      });
    }
    expect(app.acquireTokenInteractive).toHaveBeenCalledTimes(1);
    expect(app.acquireTokenByDeviceCode).toHaveBeenCalledTimes(1);
  });

  it('repeats the pending code to every later call that needs sign-in', async () => {
    const { app } = headlessApp();
    const auth = createMicrosoftAuth({ app, openBrowser: noBrowser });
    await auth.getToken(MAIL_SCOPES).catch(() => {});
    for (const later of [
      () => auth.getToken(MAIL_SCOPES),
      () => auth.getToken(SETTINGS_SCOPES),
      () => auth.signIn(),
    ]) {
      await expect(later()).rejects.toMatchObject({ code: 'device_code', message: CODE_MESSAGE });
    }
    expect(app.acquireTokenInteractive).toHaveBeenCalledTimes(1);
    expect(app.acquireTokenByDeviceCode).toHaveBeenCalledTimes(1);
  });

  it('keeps only the account signed in with the code, then answers silently', async () => {
    const { app, flows, accounts } = headlessApp([account('A')]);
    const auth = createMicrosoftAuth({ app, openBrowser: noBrowser });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'device_code' });
    flows[0]?.finish('B');
    await flush();
    expect(accounts.map((a) => a.homeAccountId)).toEqual(['B']);
    expect(await auth.getToken(MAIL_SCOPES)).toBe('silent');
    expect(app.acquireTokenInteractive).toHaveBeenCalledTimes(1);
    expect(app.acquireTokenByDeviceCode).toHaveBeenCalledTimes(1);
  });

  it('starts over after the code expires or fails', async () => {
    const { app, flows } = headlessApp();
    const auth = createMicrosoftAuth({ app, openBrowser: noBrowser });
    await auth.getToken(MAIL_SCOPES).catch(() => {});
    flows[0]?.fail(Object.assign(new Error('expired'), { errorCode: 'expired_token' }));
    await flush();
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'device_code' });
    expect(app.acquireTokenInteractive).toHaveBeenCalledTimes(2);
    expect(app.acquireTokenByDeviceCode).toHaveBeenCalledTimes(2);
  });

  it('reports no_browser when the code flow fails before showing a code', async () => {
    const app = fakeApp({
      acquireTokenByDeviceCode: vi.fn(async () => {
        throw new Error('offline');
      }),
    });
    const auth = createMicrosoftAuth({ app, openBrowser: noBrowser });
    const error = await auth.getToken(MAIL_SCOPES).catch((e) => e);
    expect(error).toMatchObject({ code: 'no_browser', message: NO_BROWSER_MESSAGE });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'no_browser' });
    expect(app.acquireTokenByDeviceCode).toHaveBeenCalledTimes(2);
  });

  it('reports no_browser when the code flow throws before it starts', async () => {
    const app = fakeApp({
      acquireTokenByDeviceCode: vi.fn(() => {
        throw new Error('bad config');
      }),
    });
    const auth = createMicrosoftAuth({ app, openBrowser: noBrowser });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'no_browser' });
  });

  it('reports no_browser and cancels the flow when no code arrives in time', async () => {
    const requests: DeviceCodeRequest[] = [];
    const app = fakeApp({
      acquireTokenByDeviceCode: vi.fn((request: DeviceCodeRequest) => {
        requests.push(request);
        return new Promise<AuthenticationResult | null>(() => {});
      }),
    });
    const auth = createMicrosoftAuth({ app, openBrowser: noBrowser, deviceCodeStartMs: 20 });
    const error = await auth.getToken(MAIL_SCOPES).catch((e) => e);
    expect(error).toMatchObject({ code: 'no_browser', message: NO_BROWSER_MESSAGE });
    expect(requests[0]?.cancel).toBe(true);
    // A code that arrives after giving up is never shown; the next call starts over.
    requests[0]?.deviceCodeCallback({ message: 'late' } as never);
    await auth.getToken(MAIL_SCOPES).catch(() => {});
    expect(app.acquireTokenByDeviceCode).toHaveBeenCalledTimes(2);
  });
});

describe('scopes and accounts', () => {
  function scopedApp(initial: AccountInfo[] = []) {
    const accounts = [...initial];
    const granted = new Set<string>();
    const app = fakeApp(
      {
        getAllAccounts: async () => [...accounts],
        removeAccount: async (a) => {
          accounts.splice(accounts.indexOf(a), 1);
        },
        acquireTokenSilent: async (req) => {
          if (!req.scopes.every((s) => granted.has(s))) {
            throw Object.assign(new Error('x'), { name: 'InteractionRequiredAuthError' });
          }
          return result(`silent:${[...req.scopes].sort().join(',')}`);
        },
        acquireTokenInteractive: async (req) => {
          await req.openBrowser(AUTH_URL);
          await new Promise((r) => setTimeout(r, 10));
          for (const s of req.scopes ?? []) granted.add(s);
          const acc = account('B');
          accounts.push(acc);
          return {
            accessToken: `token:${[...(req.scopes ?? [])].sort().join(',')}`,
            account: acc,
          } as AuthenticationResult;
        },
      },
      accounts,
    );
    return { app, accounts };
  }

  it('never gives a caller a token that lacks its scopes', async () => {
    const { app } = scopedApp();
    const spy = vi.spyOn(app, 'acquireTokenInteractive');
    const auth = createMicrosoftAuth({ app, openBrowser });
    const [mail, settings] = await Promise.all([
      auth.getToken(MAIL_SCOPES),
      auth.getToken(SETTINGS_SCOPES),
    ]);
    expect(mail).toContain('Mail.ReadWrite');
    expect(settings).toContain('MailboxSettings.ReadWrite');
    const calls = spy.mock.calls.map(([r]) => [...(r.scopes ?? [])].sort().join(','));
    expect(calls.sort()).toEqual(['Mail.ReadWrite,User.Read', 'MailboxSettings.ReadWrite'].sort());
  });

  it('shares a sign-in when the requested scopes are a subset', async () => {
    const { app } = scopedApp();
    const spy = vi.spyOn(app, 'acquireTokenInteractive');
    const auth = createMicrosoftAuth({ app, openBrowser });
    await Promise.all([auth.getToken(MAIL_SCOPES), auth.getToken(['User.Read'])]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('keeps only the newly signed-in account', async () => {
    const { app, accounts } = scopedApp([account('A')]);
    // A is cached but needs interaction for these scopes, so the user signs in as B.
    const auth = createMicrosoftAuth({ app, openBrowser });
    await auth.getToken(MAIL_SCOPES);
    expect(accounts.map((a) => a.homeAccountId)).toEqual(['B']);
    expect((await auth.account())?.accountType).toBe('work_or_school');
    expect(await app.getAllAccounts()).toHaveLength(1);
  });
});

describe('account, signIn, signOut', () => {
  it('reports the account type', async () => {
    const personal = createMicrosoftAuth({
      app: fakeApp({}, [account(PERSONAL_TENANT_ID)]),
      openBrowser,
    });
    expect(await personal.account()).toEqual({ username: 'a@b.test', accountType: 'personal' });
    const work = createMicrosoftAuth({ app: fakeApp({}, [account()]), openBrowser });
    expect((await work.account())?.accountType).toBe('work_or_school');
    const none = createMicrosoftAuth({ app: fakeApp(), openBrowser });
    expect(await none.account()).toBeNull();
  });

  it('signOut removes every account', async () => {
    const app = fakeApp({}, [account('a'), account('b')]);
    await createMicrosoftAuth({ app, openBrowser }).signOut();
    expect(app.removeAccount).toHaveBeenCalledTimes(2);
  });

  it('signIn with deviceCode passes the message to the callback', async () => {
    const app = fakeApp();
    const seen = vi.fn();
    const summary = await createMicrosoftAuth({ app, openBrowser }).signIn({ deviceCode: seen });
    expect(seen).toHaveBeenCalledWith('go to the page');
    expect(summary.accountType).toBe('work_or_school');
    expect(app.acquireTokenInteractive).not.toHaveBeenCalled();
  });

  it('signIn without deviceCode uses the browser', async () => {
    const app = fakeApp();
    const summary = await createMicrosoftAuth({ app, openBrowser }).signIn();
    expect(summary.username).toBe('a@b.test');
    expect(app.acquireTokenInteractive).toHaveBeenCalledTimes(1);
  });
});

describe('unconfiguredAuth', () => {
  it('rejects every method with not_configured', async () => {
    const auth = unconfiguredAuth();
    await expect(auth.getToken(['x'])).rejects.toMatchObject({ code: 'not_configured' });
    await expect(auth.account()).rejects.toMatchObject({ code: 'not_configured' });
    await expect(auth.signIn()).rejects.toMatchObject({ code: 'not_configured' });
    await expect(auth.signOut()).rejects.toMatchObject({ code: 'not_configured' });
  });
});
