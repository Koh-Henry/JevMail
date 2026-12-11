import type { JevClient } from '#jev';
import { createMockJev, createTypeSafeJev, MOCK_MODEL } from '#jev';
import {
  createDemoMailbox,
  createGraphClient,
  createGraphMailbox,
  DEMO_USER_ADDRESS,
  type MailboxProvider,
} from '#mailbox';
import { openSystemBrowser } from './auth/browser.ts';
import {
  createMicrosoftAuth,
  createTokenApp,
  MAIL_SCOPES,
  type MicrosoftAuth,
  SETTINGS_SCOPES,
  type TokenApp,
  unconfiguredAuth,
} from './auth/microsoft.ts';
import { openSecureStore, type SecureStore } from './auth/secureStore.ts';
import type { McpConfig } from './config.ts';
import type { ServerDeps } from './deps.ts';
import { createLogger, type Logger } from './log.ts';
import { resolveTypeSafeKey } from './typesafeKey.ts';

export interface RuntimeOptions {
  config: McpConfig;
  /** undefined opens the default store; an explicit null means no secure store. */
  secureStore?: SecureStore | null;
  tokenApp?: TokenApp;
  openBrowser?: (url: string) => Promise<void>;
  jevFactory?: (apiKey: string, model: string) => JevClient;
  clock?: () => Date;
  log?: Logger;
}

export interface Runtime {
  deps: ServerDeps;
  auth: MicrosoftAuth;
  store: SecureStore | null;
}

export async function createRuntime(options: RuntimeOptions): Promise<Runtime> {
  const { config } = options;
  const clock = options.clock ?? (() => new Date());
  const log = options.log ?? createLogger(config.logLevel);
  const store =
    options.secureStore === undefined ? await openSecureStore(config.dataDir) : options.secureStore;

  const common = {
    demo: config.demo,
    model: config.model,
    settings: {
      vipSenders: config.vipSenders,
      flagP1: config.flagP1,
      scanLimit: config.scanLimit,
    },
    ignoredSettings: config.ignoredSettings,
    keyState: { rejected: false },
    jevConcurrency: 4,
    clock,
    log,
  };

  if (config.demo) {
    const mailbox = createDemoMailbox(clock());
    const auth = unconfiguredAuth();
    return {
      deps: {
        ...common,
        model: MOCK_MODEL,
        mailbox: async () => mailbox,
        account: async () => ({ username: DEMO_USER_ADDRESS, accountType: 'work_or_school' }),
        jev: createMockJev(),
        keySource: 'demo',
      },
      auth,
      store,
    };
  }

  const auth =
    config.clientId === ''
      ? unconfiguredAuth()
      : createMicrosoftAuth({
          app:
            options.tokenApp ??
            createTokenApp({ clientId: config.clientId, cachePlugin: store?.cachePlugin ?? null }),
          openBrowser: options.openBrowser ?? ((url) => openSystemBrowser(url)),
        });

  const { key, source } = await resolveTypeSafeKey(config.typesafeApiKey, store, log);
  const jevFactory =
    options.jevFactory ?? ((apiKey: string, model: string) => createTypeSafeJev({ apiKey, model }));

  let mailbox: Promise<MailboxProvider> | null = null;
  // The key behind deps.jev. Compared in memory only; never logged.
  let keyInUse = key;
  const deps: ServerDeps = {
    ...common,
    mailbox: () => {
      mailbox ??= Promise.resolve(
        createGraphMailbox(
          createGraphClient({ getToken: () => auth.getToken(MAIL_SCOPES) }),
          createGraphClient({ getToken: () => auth.getToken(SETTINGS_SCOPES) }),
        ),
      );
      return mailbox;
    },
    account: async () => {
      try {
        return await auth.account();
      } catch {
        return null;
      }
    },
    jev: key === null ? null : jevFactory(key, config.model),
    keySource: source,
    refreshKey: async () => {
      if (deps.keySource === 'env') return;
      const next = await resolveTypeSafeKey(null, store, log);
      // An unreadable store keeps the current key; resolveTypeSafeKey has logged it.
      if (next.unreadable || next.key === keyInUse) return;
      keyInUse = next.key;
      deps.jev = next.key === null ? null : jevFactory(next.key, config.model);
      deps.keySource = next.key === null ? 'none' : 'stored';
      deps.keyState.rejected = false;
    },
  };
  return { deps, auth, store };
}
