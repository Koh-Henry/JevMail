import { describe, expect, it } from 'vitest';
import { createDemoMailbox, MailboxError } from '#mailbox';
import { connect, makeDeps, NOW } from './helpers.ts';

function setup(flagP1 = false) {
  const mailbox = createDemoMailbox(NOW);
  const deps = makeDeps({
    mailbox: async () => mailbox,
    settings: { vipSenders: [], flagP1, scanLimit: 10 },
  });
  return { mailbox, deps };
}

describe('apply_labels', () => {
  it('applies labels, keeps the user categories and replaces old Jev ones', async () => {
    const { mailbox, deps } = setup();
    await mailbox.setCategories('demo-msg-01', ['Personal', 'Jev · P4 Low'], false);
    const client = await connect(deps);
    const res = await client.callTool({
      name: 'apply_labels',
      arguments: {
        labels: [
          { messageId: 'demo-msg-01', priority: 'P1', replyState: 'none' },
          { messageId: 'demo-msg-02', priority: 'P3', replyState: 'none' },
        ],
      },
    });
    const out = res.structuredContent as { results: { status: string }[] };
    expect(out.results.map((r) => r.status)).toEqual(['applied', 'applied']);
    expect(await mailbox.getCategories('demo-msg-01')).toEqual(['Personal', 'Jev · P1 Critical']);
  });

  it('reports partial progress when an error aborts the batch', async () => {
    const { mailbox, deps } = setup();
    let calls = 0;
    const flaky = {
      ...mailbox,
      getCategories: mailbox.getCategories,
      setCategories: async (id: string, cats: string[], flag: boolean) => {
        if (++calls === 2) throw new MailboxError('graph_error', 'Microsoft Graph request failed');
        return mailbox.setCategories(id, cats, flag);
      },
    };
    const client = await connect({ ...deps, mailbox: async () => flaky });
    const res = await client.callTool({
      name: 'apply_labels',
      arguments: {
        labels: [
          { messageId: 'demo-msg-01', priority: 'P2', replyState: 'none' },
          { messageId: 'demo-msg-02', priority: 'P2', replyState: 'none' },
        ],
      },
    });
    expect(res.isError).toBe(true);
    const text = (res.content as { text: string }[]).map((c) => c.text).join(' ');
    expect(text).toContain('Microsoft Graph request failed. Try again in a moment.');
    expect(text).toContain('Labeled 1 of 2 messages before the error.');
  });

  it('reports not_found and counts it', async () => {
    const { deps } = setup();
    const client = await connect(deps);
    const res = await client.callTool({
      name: 'apply_labels',
      arguments: {
        labels: [
          { messageId: 'gone', priority: 'P2', replyState: 'none' },
          { messageId: 'demo-msg-02', priority: 'P2', replyState: 'none' },
        ],
      },
    });
    const out = res.structuredContent as { results: { status: string }[] };
    expect(out.results.map((r) => r.status)).toEqual(['not_found', 'applied']);
    const text = (res.content as { text: string }[]).map((c) => c.text).join('\n');
    expect(text).toContain('Labeled 1 of 2 messages.');
    expect(text).toContain('1 were not found; they may have been moved or deleted.');
  });

  it('flags only P1 when flagP1 is on', async () => {
    const { mailbox, deps } = setup(true);
    const client = await connect(deps);
    await client.callTool({
      name: 'apply_labels',
      arguments: {
        labels: [
          { messageId: 'demo-msg-01', priority: 'P1', replyState: 'none' },
          { messageId: 'demo-msg-02', priority: 'P2', replyState: 'none' },
        ],
      },
    });
    expect(mailbox.isFlagged('demo-msg-01')).toBe(true);
    expect(mailbox.isFlagged('demo-msg-02')).toBe(false);
  });
});

describe('create_reply_draft', () => {
  it('saves a draft with only messageId and comment', async () => {
    const { mailbox, deps } = setup();
    const client = await connect(deps);
    const res = await client.callTool({
      name: 'create_reply_draft',
      arguments: { messageId: 'demo-msg-01', body: 'Thanks, will do.' },
    });
    expect(res.isError).toBeFalsy();
    expect(mailbox.drafts()).toHaveLength(1);
    expect((res.structuredContent as { draftId: string }).draftId).toBeTruthy();
  });

  it('does not accept recipients', async () => {
    const { mailbox, deps } = setup();
    const client = await connect(deps);
    const res = await client.callTool({
      name: 'create_reply_draft',
      arguments: { messageId: 'demo-msg-01', body: 'Hi', to: ['x@evil.example'] },
    });
    expect(res.isError).toBe(true);
    expect(mailbox.drafts()).toHaveLength(0);
    const { tools } = await client.listTools();
    const schema = tools.find((t) => t.name === 'create_reply_draft')?.inputSchema as {
      additionalProperties?: unknown;
      properties: Record<string, unknown>;
    };
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(schema.properties).sort()).toEqual(['body', 'messageId']);
  });

  it('errors for a missing message', async () => {
    const { deps } = setup();
    const client = await connect(deps);
    const res = await client.callTool({
      name: 'create_reply_draft',
      arguments: { messageId: 'gone', body: 'Hi' },
    });
    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0]?.text).toBe(
      'Message not found. It may have been moved or deleted.',
    );
  });
});

describe('set_up_categories', () => {
  it('creates six, then finds six', async () => {
    const { deps } = setup();
    const client = await connect(deps);
    const first = await client.callTool({ name: 'set_up_categories', arguments: {} });
    expect((first.structuredContent as { created: string[] }).created).toHaveLength(6);
    const second = await client.callTool({ name: 'set_up_categories', arguments: {} });
    expect((second.structuredContent as { existing: string[] }).existing).toHaveLength(6);
  });
});

describe('tool list', () => {
  it('has exactly the seven tools with titles and annotations', async () => {
    const { deps } = setup();
    const client = await connect(deps);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'apply_labels',
      'create_reply_draft',
      'jevmail_status',
      'read_attachment',
      'read_message',
      'set_up_categories',
      'triage_inbox',
    ]);
    for (const t of tools) {
      expect(t.title).toBeTruthy();
      expect(typeof t.annotations?.readOnlyHint).toBe('boolean');
      expect(t.name).not.toContain('send');
    }
  });
});
