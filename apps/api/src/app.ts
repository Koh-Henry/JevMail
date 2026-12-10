// buildApp(deps): creates the Fastify instance and registers plugins and routes. The
// mailbox provider and Jev client are injected so tests can use fastify.inject() with
// fakes. Doesn't listen.

import Fastify, { type FastifyInstance } from 'fastify';
import type { TokenVerifier } from './auth/verifyToken.ts';
import type { Config } from './config.ts';
import type { JevClient } from './jev/client.ts';
import { errorHandler, notFoundHandler } from './lib/errors.ts';
import { loggerOptions } from './lib/logger.ts';
import type { MailboxFactory } from './mailbox/types.ts';
import { registerAuth } from './plugins/auth.ts';
import { BODY_LIMIT_BYTES, registerSecurity } from './plugins/security.ts';
import { registerStatic } from './plugins/static.ts';
import { registerApplyRoute } from './routes/apply.ts';
import { registerCategoriesRoute } from './routes/categories.ts';
import { registerConfigRoute } from './routes/config.ts';
import { registerHealthRoute } from './routes/health.ts';
import { registerScanRoute } from './routes/scan.ts';

export interface AppDeps {
  config: Config;
  /** Builds the mailbox provider for a request's identity. */
  mailboxFor: MailboxFactory;
  jev: JevClient;
  /** The only source of the current time. */
  clock: () => Date;
  /** Verifies Entra access tokens. Required unless config.demoMode is true. */
  verifyToken?: TokenVerifier;
  /** The built add-in, served in production. Defaults to <repo>/dist/addin. */
  staticRoot?: string;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  if (!deps.config.demoMode && !deps.verifyToken) {
    throw new Error('buildApp: verifyToken is required in live mode');
  }
  const app = Fastify({ logger: loggerOptions(deps.config), bodyLimit: BODY_LIMIT_BYTES });

  app.setErrorHandler(errorHandler);
  await registerSecurity(app, deps.config);
  app.setNotFoundHandler({ preHandler: app.rateLimit() }, notFoundHandler);

  // Public routes.
  registerHealthRoute(app, deps.config);
  registerConfigRoute(app, deps.config);

  // Routes that need an identity, in their own encapsulated scope.
  await app.register(async (api) => {
    registerAuth(api, deps.config, deps.verifyToken);
    registerScanRoute(api, deps);
    registerApplyRoute(api, deps);
    registerCategoriesRoute(api, deps);
  });

  // The add-in's static files, after /api so API routes and the 404 handler win.
  if (deps.config.isProduction) await registerStatic(app, deps.staticRoot);

  await app.ready();
  return app;
}
