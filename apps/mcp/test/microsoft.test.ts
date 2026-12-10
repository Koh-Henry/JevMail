import type { AccountInfo, AuthenticationResult } from '@azure/msal-node';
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

  it('reports no_browser when opening the browser fails', async () => {
    const app = fakeApp();
    const auth = createMicrosoftAuth({
      app,
      openBrowser: async () => {
        throw new Error('nope');
      },
    });
    await expect(auth.getToken(MAIL_SCOPES)).rejects.toMatchObject({ code: 'no_browser' });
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
