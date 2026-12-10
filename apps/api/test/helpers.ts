// Shared test setup: demo and live apps with a fixed clock, injectable Jev client,
// token verifier and config.

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import type { TokenVerifier } from '../src/auth/verifyToken.ts';
import { loadConfig } from '../src/config.ts';
import type { JevClient } from '../src/jev/client.ts';
import { createMockJev } from '../src/jev/mock.ts';
import { createDemoMailbox, type DemoMailbox } from '../src/mailbox/demo.ts';
import type { MailboxFactory } from '../src/mailbox/types.ts';

export const NOW = new Date('2026-10-13T12:00:00.000Z');

/** Live mode without production's static serving; see makeProductionApp for that. */
export const LIVE_ENV = {
  NODE_ENV: 'development',
  DEMO_MODE: 'false',
  LOG_LEVEL: 'silent',
  JEV_MODE: 'mock',
  SCAN_COOLDOWN_SECONDS: '0',
  ENTRA_ADDIN_CLIENT_ID: '11111111-1111-4111-8111-111111111111',
  ENTRA_API_CLIENT_ID: '22222222-2222-4222-8222-222222222222',
  ENTRA_API_CLIENT_SECRET: 'dummy-client-secret',
};

export interface TestApp {
  app: FastifyInstance;
  mailbox: DemoMailbox;
}

export async function makeApp(
  options: { env?: Record<string, string>; jev?: JevClient } = {},
): Promise<TestApp> {
  const config = loadConfig({ LOG_LEVEL: 'silent', SCAN_COOLDOWN_SECONDS: '0', ...options.env });
  const mailbox = createDemoMailbox(NOW);
  const app = await buildApp({
    config,
    mailboxFor: () => mailbox,
    jev: options.jev ?? createMockJev(),
    clock: () => NOW,
  });
  return { app, mailbox };
}

/** A live-mode app whose mailbox is the demo mailbox unless `mailboxFor` is given. */
export async function makeLiveApp(
  options: {
    verifyToken?: TokenVerifier;
    mailboxFor?: MailboxFactory;
    env?: Record<string, string>;
    staticRoot?: string;
  } = {},
): Promise<TestApp> {
  const mailbox = createDemoMailbox(NOW);
  const app = await buildApp({
    config: loadConfig({ ...LIVE_ENV, ...options.env }),
    staticRoot: options.staticRoot,
    mailboxFor: options.mailboxFor ?? (() => mailbox),
    jev: createMockJev(),
    clock: () => NOW,
    verifyToken:
      options.verifyToken ??
      (() => Promise.reject(new Error('verifyToken was not expected to be called'))),
  });
  return { app, mailbox };
}

/** A production app (live mode, static serving) over the given dist/addin folder. */
export function makeProductionApp(staticRoot: string): Promise<TestApp> {
  return makeLiveApp({ env: { NODE_ENV: 'production', DEMO_MODE: '' }, staticRoot });
}
