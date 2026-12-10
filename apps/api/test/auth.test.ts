import { afterEach, describe, expect, it } from 'vitest';
import { ApiErrorSchema, ScanResponseSchema } from '#contracts';
import type { TokenVerifier } from '../src/auth/verifyToken.ts';
import { AppError } from '../src/lib/errors.ts';
import { createDemoMailbox } from '../src/mailbox/demo.ts';
import type { Identity } from '../src/plugins/auth.ts';
import { makeLiveApp, NOW, type TestApp } from './helpers.ts';

let current: TestApp | undefined;
afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

const TID = '33333333-3333-4333-8333-333333333333';

const fakeVerifier: TokenVerifier = async (token) => {
  if (token === 'good-token') return { tenantId: TID, userId: 'user-1' };
  if (token === 'blocked-token') {
    throw new AppError('tenant_not_allowed', 403, 'Your organization is not allowed');
  }
  throw new AppError('invalid_token', 401, 'Invalid access token');
};

async function setup() {
  const identities: Identity[] = [];
  const mailbox = createDemoMailbox(NOW);
  current = await makeLiveApp({
    verifyToken: fakeVerifier,
    mailboxFor: (identity) => {
      identities.push(identity);
      return mailbox;
    },
  });
  return { app: current.app, identities };
}

const scan = (app: TestApp['app'], authorization?: string) =>
  app.inject({
    method: 'POST',
    url: '/api/scan',
    payload: {},
    headers: authorization ? { authorization } : {},
  });

describe('auth plugin in live mode', () => {
  it('answers a request without a token with 401 auth_required', async () => {
    const { app } = await setup();
    const res = await scan(app);
    expect(res.statusCode).toBe(401);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('auth_required');
  });

  it('answers a malformed header with 401 auth_required', async () => {
    const { app } = await setup();
    expect((await scan(app, 'Basic dXNlcjpwYXNz')).json().error.code).toBe('auth_required');
  });

  it('answers a bad token with 401 invalid_token', async () => {
    const { app } = await setup();
    const res = await scan(app, 'Bearer forged-token');
    expect(res.statusCode).toBe(401);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('invalid_token');
  });

  it('answers a blocked tenant with 403 tenant_not_allowed', async () => {
    const { app } = await setup();
    const res = await scan(app, 'Bearer blocked-token');
    expect(res.statusCode).toBe(403);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('tenant_not_allowed');
  });

  it('accepts a valid token and passes the identity to the mailbox, never echoing the token', async () => {
    const { app, identities } = await setup();
    const res = await scan(app, 'Bearer good-token');
    expect(res.statusCode).toBe(200);
    ScanResponseSchema.parse(res.json());
    expect(res.body).not.toContain('good-token');
    expect(identities).toEqual([{ tenantId: TID, userId: 'user-1', accessToken: 'good-token' }]);
  });

  it('protects /api/apply too', async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/apply',
      payload: { messageId: 'demo-msg-01', priority: 'P1', replyState: 'none' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('leaves health and config public', async () => {
    const { app } = await setup();
    expect((await app.inject({ url: '/api/health' })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/config' })).statusCode).toBe(200);
  });
});
