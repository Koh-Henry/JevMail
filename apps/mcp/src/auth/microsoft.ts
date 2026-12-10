import {
  type AccountInfo,
  type AuthenticationResult,
  type DeviceCodeRequest,
  type ICachePlugin,
  type InteractiveRequest,
  LogLevel,
  PublicClientApplication,
  type SilentFlowRequest,
} from '@azure/msal-node';

export const MAIL_SCOPES = ['Mail.ReadWrite', 'User.Read'] as const;
export const SETTINGS_SCOPES = ['MailboxSettings.ReadWrite'] as const;
export const PERSONAL_TENANT_ID = '9188040d-6c67-4c5b-b112-36a304b66dad';
export const SIGN_IN_TIMEOUT_MS = 180_000;

export type SignInErrorCode =
  | 'timed_out'
  | 'no_browser'
  | 'cancelled'
  | 'consent_required'
  | 'failed'
  | 'not_configured';

const MESSAGES: Record<SignInErrorCode, string> = {
  timed_out:
    'Microsoft sign-in timed out. Ask again to retry, or run "npx jevmail sign-in" in a terminal.',
  no_browser:
    'JevMail could not open a browser for Microsoft sign-in. Run "npx jevmail sign-in --device-code" in a terminal, then try again.',
  cancelled: 'Microsoft sign-in was cancelled.',
  consent_required:
    'Your organization needs to approve JevMail before you can sign in. See "For IT admins" in the JevMail user guide.',
  failed: 'Microsoft sign-in failed. Run "npx jevmail sign-in" in a terminal to see more.',
  not_configured:
    "This copy of JevMail has no Microsoft app ID. Set JEVMAIL_CLIENT_ID to your organization's app registration.",
};

export class SignInError extends Error {
  readonly code: SignInErrorCode;
  constructor(code: SignInErrorCode) {
    super(MESSAGES[code]);
    this.name = 'SignInError';
    this.code = code;
  }
}

export interface AccountSummary {
  username: string;
  accountType: 'work_or_school' | 'personal';
}

export interface TokenApp {
  getAllAccounts(): Promise<AccountInfo[]>;
  acquireTokenSilent(request: SilentFlowRequest): Promise<AuthenticationResult>;
  acquireTokenInteractive(request: InteractiveRequest): Promise<AuthenticationResult>;
  acquireTokenByDeviceCode(request: DeviceCodeRequest): Promise<AuthenticationResult | null>;
  removeAccount(account: AccountInfo): Promise<void>;
}

export interface MicrosoftAuth {
  getToken(scopes: readonly string[]): Promise<string>;
  account(): Promise<AccountSummary | null>;
  signIn(options?: { deviceCode?: (message: string) => void }): Promise<AccountSummary>;
  signOut(): Promise<void>;
}

export function createTokenApp(options: {
  clientId: string;
  cachePlugin: ICachePlugin | null;
}): TokenApp {
  const app = new PublicClientApplication({
    auth: { clientId: options.clientId, authority: 'https://login.microsoftonline.com/common' },
    cache: options.cachePlugin ? { cachePlugin: options.cachePlugin } : undefined,
    system: {
      loggerOptions: {
        // Logs are dropped: MSAL messages can carry account details.
        loggerCallback: () => {},
        logLevel: LogLevel.Error,
        piiLoggingEnabled: false,
      },
    },
  });
  return {
    getAllAccounts: () => app.getTokenCache().getAllAccounts(),
    acquireTokenSilent: (request) => app.acquireTokenSilent(request),
    acquireTokenInteractive: (request) => app.acquireTokenInteractive(request),
    acquireTokenByDeviceCode: (request) => app.acquireTokenByDeviceCode(request),
    removeAccount: (account) => app.getTokenCache().removeAccount(account),
  };
}

const SUCCESS_TEMPLATE = '<p>Signed in to JevMail. You can close this tab.</p>';
const ERROR_TEMPLATE = '<p>JevMail sign-in did not finish. Close this tab and try again.</p>';

function summarize(account: AccountInfo): AccountSummary {
  return {
    username: account.username,
    accountType: account.tenantId === PERSONAL_TENANT_ID ? 'personal' : 'work_or_school',
  };
}

function mapError(error: unknown, browserFailed: boolean): SignInError {
  if (error instanceof SignInError) return error;
  if (browserFailed) return new SignInError('no_browser');
  const e = error as { errorCode?: unknown; name?: unknown; message?: unknown } | null;
  const code = typeof e?.errorCode === 'string' ? e.errorCode : '';
  const name = typeof e?.name === 'string' ? e.name : '';
  const message = typeof e?.message === 'string' ? e.message : '';
  if (code === 'user_cancelled' || code === 'access_denied' || name === 'user_cancelled') {
    return new SignInError('cancelled');
  }
  if (
    message.includes('AADSTS65001') ||
    message.includes('consent_required') ||
    code === 'consent_required'
  ) {
    return new SignInError('consent_required');
  }
  return new SignInError('failed');
}

export function createMicrosoftAuth(options: {
  app: TokenApp;
  openBrowser: (url: string) => Promise<void>;
  timeoutMs?: number;
}): MicrosoftAuth {
  const { app, openBrowser } = options;
  const timeoutMs = options.timeoutMs ?? SIGN_IN_TIMEOUT_MS;
  let inflight: { scopes: readonly string[]; promise: Promise<AuthenticationResult> } | null = null;

  function interactive(scopes: readonly string[]): Promise<AuthenticationResult> {
    let browserFailed = false;
    let timer: NodeJS.Timeout | undefined;
    const attempt = (async () => {
      const signIn = app.acquireTokenInteractive({
        scopes: [...scopes],
        openBrowser: async (url) => {
          try {
            await openBrowser(url);
          } catch (error) {
            browserFailed = true;
            throw error;
          }
        },
        prompt: 'select_account',
        successTemplate: SUCCESS_TEMPLATE,
        errorTemplate: ERROR_TEMPLATE,
      });
      signIn.catch(() => {});
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new SignInError('timed_out')), timeoutMs);
        timer.unref();
      });
      try {
        const signedIn = await Promise.race([signIn, timeout]);
        await keepOnly(signedIn);
        return signedIn;
      } catch (error) {
        throw mapError(error, browserFailed);
      } finally {
        clearTimeout(timer);
      }
    })();
    const entry = { scopes: [...scopes], promise: attempt };
    inflight = entry;
    const clear = () => {
      if (inflight === entry) inflight = null;
    };
    attempt.then(clear, clear);
    return attempt;
  }

  /** One signed-in account at a time: drop every cached account other than the one just signed in. */
  async function keepOnly(result: AuthenticationResult): Promise<void> {
    const keep = result.account?.homeAccountId;
    if (!keep) return;
    try {
      for (const cached of await app.getAllAccounts()) {
        if (cached.homeAccountId !== keep) await app.removeAccount(cached);
      }
    } catch {
      throw new SignInError('failed');
    }
  }

  async function interactiveFor(scopes: readonly string[]): Promise<AuthenticationResult | null> {
    const current = inflight;
    if (!current) return interactive(scopes);
    if (scopes.every((scope) => current.scopes.includes(scope))) return current.promise;
    await current.promise.catch(() => {});
    return null;
  }

  async function firstAccount(): Promise<AccountInfo | null> {
    return (await app.getAllAccounts())[0] ?? null;
  }

  const auth: MicrosoftAuth = {
    async getToken(scopes) {
      const account = await firstAccount();
      if (account) {
        try {
          return (await app.acquireTokenSilent({ account, scopes: [...scopes] })).accessToken;
        } catch (error) {
          if ((error as { name?: unknown } | null)?.name !== 'InteractionRequiredAuthError') {
            throw new SignInError('failed');
          }
        }
      }
      const shared = await interactiveFor(scopes);
      // null: a sign-in for other scopes just finished; start over with the account it cached.
      return shared ? shared.accessToken : auth.getToken(scopes);
    },
    async account() {
      const account = await firstAccount();
      return account ? summarize(account) : null;
    },
    async signIn(signInOptions) {
      const deviceCode = signInOptions?.deviceCode;
      let result: AuthenticationResult | null;
      if (deviceCode) {
        try {
          result = await app.acquireTokenByDeviceCode({
            scopes: [...MAIL_SCOPES],
            deviceCodeCallback: (response) => deviceCode(response.message),
          });
        } catch (error) {
          throw mapError(error, false);
        }
        if (result) await keepOnly(result);
      } else {
        result = await interactiveFor(MAIL_SCOPES);
        if (!result) return auth.signIn(signInOptions);
      }
      if (!result?.account) throw new SignInError('failed');
      return summarize(result.account);
    },
    async signOut() {
      for (const account of await app.getAllAccounts()) await app.removeAccount(account);
    },
  };
  return auth;
}

export function unconfiguredAuth(): MicrosoftAuth {
  const reject = () => Promise.reject(new SignInError('not_configured'));
  return { getToken: reject, account: reject, signIn: reject, signOut: reject };
}
