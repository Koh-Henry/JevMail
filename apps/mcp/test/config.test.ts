import { describe, expect, it } from 'vitest';
import { isUnset, loadMcpConfig } from '../src/config.ts';

// Built so the literal placeholder text the plugin host may pass is not a template-string lint hit.
const placeholder = (name: string) => `$\{user_config.${name}}`;
const defaults = { dataDir: '/d', clientId: 'cid' };
const load = (env: Record<string, string | undefined>) => loadMcpConfig(env, defaults);

describe('isUnset', () => {
  it('detects undefined, blank and placeholders', () => {
    expect(isUnset(undefined)).toBe(true);
    expect(isUnset('  ')).toBe(true);
    expect(isUnset(placeholder('x'))).toBe(true);
    expect(isUnset('abc')).toBe(false);
  });
});

describe('loadMcpConfig', () => {
  it('has defaults', () => {
    expect(load({})).toEqual({
      demo: false,
      typesafeApiKey: null,
      model: 'jev-1.13.0',
      vipSenders: [],
      flagP1: false,
      scanLimit: 10,
      dataDir: '/d',
      clientId: 'cid',
      logLevel: 'warn',
      ignoredSettings: [],
    });
  });
  it('blank or placeholder key is null', () => {
    expect(load({ TYPESAFE_API_KEY: '  ' }).typesafeApiKey).toBeNull();
    expect(load({ TYPESAFE_API_KEY: placeholder('typesafe_api_key') }).typesafeApiKey).toBeNull();
    expect(load({ TYPESAFE_API_KEY: ' k ' }).typesafeApiKey).toBe('k');
  });
  it('placeholder vip senders and empty scan limit give defaults without notes', () => {
    const c = load({ JEVMAIL_VIP_SENDERS: placeholder('vip_senders'), JEVMAIL_SCAN_LIMIT: '' });
    expect(c.vipSenders).toEqual([]);
    expect(c.scanLimit).toBe(10);
    expect(c.ignoredSettings).toEqual([]);
  });
  it('parses vip senders and notes dropped ones', () => {
    const c = load({ JEVMAIL_VIP_SENDERS: 'CEO@Fabrikam.com, @contoso.com;bad-entry' });
    expect(c.vipSenders).toEqual(['ceo@fabrikam.com', '@contoso.com']);
    expect(c.ignoredSettings).toEqual(['JEVMAIL_VIP_SENDERS: 1 entry ignored']);
    expect(load({ JEVMAIL_VIP_SENDERS: 'a b' }).ignoredSettings).toEqual([
      'JEVMAIL_VIP_SENDERS: 2 entries ignored',
    ]);
  });
  it('validates scan limit', () => {
    const note = 'JEVMAIL_SCAN_LIMIT: expected a whole number from 1 to 25';
    expect(load({ JEVMAIL_SCAN_LIMIT: '30' })).toMatchObject({
      scanLimit: 10,
      ignoredSettings: [note],
    });
    expect(load({ JEVMAIL_SCAN_LIMIT: '0' }).scanLimit).toBe(10);
    expect(load({ JEVMAIL_SCAN_LIMIT: '2.5' }).ignoredSettings).toEqual([note]);
    expect(load({ JEVMAIL_SCAN_LIMIT: '5' })).toMatchObject({ scanLimit: 5, ignoredSettings: [] });
  });
  it('handles flags', () => {
    expect(load({ JEVMAIL_FLAG_P1: 'true' }).flagP1).toBe(true);
    expect(load({ JEVMAIL_FLAG_P1: 'false' }).flagP1).toBe(false);
    expect(load({ JEVMAIL_FLAG_P1: '' }).flagP1).toBe(false);
    expect(load({ JEVMAIL_DEMO: 'true' }).demo).toBe(true);
    expect(load({ JEVMAIL_DEMO: placeholder('demo') }).demo).toBe(false);
  });
  it('applies overrides', () => {
    const c = load({ JEVMAIL_CLIENT_ID: 'x', JEVMAIL_DATA_DIR: '/z', TYPESAFE_DEFAULT_MODEL: 'm' });
    expect(c).toMatchObject({ clientId: 'x', dataDir: '/z', model: 'm' });
  });
  it('log level falls back to warn without echoing', () => {
    expect(load({ JEVMAIL_LOG_LEVEL: 'info' }).logLevel).toBe('info');
    const c = load({ JEVMAIL_LOG_LEVEL: 'secret-value' });
    expect(c.logLevel).toBe('warn');
    expect(JSON.stringify(c.ignoredSettings)).not.toContain('secret-value');
  });
});
