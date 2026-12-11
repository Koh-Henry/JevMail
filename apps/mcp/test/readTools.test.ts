import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it } from 'vitest';
import type { AttachmentResult, FullMessage, MailboxProvider } from '#mailbox';
import { UNTRUSTED_NOTICE } from '../src/untrusted.ts';
import { connect, makeDeps } from './helpers.ts';

type Item = {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
  resource?: { uri: string; mimeType: string; blob: string };
};

async function call(
  deps: ReturnType<typeof makeDeps>,
  name: string,
  args: Record<string, unknown>,
) {
  const client = await connect(deps);
  const result = (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { result, items: result.content as Item[] };
}

async function fakeDeps(att: AttachmentResult | null, body?: string) {
  const base = await makeDeps().mailbox();
  const fake: MailboxProvider = {
    ...base,
    getAttachment: async () => att,
    getMessage: async (id) => {
      const m = await base.getMessage(id);
      return m && body !== undefined ? ({ ...m, body } satisfies FullMessage) : m;
    },
  };
  return makeDeps({ mailbox: async () => fake });
}

const ok = (name: string, contentType: string, text = 'hello'): AttachmentResult => ({
  status: 'ok',
  name,
  contentType,
  size: 5,
  contentBase64: Buffer.from(text).toString('base64'),
});

describe('read_message', () => {
  it('returns the wrapped full message', async () => {
    const deps = makeDeps();
    const expected = await (await deps.mailbox()).getMessage('demo-msg-01');
    const { result, items } = await call(deps, 'read_message', { messageId: 'demo-msg-01' });
    const sc = result.structuredContent as { untrustedBody: string; truncated: boolean };
    expect(sc.untrustedBody).toBe(expected?.body);
    expect(sc.truncated).toBe(false);
    expect(items[0]?.text).toMatch(/^Full message follows \(\d+ attachments\)\.$/);
    expect(items[1]?.text).toBe(UNTRUSTED_NOTICE);
    expect(items[2]?.text).toContain('<untrusted-email-content kind="message">');
  });

  it('maps attachments to attachmentId', async () => {
    const { result } = await call(makeDeps(), 'read_message', { messageId: 'demo-msg-07' });
    const sc = result.structuredContent as { attachments: Record<string, unknown>[] };
    expect(sc.attachments[0]).toEqual({
      attachmentId: 'demo-att-07-1',
      name: 'budget-revision.txt',
      contentType: 'text/plain',
      size: expect.any(Number),
      kind: 'file',
    });
  });

  it('reports not found', async () => {
    const { result, items } = await call(makeDeps(), 'read_message', { messageId: 'gone' });
    expect(result.isError).toBe(true);
    expect(items[0]?.text).toBe('Message not found. It may have been moved or deleted.');
  });

  it('truncates a long body', async () => {
    const deps = await fakeDeps(null, 'a'.repeat(20_001));
    const { result } = await call(deps, 'read_message', { messageId: 'demo-msg-01' });
    const sc = result.structuredContent as { untrustedBody: string; truncated: boolean };
    expect(sc.truncated).toBe(true);
    expect(sc.untrustedBody).toHaveLength(20_000);
  });

  it('does not flag a body of exactly 20000', async () => {
    const deps = await fakeDeps(null, 'a'.repeat(20_000));
    const { result } = await call(deps, 'read_message', { messageId: 'demo-msg-01' });
    expect((result.structuredContent as { truncated: boolean }).truncated).toBe(false);
  });
});

describe('read_attachment', () => {
  const args = { messageId: 'demo-msg-07', attachmentId: 'demo-att-07-1' };

  it('reads a demo text attachment wrapped', async () => {
    const { result, items } = await call(makeDeps(), 'read_attachment', args);
    expect(result.isError).toBeFalsy();
    expect(items[0]?.text).toBe(UNTRUSTED_NOTICE);
    expect(items[1]?.text).toContain('<untrusted-email-content kind="attachment">');
  });

  it('matches text types case-insensitively, ignoring parameters', async () => {
    const deps = await fakeDeps(ok('a.bin', 'Text/Plain; charset=utf-8', 'caf\u00e9'));
    const { items } = await call(deps, 'read_attachment', args);
    expect(items[1]?.text).toContain('caf\u00e9');
  });

  it('matches text by file suffix', async () => {
    const deps = await fakeDeps(ok('NOTES.MD', 'application/octet-stream', 'hi there'));
    const { items } = await call(deps, 'read_attachment', args);
    expect(items[1]?.text).toContain('hi there');
  });

  it('truncates long attachment text', async () => {
    const deps = await fakeDeps(ok('a.txt', 'text/plain', 'b'.repeat(30_000)));
    const { items } = await call(deps, 'read_attachment', args);
    expect(items[1]?.text).toContain('b'.repeat(20_000));
    expect(items[1]?.text).not.toContain('b'.repeat(20_001));
  });

  it('returns a PDF resource', async () => {
    const att = ok('x.pdf', 'Application/PDF');
    const deps = await fakeDeps(att);
    const { items } = await call(deps, 'read_attachment', { ...args, attachmentId: 'a b/1' });
    expect(items[0]?.text).toBe(UNTRUSTED_NOTICE);
    expect(items[1]?.type).toBe('resource');
    expect(items[1]?.resource?.uri).toBe('jevmail://attachment/a%20b%2F1');
    expect(items[1]?.resource?.mimeType).toBe('application/pdf');
    expect(items[1]?.resource?.blob).toBe((att as { contentBase64: string }).contentBase64);
  });

  it('returns an image', async () => {
    const att = ok('x.png', 'image/png');
    const deps = await fakeDeps(att);
    const { items } = await call(deps, 'read_attachment', args);
    expect(items[1]).toMatchObject({ type: 'image', mimeType: 'image/png' });
    expect(items[1]?.data).toBe((att as { contentBase64: string }).contentBase64);
  });

  it('declines other types and filters the content type', async () => {
    const deps = await fakeDeps(ok('x.zip', 'application/zip"><b>evil</b>'));
    const { items } = await call(deps, 'read_attachment', args);
    expect(items[1]?.text).toBe(
      "JevMail can't read this type of attachment yet (application/zipbevil/b). Open it in Outlook.",
    );
  });

  it('reports too_large', async () => {
    const deps = await fakeDeps({ status: 'too_large', name: 'x', contentType: 'a/b', size: 9 });
    const { items } = await call(deps, 'read_attachment', args);
    expect(items[0]?.text).toBe(UNTRUSTED_NOTICE);
    expect(items[1]?.text).toBe(
      "This attachment is larger than 5 MB, so JevMail didn't read it. Open it in Outlook.",
    );
  });

  it('reports unsupported', async () => {
    const deps = await fakeDeps({ status: 'unsupported', name: 'x', contentType: 'a/b', size: 9 });
    const { items } = await call(deps, 'read_attachment', args);
    expect(items[0]?.text).toBe(UNTRUSTED_NOTICE);
    expect(items[1]?.text).toBe(
      "This attachment is an Outlook item or a cloud link, which JevMail can't read yet. Open it in Outlook.",
    );
  });

  it('reports not found', async () => {
    const { result, items } = await call(makeDeps(), 'read_attachment', {
      messageId: 'gone',
      attachmentId: 'x',
    });
    expect(result.isError).toBe(true);
    expect(items[0]?.text).toBe('Attachment not found.');
  });
});
