import { afterEach, describe, expect, it } from 'vitest';
import { createDemoMailbox, MailboxError, type MailboxProvider } from '#mailbox';
import type { TokenVerifier } from '../src/auth/verifyToken.ts';
import { makeLiveApp, NOW, type TestApp } from './helpers.ts';

let current: TestApp | undefined;
afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

const verifyToken: TokenVerifier = async () => ({
  tenantId: '33333333-3333-4333-8333-333333333333',
  userId: 'user-1',
});
const headers = { authorization: 'Bearer good-token' };

async function setup(override: Partial<MailboxProvider>) {
  const mailbox: MailboxProvider = { ...createDemoMailbox(NOW), ...override };
  current = await makeLiveApp({ verifyToken, mailboxFor: () => mailbox });
  return current.app;
}

describe('MailboxError mapping', () => {
  it('maps MailboxError graph_error to 502', async () => {
    const app = await setup({
      getProfile: () =>
        Promise.reject(new MailboxError('graph_error', 'Microsoft Graph request failed')),
    });
    const res = await app.inject({ method: 'POST', url: '/api/scan', payload: {}, headers });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: { code: 'graph_error' } });
  });

  it('maps MailboxError not_configured to 501', async () => {
    const app = await setup({
      ensureMasterCategories: () =>
        Promise.reject(
          new MailboxError('not_configured', 'Category provisioning is not configured'),
        ),
    });
    const res = await app.inject({ method: 'POST', url: '/api/categories/provision', headers });
    expect(res.statusCode).toBe(501);
    expect(res.json()).toMatchObject({ error: { code: 'internal_error' } });
  });
});
