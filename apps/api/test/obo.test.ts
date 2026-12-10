import { type Configuration, InteractionRequiredAuthError, ServerError } from '@azure/msal-node';
import { describe, expect, it } from 'vitest';
import {
  createOboTokenProvider,
  MAIL_SCOPES,
  type OboClient,
  SETTINGS_SCOPES,
} from '../src/auth/obo.ts';
import type { Identity } from '../src/plugins/auth.ts';

const identity = (tenantId: string): Identity => ({
  tenantId,
  userId: 'user',
  accessToken: `incoming-token-${tenantId}`,
});

function fakeFactory(behavior: () => Promise<unknown> = async () => ({ accessToken: 'graph' })) {
  const configs: Configuration[] = [];
  const requests: { authority: string | undefined; oboAssertion: string; scopes: string[] }[] = [];
  const createClient = (configuration: Configuration): OboClient => {
    configs.push(configuration);
    return {
      acquireTokenOnBehalfOf: async (request) => {
        requests.push({
          authority: configuration.auth.authority,
          oboAssertion: request.oboAssertion,
          scopes: request.scopes,
        });
        return (await behavior()) as never;
      },
    };
  };
  return { configs, requests, createClient };
}

const options = { apiClientId: 'api-client', apiClientSecret: 'api-secret' };

describe('createOboTokenProvider', () => {
  it('exchanges the incoming token with a per-tenant authority', async () => {
    const fake = fakeFactory();
    const obo = createOboTokenProvider({ ...options, createClient: fake.createClient });
    expect(await obo(identity('tenant-a'), MAIL_SCOPES)).toBe('graph');
    await obo(identity('tenant-a'), SETTINGS_SCOPES);
    await obo(identity('tenant-b'), MAIL_SCOPES);

    expect(fake.configs.map((c) => c.auth)).toEqual([
      {
        clientId: 'api-client',
        clientSecret: 'api-secret',
        authority: 'https://login.microsoftonline.com/tenant-a',
      },
      {
        clientId: 'api-client',
        clientSecret: 'api-secret',
        authority: 'https://login.microsoftonline.com/tenant-b',
      },
    ]);
    expect(fake.requests).toEqual([
      {
        authority: 'https://login.microsoftonline.com/tenant-a',
        oboAssertion: 'incoming-token-tenant-a',
        scopes: [
          'https://graph.microsoft.com/Mail.ReadWrite',
          'https://graph.microsoft.com/User.Read',
        ],
      },
      {
        authority: 'https://login.microsoftonline.com/tenant-a',
        oboAssertion: 'incoming-token-tenant-a',
        scopes: ['https://graph.microsoft.com/MailboxSettings.ReadWrite'],
      },
      {
        authority: 'https://login.microsoftonline.com/tenant-b',
        oboAssertion: 'incoming-token-tenant-b',
        scopes: MAIL_SCOPES,
      },
    ]);
  });

  it('keeps at most cacheSize clients, evicting the least recently used', async () => {
    const fake = fakeFactory();
    const obo = createOboTokenProvider({
      ...options,
      cacheSize: 2,
      createClient: fake.createClient,
    });
    const created = () => fake.configs.map((c) => c.auth.authority?.split('/').pop());

    await obo(identity('a'), MAIL_SCOPES);
    await obo(identity('b'), MAIL_SCOPES);
    await obo(identity('a'), MAIL_SCOPES); // a is now the most recent
    await obo(identity('c'), MAIL_SCOPES); // evicts b
    expect(created()).toEqual(['a', 'b', 'c']);
    await obo(identity('a'), MAIL_SCOPES); // still cached
    expect(created()).toEqual(['a', 'b', 'c']);
    await obo(identity('b'), MAIL_SCOPES); // recreated
    expect(created()).toEqual(['a', 'b', 'c', 'b']);
  });

  it.each<[string, () => unknown]>([
    [
      'InteractionRequiredAuthError',
      () => new InteractionRequiredAuthError('interaction_required', 'corr'),
    ],
    [
      'invalid_grant',
      () => new ServerError('invalid_grant', 'corr', 'AADSTS50013: assertion failed'),
    ],
    [
      'consent_required suberror',
      () => new ServerError('invalid_request', 'corr', 'x', 'consent_required'),
    ],
    [
      'AADSTS65001',
      () =>
        new ServerError(
          'invalid_request',
          'corr',
          'AADSTS65001: The user or administrator has not consented',
        ),
    ],
  ])('maps %s to 403 consent_required', async (_name, makeError) => {
    const fake = fakeFactory(() => Promise.reject(makeError()));
    const obo = createOboTokenProvider({ ...options, createClient: fake.createClient });
    await expect(obo(identity('t'), MAIL_SCOPES)).rejects.toMatchObject({
      code: 'consent_required',
      statusCode: 403,
    });
  });

  it.each<[string, () => Promise<unknown>]>([
    ['a network failure', () => Promise.reject(new Error('ECONNRESET'))],
    [
      'a server error',
      () => Promise.reject(new ServerError('temporarily_unavailable', 'corr', 'AADSTS90033')),
    ],
    ['a null result', async () => null],
    ['a result without a token', async () => ({ accessToken: '' })],
  ])('maps %s to 502 graph_error without leaking details', async (_name, behavior) => {
    const fake = fakeFactory(behavior);
    const obo = createOboTokenProvider({ ...options, createClient: fake.createClient });
    const error = await obo(identity('t'), MAIL_SCOPES).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'graph_error', statusCode: 502 });
    expect(String((error as Error).message)).not.toMatch(/AADSTS|ECONN/);
  });
});
