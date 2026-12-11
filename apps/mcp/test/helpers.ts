import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMockJev } from '#jev';
import { createDemoMailbox } from '#mailbox';
import type { ServerDeps } from '../src/deps.ts';
import { createLogger } from '../src/log.ts';
import { createJevMailServer } from '../src/server.ts';

export const NOW = new Date('2026-10-13T12:00:00.000Z');

export function makeDeps(overrides: Partial<ServerDeps> = {}): ServerDeps {
  const mailbox = createDemoMailbox(NOW);
  return {
    demo: true,
    mailbox: async () => mailbox,
    account: async () => ({ username: 'you@example.org', accountType: 'work_or_school' }),
    jev: createMockJev(),
    keySource: 'demo',
    keyState: { rejected: false },
    model: 'jev-mock',
    settings: { vipSenders: [], flagP1: true, scanLimit: 10 },
    ignoredSettings: [],
    clock: () => NOW,
    log: createLogger('silent'),
    jevConcurrency: 4,
    ...overrides,
  };
}

export async function connect(deps: ServerDeps): Promise<Client> {
  const server = createJevMailServer(deps);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}
