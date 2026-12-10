// Process entry point: loads validated config, builds the app, and listens on
// API_HOST:API_PORT (loopback in development; TLS terminates at the platform in
// production). Handles graceful shutdown.

import { type AppDeps, buildApp } from './app.ts';
import { createOboTokenProvider, MAIL_SCOPES, SETTINGS_SCOPES } from './auth/obo.ts';
import { createTokenVerifier } from './auth/verifyToken.ts';
import { type Config, ConfigError, loadConfig } from './config.ts';
import { createTypeSafeJev, type JevClient } from './jev/client.ts';
import { createMockJev } from './jev/mock.ts';
import { createDemoMailbox } from './mailbox/demo.ts';
import { createGraphMailbox } from './mailbox/graph.ts';
import { createGraphClient } from './mailbox/graphClient.ts';
import { MissingBuildError } from './plugins/static.ts';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

let config: Config;
try {
  config = loadConfig();
} catch (error) {
  fail(error instanceof ConfigError ? error.message : 'Failed to load configuration');
}

const clock = () => new Date();

function jevClient(config: Config): JevClient {
  if (config.jevMode === 'mock') return createMockJev();
  // loadConfig requires TYPESAFE_API_KEY when JEV_MODE=live outside demo mode.
  if (!config.typesafe.apiKey) fail('TYPESAFE_API_KEY is required when JEV_MODE=live');
  return createTypeSafeJev({ apiKey: config.typesafe.apiKey, model: config.typesafe.defaultModel });
}

function dependencies(config: Config): AppDeps {
  if (config.demoMode) {
    const demoMailbox = createDemoMailbox(clock());
    return { config, mailboxFor: () => demoMailbox, jev: createMockJev(), clock };
  }
  const { entra } = config;
  if (!entra) fail('Live mode needs the ENTRA_* settings');
  const obo = createOboTokenProvider({
    apiClientId: entra.apiClientId,
    apiClientSecret: entra.apiClientSecret,
  });
  return {
    config,
    clock,
    jev: jevClient(config),
    verifyToken: createTokenVerifier({
      apiClientId: entra.apiClientId,
      addinClientId: entra.addinClientId,
      allowedTenants: entra.allowedTenants,
    }),
    // Each client asks for its token on first use, so the settings token is only
    // requested when categories are provisioned.
    mailboxFor: (identity) =>
      createGraphMailbox(
        createGraphClient({ getToken: () => obo(identity, MAIL_SCOPES) }),
        createGraphClient({ getToken: () => obo(identity, SETTINGS_SCOPES) }),
      ),
  };
}

let app: Awaited<ReturnType<typeof buildApp>>;
try {
  app = await buildApp(dependencies(config));
} catch (error) {
  fail(error instanceof MissingBuildError ? error.message : 'Failed to start the API');
}

let closing = false;
const shutdown = async (signal: string) => {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, 'shutting down');
  try {
    await app.close();
    process.exit(0);
  } catch {
    process.exit(1);
  }
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error({ errCode: (error as { code?: unknown }).code }, 'failed to listen');
  process.exit(1);
}
