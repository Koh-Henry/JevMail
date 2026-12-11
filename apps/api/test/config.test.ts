import { describe, expect, it } from 'vitest';
import { MAX_SCAN_LIMIT } from '#contracts';
import { ConfigError, loadConfig } from '../src/config.ts';

const LIVE = {
  NODE_ENV: 'production',
  ENTRA_ADDIN_CLIENT_ID: '11111111-1111-4111-8111-111111111111',
  ENTRA_API_CLIENT_ID: '22222222-2222-4222-8222-222222222222',
  ENTRA_API_CLIENT_SECRET: 'super-secret-value',
  TYPESAFE_API_KEY: 'ts-key-value',
};

function errorOf(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error('expected a ConfigError');
}

describe('loadConfig', () => {
  it('uses the .env.example defaults in development', () => {
    expect(loadConfig({})).toEqual({
      nodeEnv: 'development',
      isProduction: false,
      demoMode: true,
      jevMode: 'mock',
      logLevel: 'info',
      host: '127.0.0.1',
      port: 3001,
      publicOrigin: 'https://localhost:3000',
      entra: null,
      typesafe: { apiKey: null, defaultModel: 'jev-1.13.0' },
      jevConcurrency: 4,
      scan: { defaultLimit: 10, maxLimit: 25, cooldownSeconds: 15 },
    });
  });

  it('treats empty values as unset', () => {
    expect(loadConfig({ API_PORT: '', ENTRA_API_CLIENT_ID: '  ' }).port).toBe(3001);
  });

  it('parses booleans and numbers', () => {
    const config = loadConfig({ DEMO_MODE: 'TRUE', API_PORT: '4000', SCAN_COOLDOWN_SECONDS: '0' });
    expect(config.demoMode).toBe(true);
    expect(config.port).toBe(4000);
    expect(config.scan.cooldownSeconds).toBe(0);
  });

  it('refuses DEMO_MODE=true in production', () => {
    expect(errorOf(() => loadConfig({ ...LIVE, DEMO_MODE: 'true' })).variables).toEqual([
      'DEMO_MODE',
    ]);
  });

  it('defaults to live mode in production and requires the Entra and TypeSafe settings', () => {
    const error = errorOf(() => loadConfig({ NODE_ENV: 'production' }));
    expect(error.variables).toEqual([
      'ENTRA_ADDIN_CLIENT_ID',
      'ENTRA_API_CLIENT_ID',
      'ENTRA_API_CLIENT_SECRET',
      'TYPESAFE_API_KEY',
    ]);
  });

  it('does not require TYPESAFE_API_KEY when JEV_MODE=mock', () => {
    const { TYPESAFE_API_KEY: _, ...withoutKey } = LIVE;
    const config = loadConfig({ ...withoutKey, JEV_MODE: 'mock' });
    expect(config.demoMode).toBe(false);
    expect(config.jevMode).toBe('mock');
    expect(config.typesafe.apiKey).toBeNull();
  });

  it('builds the Entra settings in live mode', () => {
    const config = loadConfig({ ...LIVE, ENTRA_ALLOWED_TENANTS: LIVE.ENTRA_ADDIN_CLIENT_ID });
    expect(config.entra).toEqual({
      addinClientId: LIVE.ENTRA_ADDIN_CLIENT_ID,
      apiClientId: LIVE.ENTRA_API_CLIENT_ID,
      apiClientSecret: LIVE.ENTRA_API_CLIENT_SECRET,
      apiScope: `api://${LIVE.ENTRA_API_CLIENT_ID}/access_as_user`,
      allowedTenants: [LIVE.ENTRA_ADDIN_CLIENT_ID],
    });
    expect(loadConfig({ ...LIVE, ENTRA_API_SCOPE: 'api://custom/scope' }).entra?.apiScope).toBe(
      'api://custom/scope',
    );
  });

  it('caps SCAN_MAX_LIMIT at MAX_SCAN_LIMIT', () => {
    expect(loadConfig({ SCAN_MAX_LIMIT: String(MAX_SCAN_LIMIT) }).scan.maxLimit).toBe(
      MAX_SCAN_LIMIT,
    );
    expect(
      errorOf(() => loadConfig({ SCAN_MAX_LIMIT: String(MAX_SCAN_LIMIT + 1) })).variables,
    ).toEqual(['SCAN_MAX_LIMIT']);
  });

  it('refuses a default limit above the maximum', () => {
    expect(
      errorOf(() => loadConfig({ SCAN_DEFAULT_LIMIT: '20', SCAN_MAX_LIMIT: '15' })).variables,
    ).toEqual(['SCAN_DEFAULT_LIMIT']);
  });

  it('names the variable but never its value', () => {
    const error = errorOf(() =>
      loadConfig({ ...LIVE, ENTRA_API_CLIENT_ID: 'leaky-secret-123', API_PORT: 'leaky-port' }),
    );
    expect(error.message).toContain('ENTRA_API_CLIENT_ID');
    expect(error.message).toContain('API_PORT');
    expect(error.message).not.toContain('leaky');
    expect(error.message).not.toContain(LIVE.ENTRA_API_CLIENT_SECRET);
  });
});
