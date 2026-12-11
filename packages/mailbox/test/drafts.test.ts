import { describe, expect, it } from 'vitest';
import { MailboxError } from '../src/errors.ts';
import { createGraphMailbox } from '../src/graph.ts';
import { createGraphClient, GRAPH_BASE } from '../src/graphClient.ts';

function setup(respond: () => Response) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const client = createGraphClient({
    getToken: async () => 't',
    sleep: async () => {},
    fetch: async (input, init) => {
      calls.push({
        method: init?.method ?? 'GET',
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return respond();
    },
  });
  return { calls, mailbox: createGraphMailbox(client) };
}

describe('createReplyDraft', () => {
  it('posts only the comment to createReply and returns the draft', async () => {
    const { calls, mailbox } = setup(
      () =>
        new Response(
          JSON.stringify({ id: 'draft-1', webLink: 'https://outlook.office.com/mail/draft-1' }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        ),
    );
    const draft = await mailbox.createReplyDraft('msg/1', 'Thanks, approved.');
    expect(draft).toEqual({ id: 'draft-1', webLink: 'https://outlook.office.com/mail/draft-1' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url).toBe(`${GRAPH_BASE}/me/messages/msg%2F1/createReply`);
    expect(calls[0]?.body).toEqual({ comment: 'Thanks, approved.' });
  });

  it('returns null on 404', async () => {
    const { mailbox } = setup(() => new Response(null, { status: 404 }));
    expect(await mailbox.createReplyDraft('msg/1', 'x')).toBeNull();
  });

  it('throws graph_error on other failures', async () => {
    const { mailbox } = setup(() => new Response(null, { status: 403 }));
    await expect(mailbox.createReplyDraft('msg/1', 'x')).rejects.toBeInstanceOf(MailboxError);
  });
});
