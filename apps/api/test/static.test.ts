import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ApiErrorSchema, PublicConfigSchema } from '#contracts';
import { FRAME_ANCESTORS } from '../src/plugins/security.ts';
import {
  CACHE_ICON,
  CACHE_IMMUTABLE,
  CACHE_NO_CACHE,
  MissingBuildError,
} from '../src/plugins/static.ts';
import { makeApp, makeProductionApp, type TestApp } from './helpers.ts';

let root: string;
let current: TestApp | undefined;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'jevmail-dist-'));
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'taskpane.html'), '<!doctype html><title>JevMail</title>');
  writeFileSync(join(root, 'assets', 'taskpane-0eZqgz_D.js'), 'console.log(1)');
  writeFileSync(join(root, 'assets', 'fluent-D7ywfWno.css'), 'a{}');
  writeFileSync(join(root, 'assets', 'icon-64.png'), 'png');
  writeFileSync(join(root, 'assets', 'unhashed.js'), 'x');
  writeFileSync(join(root, '.env'), 'SECRET=1');
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

async function app() {
  current = await makeProductionApp(root);
  return current.app;
}

describe('static add-in in production', () => {
  it('serves taskpane.html with no-cache', async () => {
    const res = await (await app()).inject({ url: '/taskpane.html' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['cache-control']).toBe(CACHE_NO_CACHE);
    expect(res.body).toContain('JevMail');
  });

  it.each([
    ['/assets/taskpane-0eZqgz_D.js', CACHE_IMMUTABLE],
    ['/assets/fluent-D7ywfWno.css', CACHE_IMMUTABLE],
    ['/assets/icon-64.png', CACHE_ICON],
    ['/assets/unhashed.js', CACHE_NO_CACHE],
  ])('serves %s with %s', async (url, cacheControl) => {
    const res = await (await app()).inject({ url });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe(cacheControl);
  });

  it('redirects / to /taskpane.html', async () => {
    const res = await (await app()).inject({ url: '/' });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/taskpane.html');
  });

  it.each(['/missing.js', '/assets/', '/assets', '/.env', '/../package.json', '/api/nope'])(
    'answers %s with the API 404',
    async (url) => {
      const res = await (await app()).inject({ url });
      expect(res.statusCode).toBe(404);
      expect(ApiErrorSchema.parse(res.json()).error.code).toBe('not_found');
    },
  );

  it('keeps the API routes working', async () => {
    const a = await app();
    expect((await a.inject({ url: '/api/health' })).json()).toEqual({
      status: 'ok',
      mode: 'live',
      jevMode: 'mock',
    });
    const config = PublicConfigSchema.parse((await a.inject({ url: '/api/config' })).json());
    expect(config.mode).toBe('live');
    const scan = await a.inject({ method: 'POST', url: '/api/scan', payload: {} });
    expect(scan.statusCode).toBe(401);
  });

  it('fails fast when the build is missing', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'jevmail-empty-'));
    try {
      await expect(makeProductionApp(empty)).rejects.toThrow(MissingBuildError);
      await expect(makeProductionApp(empty)).rejects.toThrow(/npm run build/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('security headers', () => {
  function directives(header: string | string[] | number | undefined): Map<string, string[]> {
    return new Map(
      String(header)
        .split(';')
        .map((d) => d.trim().split(/\s+/))
        .filter((parts) => parts[0])
        .map(([name, ...values]) => [name as string, values]),
    );
  }

  it('sends the production CSP and no X-Frame-Options', async () => {
    const res = await (await app()).inject({ url: '/taskpane.html' });
    expect(res.headers['x-frame-options']).toBeUndefined();
    const csp = directives(res.headers['content-security-policy']);
    expect(Object.fromEntries(csp)).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'", 'https://appsforoffice.microsoft.com'],
      'script-src-attr': ["'none'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:'],
      'connect-src': ["'self'", 'https://login.microsoftonline.com'],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'frame-ancestors': [
        "'self'",
        'https://outlook.office.com',
        'https://outlook.office365.com',
        'https://*.cloud.microsoft',
      ],
      'upgrade-insecure-requests': [],
    });
    expect(csp.get('frame-ancestors')).toEqual([...FRAME_ANCESTORS]);
  });

  it('keeps the other helmet defaults', async () => {
    const res = await (await app()).inject({ url: '/taskpane.html' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('sends no CSP and no X-Frame-Options in development', async () => {
    current = await makeApp();
    const res = await current.app.inject({ url: '/api/health' });
    expect(res.headers['content-security-policy']).toBeUndefined();
    expect(res.headers['x-frame-options']).toBeUndefined();
  });
});
