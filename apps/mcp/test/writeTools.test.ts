import { describe, expect, it } from 'vitest';
import { createDemoMailbox } from '#mailbox';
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
  it('applies labels and keeps the user categories', async () => {
    const { mailbox, deps } = setup();
    const client = await connect(deps);
    const before = await mailbox.getCategories('demo-msg-01');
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
    const after = (await mailbox.getCategories('demo-msg-01')) ?? [];
    expect(after).toContain('Jev · P1 Critical');
    for (const c of (before ?? []).filter((c) => !c.startsWith('Jev · '))) {
      expect(after).toContain(c);
    }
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
    await client
      .callTool({
        name: 'create_reply_draft',
        arguments: { messageId: 'demo-msg-01', body: 'Hi', to: ['x@evil.example'] },
      })
      .catch(() => undefined);
    for (const d of mailbox.drafts()) {
      expect(Object.keys(d).sort()).toEqual(['comment', 'messageId']);
    }
  });

  it('errors for a missing message', async () => {
    const { deps } = setup();
    const client = await connect(deps);
    const res = await client.callTool({
      name: 'create_reply_draft',
      arguments: { messageId: 'gone', body: 'Hi' },
    });
    expect(res.isError).toBe(true);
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
