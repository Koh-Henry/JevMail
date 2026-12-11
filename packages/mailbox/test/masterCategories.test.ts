import { describe, expect, it } from 'vitest';
import { MANAGED_CATEGORIES } from '#triage';
import { MailboxError } from '../src/errors.ts';
import { createGraphMailbox } from '../src/graph.ts';
import { createGraphClient, GRAPH_BASE } from '../src/graphClient.ts';

interface Call {
  method: string;
  url: string;
  token: string;
  body: unknown;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const URL_ = `${GRAPH_BASE}/me/outlook/masterCategories`;

function setup(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  const tokenRequests: string[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const headers = init?.headers as Record<string, string>;
    const call: Call = {
      method: init?.method ?? 'GET',
      url: String(input),
      token: headers.authorization ?? '',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    return respond(call);
  };
  const client = (name: string) =>
    createGraphClient({
      getToken: async () => {
        tokenRequests.push(name);
        return `${name}-token`;
      },
      fetch: fetchFn,
      sleep: async () => {},
    });
  const mailbox = createGraphMailbox(client('mail'), client('settings'));
  return { calls, tokenRequests, mailbox };
}

describe('graph ensureMasterCategories', () => {
  it('creates only the missing categories with the settings token', async () => {
    const page2 = `${URL_}?$skiptoken=2`;
    const g = setup((call) => {
      if (call.method === 'POST') return json({ id: 'new' }, 201);
      if (call.url === page2) {
        return json({ value: [{ displayName: 'JEV · NEEDS REPLY', color: 'preset19' }] });
      }
      return json({
        value: [
          { displayName: 'Red category', color: 'preset0' },
          { displayName: 'jev · p1 critical', color: 'preset3' },
        ],
        '@odata.nextLink': page2,
      });
    });

    const result = await g.mailbox.ensureMasterCategories(MANAGED_CATEGORIES);
    expect(result).toEqual({
      created: ['Jev · P2 High', 'Jev · P3 Normal', 'Jev · P4 Low', 'Jev · Waiting on Others'],
      existing: ['Jev · P1 Critical', 'Jev · Needs Reply'],
    });

    expect(g.tokenRequests.every((t) => t === 'settings')).toBe(true);
    expect(g.calls.every((c) => c.token === 'Bearer settings-token')).toBe(true);
    expect(g.calls.filter((c) => c.method === 'GET').map((c) => c.url)).toEqual([URL_, page2]);
    // Existing categories are never patched or re-created, whatever their color.
    expect(g.calls.filter((c) => c.method === 'POST')).toEqual(
      [
        { displayName: 'Jev · P2 High', color: 'preset1' },
        { displayName: 'Jev · P3 Normal', color: 'preset7' },
        { displayName: 'Jev · P4 Low', color: 'preset12' },
        { displayName: 'Jev · Waiting on Others', color: 'preset5' },
      ].map((body) => ({ method: 'POST', url: URL_, token: 'Bearer settings-token', body })),
    );
    expect(g.calls.some((c) => c.method === 'PATCH' || c.method === 'DELETE')).toBe(false);
  });

  it('never asks for the settings token for mail operations', async () => {
    const g = setup(() => json({ mail: 'me@contoso.com' }));
    await g.mailbox.getProfile();
    expect(g.tokenRequests).toEqual(['mail']);
  });

  it('treats a 409 on create as existing', async () => {
    const g = setup((call) => (call.method === 'POST' ? json({}, 409) : json({ value: [] })));
    const result = await g.mailbox.ensureMasterCategories(MANAGED_CATEGORIES.slice(0, 1));
    expect(result).toEqual({ created: [], existing: ['Jev · P1 Critical'] });
  });

  it('maps a Graph failure to graph_error', async () => {
    const g = setup((call) => (call.method === 'POST' ? json({}, 500) : json({ value: [] })));
    const error = await g.mailbox
      .ensureMasterCategories(MANAGED_CATEGORIES)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailboxError);
    expect(error).toMatchObject({ code: 'graph_error' });
  });

  it('refuses to run without a settings client', async () => {
    const mailbox = createGraphMailbox(
      createGraphClient({ getToken: async () => 'mail', fetch: async () => json({}) }),
    );
    await expect(mailbox.ensureMasterCategories(MANAGED_CATEGORIES)).rejects.toMatchObject({
      code: 'not_configured',
    });
  });
});
