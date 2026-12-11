import { describe, expect, it } from 'vitest';
import { MailboxError } from '../src/errors.ts';
import { createGraphMailbox } from '../src/graph.ts';
import { createGraphClient, GRAPH_BASE } from '../src/graphClient.ts';

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function fakeGraph(responder: (call: Call) => Response) {
  const calls: Call[] = [];
  const client = createGraphClient({
    getToken: async () => 'graph-token',
    sleep: async () => {},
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
  return { calls, mailbox: createGraphMailbox(client) };
}

const addr = (name: string, address: string) => ({ emailAddress: { name, address } });

const rawMessage = (overrides: Record<string, unknown> = {}) => ({
  id: 'msg/1',
  subject: 'Budget',
  from: addr('Ana', 'ana@contoso.com'),
  toRecipients: [addr('Me', 'me@contoso.com')],
  ccRecipients: [addr('Bo', 'bo@contoso.com')],
  receivedDateTime: '2026-10-13T09:00:00Z',
  body: { contentType: 'text', content: 'Full body with quoted history' },
  uniqueBody: { contentType: 'text', content: 'Only the new part' },
  hasAttachments: false,
  ...overrides,
});

describe('getMessage', () => {
  it('prefers uniqueBody, maps people, and asks for text bodies', async () => {
    const { calls, mailbox } = fakeGraph(() => json(rawMessage()));
    const message = await mailbox.getMessage('msg/1');
    expect(message).toEqual({
      id: 'msg/1',
      subject: 'Budget',
      from: { name: 'Ana', address: 'ana@contoso.com' },
      to: [{ name: 'Me', address: 'me@contoso.com' }],
      cc: [{ name: 'Bo', address: 'bo@contoso.com' }],
      receivedAt: '2026-10-13T09:00:00Z',
      body: 'Only the new part',
      attachments: [],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain(`${GRAPH_BASE}/me/messages/msg%2F1?`);
    expect(calls[0]?.headers.prefer).toContain('IdType="ImmutableId"');
    expect(calls[0]?.headers.prefer).toContain('outlook.body-content-type="text"');
  });

  it('falls back to body when uniqueBody is empty', async () => {
    const { mailbox } = fakeGraph(() =>
      json(rawMessage({ uniqueBody: { contentType: 'text', content: '  ' } })),
    );
    expect((await mailbox.getMessage('msg/1'))?.body).toBe('Full body with quoted history');
  });

  it('lists attachment kinds across pages', async () => {
    const { calls, mailbox } = fakeGraph((call) => {
      if (call.url.includes('$skip=2')) {
        return json({
          value: [
            {
              '@odata.type': '#microsoft.graph.referenceAttachment',
              id: 'a3',
              name: 'link',
              contentType: 'text/html',
              size: 5,
              isInline: true,
            },
          ],
        });
      }
      if (call.url.includes('/attachments?')) {
        return json({
          value: [
            {
              '@odata.type': '#microsoft.graph.fileAttachment',
              id: 'a1',
              name: 'f.txt',
              contentType: 'text/plain',
              size: 10,
              isInline: false,
            },
            {
              '@odata.type': '#microsoft.graph.itemAttachment',
              id: 'a2',
              name: 'm',
              contentType: 'message/rfc822',
              size: 20,
              isInline: false,
            },
          ],
          '@odata.nextLink': `${GRAPH_BASE}/me/messages/msg%2F1/attachments?$skip=2`,
        });
      }
      return json(rawMessage({ hasAttachments: true }));
    });
    const message = await mailbox.getMessage('msg/1');
    expect(message?.attachments.map((a) => [a.id, a.kind, a.isInline])).toEqual([
      ['a1', 'file', false],
      ['a2', 'item', false],
      ['a3', 'reference', true],
    ]);
    expect(calls[1]?.url).toContain(`${GRAPH_BASE}/me/messages/msg%2F1/attachments?`);
  });

  it('returns null when the attachment list 404s', async () => {
    const { mailbox } = fakeGraph((call) =>
      call.url.includes('/attachments?')
        ? new Response(null, { status: 404 })
        : json(rawMessage({ hasAttachments: true })),
    );
    expect(await mailbox.getMessage('msg/1')).toBeNull();
  });

  it('returns null when a later attachment page 404s', async () => {
    const { mailbox } = fakeGraph((call) => {
      if (call.url.includes('$skip=2')) return new Response(null, { status: 404 });
      if (call.url.includes('/attachments?')) {
        return json({
          value: [],
          '@odata.nextLink': `${GRAPH_BASE}/me/messages/msg%2F1/attachments?$skip=2`,
        });
      }
      return json(rawMessage({ hasAttachments: true }));
    });
    expect(await mailbox.getMessage('msg/1')).toBeNull();
  });

  it('throws graph_error when attachment paging hits the page cap', async () => {
    const { calls, mailbox } = fakeGraph((call) =>
      call.url.includes('/attachments?')
        ? json({
            value: [],
            '@odata.nextLink': `${GRAPH_BASE}/me/messages/msg%2F1/attachments?$skip=${calls.length}`,
          })
        : json(rawMessage({ hasAttachments: true })),
    );
    const error = await mailbox.getMessage('msg/1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailboxError);
    expect((error as MailboxError).code).toBe('graph_error');
    expect(calls).toHaveLength(6);
  });

  it('returns null on 404', async () => {
    const { mailbox } = fakeGraph(() => new Response(null, { status: 404 }));
    expect(await mailbox.getMessage('msg/1')).toBeNull();
  });
});

describe('getAttachment', () => {
  const meta = (type: string, size: number) =>
    json({ '@odata.type': type, id: 'a1', name: 'f.txt', contentType: 'text/plain', size });

  it('returns too_large without fetching the content', async () => {
    const { calls, mailbox } = fakeGraph(() => meta('#microsoft.graph.fileAttachment', 6_000_000));
    expect(await mailbox.getAttachment('msg/1', 'a1', 5_242_880)).toEqual({
      status: 'too_large',
      name: 'f.txt',
      contentType: 'text/plain',
      size: 6_000_000,
    });
    expect(calls).toHaveLength(1);
  });

  it('returns unsupported for item attachments', async () => {
    const { calls, mailbox } = fakeGraph(() => meta('#microsoft.graph.itemAttachment', 10));
    expect((await mailbox.getAttachment('msg/1', 'a1', 100))?.status).toBe('unsupported');
    expect(calls).toHaveLength(1);
  });

  it('returns the base64 content for file attachments', async () => {
    const { calls, mailbox } = fakeGraph((call) =>
      call.url.includes('$select')
        ? meta('#microsoft.graph.fileAttachment', 5)
        : json({ id: 'a1', contentBytes: 'aGVsbG8=' }),
    );
    expect(await mailbox.getAttachment('msg/1', 'a1', 100)).toEqual({
      status: 'ok',
      name: 'f.txt',
      contentType: 'text/plain',
      size: 5,
      contentBase64: 'aGVsbG8=',
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url).toBe(`${GRAPH_BASE}/me/messages/msg%2F1/attachments/a1`);
  });

  it('returns null on 404', async () => {
    const { mailbox } = fakeGraph(() => new Response(null, { status: 404 }));
    expect(await mailbox.getAttachment('msg/1', 'a1', 100)).toBeNull();
  });
});
