import { afterEach, describe, expect, it } from 'vitest';
import { ApiErrorSchema, ProvisionCategoriesResponseSchema } from '#contracts';
import { MANAGED_CATEGORIES } from '#triage';
import { AppError } from '../src/lib/errors.ts';
import { createDemoMailbox } from '../src/mailbox/demo.ts';
import { makeApp, makeLiveApp, NOW, type TestApp } from './helpers.ts';

let current: TestApp | undefined;
afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

const NAMES = MANAGED_CATEGORIES.map((c) => c.displayName);
const provision = (t: TestApp, headers: Record<string, string> = {}) =>
  t.app.inject({ method: 'POST', url: '/api/categories/provision', headers });

describe('POST /api/categories/provision', () => {
  it('creates the managed categories once, then reports them as existing', async () => {
    current = await makeApp();
    const first = await provision(current);
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(ProvisionCategoriesResponseSchema.parse(first.json())).toEqual({
      created: NAMES,
      existing: [],
    });

    const second = await provision(current);
    expect(ProvisionCategoriesResponseSchema.parse(second.json())).toEqual({
      created: [],
      existing: NAMES,
    });
    expect(current.mailbox.masterCategories()).toEqual(NAMES);
  });

  it('matches names case-insensitively in the demo mailbox', async () => {
    const mailbox = createDemoMailbox(NOW);
    await mailbox.ensureMasterCategories([{ displayName: 'jev · p1 critical', color: 'preset0' }]);
    const result = await mailbox.ensureMasterCategories(MANAGED_CATEGORIES);
    expect(result.existing).toEqual(['Jev · P1 Critical']);
    expect(result.created).toEqual(NAMES.slice(1));
  });

  it('answers a consent failure with 403 consent_required', async () => {
    const demo = createDemoMailbox(NOW);
    current = await makeLiveApp({
      verifyToken: async () => ({ tenantId: 't', userId: 'u' }),
      mailboxFor: () => ({
        ...demo,
        ensureMasterCategories: () =>
          Promise.reject(new AppError('consent_required', 403, 'Consent is required')),
      }),
    });
    const res = await provision(current, { authorization: 'Bearer token' });
    expect(res.statusCode).toBe(403);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('consent_required');
  });

  it('requires sign-in in live mode', async () => {
    current = await makeLiveApp();
    const res = await provision(current);
    expect(res.statusCode).toBe(401);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('auth_required');
  });
});
