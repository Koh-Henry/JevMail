import { describe, expect, it } from 'vitest';
import { MailboxError } from '../src/errors.ts';
import { createGraphMailbox, type GraphMessage } from '../src/graph.ts';
import {
  createGraphClient,
  GRAPH_BASE,
  type GraphClient,
  resolveGraphUrl,
} from '../src/graphClient.ts';

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

type Responder = (call: Call) => Response | Promise<Response>;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

function fakeGraph(responder: Responder) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const client = createGraphClient({
    getToken: async () => 'graph-token',
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    fetch: async (input, init) => {
      const call: Call = {
        method: init?.method ?? 'GET',
        url: String(input),
        headers: { ...(init?.headers as Record<string, string>) },
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      return responder(call);
    },
  });
  return { calls, sleeps, client, mailbox: createGraphMailbox(client) };
}

const graphMessage = (overrides: Partial<GraphMessage> = {}): GraphMessage => ({
  id: 'AAkALg/id+with=chars',
  conversationId: 'conv-1',
  subject: 'Hello',
  bodyPreview: 'Preview',
  from: { emailAddress: { name: 'Alex', address: 'alex@contoso.com' } },
  toRecipients: [{ emailAddress: { name: 'Me', address: 'me@contoso.com' } }],
  ccRecipients: [],
  receivedDateTime: '2026-10-13T09:00:00Z',
  importance: 'high',
  hasAttachments: true,
  categories: ['Blue'],
  ...overrides,
});

describe('graph client', () => {
  it('sends the token, ImmutableId preference and JSON headers', async () => {
    const g = fakeGraph(() => json({ mail: 'me@contoso.com' }));
    await g.client.get('/me');
    expect(g.calls[0]?.headers).toEqual({
      authorization: 'Bearer graph-token',
      accept: 'application/json',
      prefer: 'IdType="ImmutableId"',
    });
  });

  it('retries 429 using Retry-After, at most twice', async () => {
    let n = 0;
    const g = fakeGraph(() => (n++ < 2 ? json({}, 429, { 'retry-after': '3' }) : json({ ok: 1 })));
    expect(await g.client.get('/me')).toEqual({ ok: 1 });
    expect(g.sleeps).toEqual([3000, 3000]);

    const always = fakeGraph(() => json({}, 503, { 'retry-after': '1' }));
    await expect(always.client.get('/me')).rejects.toMatchObject({ code: 'graph_error' });
    expect(always.calls).toHaveLength(3);
  });

  it('gives up when Retry-After exceeds 30 seconds', async () => {
    const g = fakeGraph(() => json({}, 429, { 'retry-after': '120' }));
    const error = await g.client.get('/me').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailboxError);
    expect(error).toMatchObject({ code: 'graph_error' });
    expect(g.calls).toHaveLength(1);
    expect(g.sleeps).toEqual([]);
  });

  it('does not retry other failures and hides Graph error text', async () => {
    const g = fakeGraph(() =>
      json({ error: { code: 'ErrorAccessDenied', message: 'Secret detail' } }, 500),
    );
    const error = (await g.client.get('/me').catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(MailboxError);
    expect(error).toMatchObject({ code: 'graph_error' });
    expect(error.message).not.toContain('Secret');
    expect(g.calls).toHaveLength(1);
  });

  it('maps a network failure to graph_error', async () => {
    const g = fakeGraph(() => {
      throw new TypeError('fetch failed');
    });
    await expect(g.client.get('/me')).rejects.toMatchObject({ code: 'graph_error' });
  });

  it('only accepts relative paths and nextLinks under the v1.0 base', () => {
    expect(resolveGraphUrl('/me')).toBe(`${GRAPH_BASE}/me`);
    expect(resolveGraphUrl(`${GRAPH_BASE}/me/messages?$skip=10`)).toBe(
      `${GRAPH_BASE}/me/messages?$skip=10`,
    );
    for (const bad of [
      'me',
      '//evil.example.com/x',
      'https://evil.example.com/v1.0/me',
      'https://graph.microsoft.com/beta/me',
      'https://graph.microsoft.com/v1.0.evil/me',
      'https://graph.microsoft.com.evil.example.com/v1.0/me',
      '/../beta/me',
      'http://graph.microsoft.com/v1.0/me',
    ]) {
      expect(() => resolveGraphUrl(bad), bad).toThrow();
    }
  });

  it('allows at most maxConcurrent requests in flight', async () => {
    let inFlight = 0;
    let peak = 0;
    const client: GraphClient = createGraphClient({
      getToken: async () => 't',
      maxConcurrent: 4,
      fetch: async () => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight--;
        return json({});
      },
    });
    await Promise.all(Array.from({ length: 10 }, () => client.get('/me')));
    expect(peak).toBe(4);
  });
});

describe('graph mailbox', () => {
  it('getProfile uses mail, falling back to userPrincipalName', async () => {
    const g = fakeGraph(() => json({ mail: null, userPrincipalName: 'upn@contoso.com' }));
    expect(await g.mailbox.getProfile()).toEqual({ address: 'upn@contoso.com' });
    expect(g.calls[0]?.url).toBe(`${GRAPH_BASE}/me?$select=mail%2CuserPrincipalName`);

    const withMail = fakeGraph(() => json({ mail: 'me@contoso.com', userPrincipalName: 'x' }));
    expect(await withMail.mailbox.getProfile()).toEqual({ address: 'me@contoso.com' });
  });

  it('listInbox requests the newest messages and maps them', async () => {
    const g = fakeGraph(() =>
      json({
        value: [
          graphMessage(),
          graphMessage({
            id: 'no-sender',
            from: null,
            subject: null,
            bodyPreview: null,
            importance: 'Normal',
            categories: null,
            toRecipients: null,
          }),
        ],
      }),
    );
    const messages = await g.mailbox.listInbox(10);
    expect(g.calls[0]?.method).toBe('GET');
    expect(g.calls[0]?.url).toBe(
      `${GRAPH_BASE}/me/mailFolders/inbox/messages?$select=id%2CconversationId%2Csubject%2CbodyPreview%2Cfrom%2CtoRecipients%2CccRecipients%2CreceivedDateTime%2Cimportance%2ChasAttachments%2Ccategories&$orderby=receivedDateTime%20desc&$top=10`,
    );
    expect(messages).toEqual([
      {
        id: 'AAkALg/id+with=chars',
        conversationId: 'conv-1',
        subject: 'Hello',
        bodyPreview: 'Preview',
        from: { name: 'Alex', address: 'alex@contoso.com' },
        toRecipients: ['me@contoso.com'],
        ccRecipients: [],
        receivedAt: '2026-10-13T09:00:00Z',
        senderImportance: 'high',
        hasAttachments: true,
        categories: ['Blue'],
      },
      expect.objectContaining({
        id: 'no-sender',
        subject: '',
        bodyPreview: '',
        from: { name: '', address: '' },
        toRecipients: [],
        senderImportance: 'normal',
        categories: [],
      }),
    ]);
  });

  it('listSentSince filters by time, follows nextLink and stops at the cap', async () => {
    const page = (n: number, next?: string) =>
      json({
        value: Array.from({ length: 2 }, (_, i) => ({
          conversationId: `c${n}-${i}`,
          sentDateTime: '2026-10-13T10:00:00Z',
        })),
        ...(next ? { '@odata.nextLink': next } : {}),
      });
    const next1 = `${GRAPH_BASE}/me/mailFolders/sentitems/messages?$skiptoken=1`;
    const next2 = `${GRAPH_BASE}/me/mailFolders/sentitems/messages?$skiptoken=2`;
    const g = fakeGraph((call) =>
      call.url === next1 ? page(2, next2) : call.url === next2 ? page(3) : page(1, next1),
    );

    const items = await g.mailbox.listSentSince('2026-10-13T09:00:00.000Z', 3);
    expect(items.map((i) => i.conversationId)).toEqual(['c1-0', 'c1-1', 'c2-0']);
    expect(g.calls.map((c) => c.url)).toEqual([
      `${GRAPH_BASE}/me/mailFolders/sentitems/messages?$select=conversationId%2CsentDateTime&$filter=sentDateTime%20ge%202026-10-13T09%3A00%3A00.000Z&$orderby=sentDateTime%20desc&$top=3`,
      next1,
    ]);
  });

  it('listSentSince refuses a malformed time and ignores a foreign nextLink', async () => {
    const g = fakeGraph(() =>
      json({ value: [], '@odata.nextLink': 'https://evil.example.com/v1.0/x' }),
    );
    await expect(g.mailbox.listSentSince("x' or 1 eq 1", 5)).rejects.toMatchObject({
      code: 'graph_error',
    });
    await expect(g.mailbox.listSentSince('2026-10-13T09:00:00Z', 5)).rejects.toMatchObject({
      code: 'graph_error',
    });
    expect(g.calls).toHaveLength(1);
  });

  it('treats a 400 ErrorInvalidIdMalformed as not found, without retrying', async () => {
    const g = fakeGraph(() => json({ error: { code: 'ErrorInvalidIdMalformed' } }, 400));
    expect(await g.mailbox.getCategories('bad')).toBeNull();
    expect(await g.mailbox.setCategories('bad', [], false)).toBe(false);
    expect(g.calls).toHaveLength(2);
    expect(g.sleeps).toEqual([]);
  });

  it('still throws graph_error for other 400s', async () => {
    const other = fakeGraph(() => json({ error: { code: 'ErrorInvalidRequest' } }, 400));
    await expect(other.mailbox.getCategories('x')).rejects.toMatchObject({ code: 'graph_error' });
    await expect(other.mailbox.setCategories('x', [], false)).rejects.toMatchObject({
      code: 'graph_error',
    });
    const text = fakeGraph(() => new Response('not json', { status: 400 }));
    await expect(text.mailbox.getCategories('x')).rejects.toMatchObject({ code: 'graph_error' });
  });

  it('getCategories encodes the ID and returns null on 404', async () => {
    const g = fakeGraph((call) =>
      call.url.includes('missing') ? json({ error: {} }, 404) : json({ categories: ['A'] }),
    );
    expect(await g.mailbox.getCategories('AAk/x+y=')).toEqual(['A']);
    expect(g.calls[0]?.url).toBe(`${GRAPH_BASE}/me/messages/AAk%2Fx%2By%3D?$select=categories`);
    expect(await g.mailbox.getCategories('missing')).toBeNull();
  });

  it('setCategories patches categories, adds the flag only when asked, false on 404', async () => {
    const g = fakeGraph((call) =>
      call.url.endsWith('missing') ? json({}, 404) : json({ id: 'x' }),
    );
    expect(await g.mailbox.setCategories('a/b', ['Red', 'Jev · P1 Critical'], true)).toBe(true);
    expect(await g.mailbox.setCategories('a/b', ['Red'], false)).toBe(true);
    expect(await g.mailbox.setCategories('missing', [], false)).toBe(false);

    expect(g.calls[0]).toMatchObject({
      method: 'PATCH',
      url: `${GRAPH_BASE}/me/messages/a%2Fb`,
      headers: expect.objectContaining({ 'content-type': 'application/json' }),
      body: { categories: ['Red', 'Jev · P1 Critical'], flag: { flagStatus: 'flagged' } },
    });
    expect(g.calls[1]?.body).toEqual({ categories: ['Red'] });
  });

  it('ensureMasterCategories is not implemented yet', async () => {
    const g = fakeGraph(() => json({}));
    await expect(g.mailbox.ensureMasterCategories([])).rejects.toMatchObject({
      code: 'not_configured',
    });
  });
});
