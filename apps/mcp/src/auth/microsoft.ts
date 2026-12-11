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
/** How long to wait for Microsoft to issue a sign-in code when no browser can open. */
export const DEVICE_CODE_START_MS = 30_000;

export type SignInErrorCode =
  | 'timed_out'
  | 'no_browser'
  | 'device_code'
  | 'cancelled'
  | 'consent_required'
  | 'failed'
  | 'not_configured';

const MESSAGES: Record<SignInErrorCode, string> = {
  timed_out:
    'Microsoft sign-in timed out. Ask again to retry, or run "npx jevmail sign-in" in a terminal.',
  no_browser:
    "JevMail couldn't open a browser or start sign-in with a code. Check your internet connection and try again.",
  // Always replaced by Microsoft's own instructions (see deviceCodeError).
  device_code: 'Microsoft sign-in is needed. Then ask again.',
  cancelled: 'Microsoft sign-in was cancelled.',
  consent_required:
    'Your organization needs to approve JevMail before you can sign in. See "For IT admins" in the JevMail user guide.',
  failed: 'Microsoft sign-in failed. Run "npx jevmail sign-in" in a terminal to see more.',
  not_configured:
    "This copy of JevMail has no Microsoft app ID. Set JEVMAIL_CLIENT_ID to your organization's app registration.",
};

export class SignInError extends Error {
  readonly code: SignInErrorCode;
  constructor(code: SignInErrorCode, message?: string) {
    super(message ?? MESSAGES[code]);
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

/** Microsoft's device-code text names the sign-in page and the code; it is not mail content. */
function deviceCodeError(instructions: string): SignInError {
  return new SignInError(
    'device_code',
    `Microsoft sign-in is needed. ${instructions} Then ask again.`,
  );
}

/** Admin consent required (65001) or not granted by policy (90094, 90095). */
const ADMIN_CONSENT_ERRORS = ['AADSTS65001', 'AADSTS90094', 'AADSTS90095'] as const;

function mapError(error: unknown): SignInError {
  if (error instanceof SignInError) return error;
  const e = error as {
    errorCode?: unknown;
    errorMessage?: unknown;
    subError?: unknown;
    name?: unknown;
    message?: unknown;
  } | null;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const code = text(e?.errorCode);
  const name = text(e?.name);
  const message = text(e?.message);
  // "Need admin approval" also comes back as access_denied, so check it before cancelled.
  // AADSTS65004 (the user declined) stays cancelled.
  const details = `${code} ${message} ${text(e?.errorMessage)} ${text(e?.subError)}`;
  if (ADMIN_CONSENT_ERRORS.some((aadsts) => details.includes(aadsts))) {
    return new SignInError('consent_required');
  }
  if (code === 'user_cancelled' || code === 'access_denied' || name === 'user_cancelled') {
    return new SignInError('cancelled');
  }
  if (message.includes('consent_required') || code === 'consent_required') {
    return new SignInError('consent_required');
  }
  return new SignInError('failed');
}

/**
 * The sign-in in progress, shared by every caller that needs one. A browser sign-in covers
 * its scopes; a code sign-in waits for the user on another device, and every call that needs
 * sign-in meanwhile gets the same instructions instead of starting another.
 */
type Inflight =
  | { kind: 'browser'; scopes: readonly string[]; promise: Promise<AuthenticationResult> }
  | { kind: 'device_code'; error: SignInError };

export function createMicrosoftAuth(options: {
  app: TokenApp;
  openBrowser: (url: string) => Promise<void>;
  timeoutMs?: number;
  deviceCodeStartMs?: number;
}): MicrosoftAuth {
  const { app, openBrowser } = options;
  const timeoutMs = options.timeoutMs ?? SIGN_IN_TIMEOUT_MS;
  const deviceCodeStartMs = options.deviceCodeStartMs ?? DEVICE_CODE_START_MS;
  let inflight: Inflight | null = null;

  /**
   * Starts a device-code sign-in for these scopes and resolves with the error to show:
   * Microsoft's instructions once it gives a code, or no_browser if no code comes in time.
   * The flow then keeps waiting in the background for the user to enter the code.
   */
  async function startDeviceCode(scopes: readonly string[]): Promise<SignInError> {
    let showCode: (instructions: string) => void = () => {};
    const shown = new Promise<string>((resolve) => {
      showCode = resolve;
    });
    const request: DeviceCodeRequest = {
      scopes: [...scopes],
      deviceCodeCallback: (response) => showCode(response.message),
    };
    let flow: Promise<AuthenticationResult | null>;
    try {
      flow = app.acquireTokenByDeviceCode(request);
    } catch {
      return new SignInError('no_browser');
    }
    const ended = flow.then(
      () => null,
      () => null,
    );
    let timer: NodeJS.Timeout | undefined;
    const gaveUp = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), deviceCodeStartMs);
      timer.unref();
    });
    const instructions = await Promise.race([shown, ended, gaveUp]);
    clearTimeout(timer);
    if (instructions === null) {
      request.cancel = true;
      return new SignInError('no_browser');
    }
    const entry: Inflight = { kind: 'device_code', error: deviceCodeError(instructions) };
    inflight = entry;
    const clear = () => {
      if (inflight === entry) inflight = null;
    };
    flow
      .then((signedIn) => (signedIn ? keepOnly(signedIn) : undefined))
      .catch(() => {})
      .finally(clear);
    return entry.error;
  }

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
      let signedIn: AuthenticationResult;
      try {
        signedIn = await Promise.race([signIn, timeout]);
      } catch (error) {
        clearTimeout(timer);
        // No browser (e.g. over SSH): sign in with a code shown in the tool result instead.
        if (browserFailed) throw await startDeviceCode(scopes);
        throw mapError(error);
      }
      clearTimeout(timer);
      await keepOnly(signedIn);
      return signedIn;
    })();
    const entry: Inflight = { kind: 'browser', scopes: [...scopes], promise: attempt };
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
    if (current.kind === 'device_code') throw current.error;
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
          throw mapError(error);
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
