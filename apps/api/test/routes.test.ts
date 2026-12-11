import { afterEach, describe, expect, it } from 'vitest';
import { ApiErrorSchema, PublicConfigSchema } from '#contracts';
import { HealthResponseSchema } from '../src/routes/health.ts';
import { makeApp, makeLiveApp, type TestApp } from './helpers.ts';

let current: TestApp['app'] | undefined;
afterEach(async () => {
  await current?.close();
  current = undefined;
});

async function demoApp() {
  current = (await makeApp()).app;
  return current;
}

async function liveApp() {
  current = (await makeLiveApp()).app;
  return current;
}

describe('GET /api/health', () => {
  it('reports demo mode', async () => {
    const res = await (await demoApp()).inject({ url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(HealthResponseSchema.parse(res.json())).toEqual({
      status: 'ok',
      mode: 'demo',
      jevMode: 'mock',
    });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('reports live mode', async () => {
    const res = await (await liveApp()).inject({ url: '/api/health' });
    expect(HealthResponseSchema.parse(res.json())).toEqual({
      status: 'ok',
      mode: 'live',
      jevMode: 'mock',
    });
  });
});

describe('GET /api/config', () => {
  it('has no auth settings in demo mode', async () => {
    const res = await (await demoApp()).inject({ url: '/api/config' });
    expect(PublicConfigSchema.parse(res.json())).toEqual({
      mode: 'demo',
      jevMode: 'mock',
      auth: null,
    });
  });

  it('returns the add-in client ID, authority and API scope in live mode, without secrets', async () => {
    const res = await (await liveApp()).inject({ url: '/api/config' });
    expect(PublicConfigSchema.parse(res.json())).toEqual({
      mode: 'live',
      jevMode: 'mock',
      auth: {
        clientId: '11111111-1111-4111-8111-111111111111',
        authority: 'https://login.microsoftonline.com/organizations',
        apiScope: 'api://22222222-2222-4222-8222-222222222222/access_as_user',
      },
    });
    expect(res.body).not.toContain('secret');
  });
});

describe('unknown routes', () => {
  it('answer 404 in the ApiError shape', async () => {
    const app = await demoApp();
    for (const url of ['/api/nope', '/api/scan']) {
      const res = await app.inject({ url });
      expect(res.statusCode).toBe(404);
      expect(ApiErrorSchema.parse(res.json()).error.code).toBe('not_found');
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });
});
