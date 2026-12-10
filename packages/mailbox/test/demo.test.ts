import { describe, expect, it } from 'vitest';
import { createDemoMailbox } from '../src/demo.ts';
import { createFixtures } from '../src/fixtures.ts';

const NOW = new Date('2026-10-13T12:00:00Z');

describe('demo mailbox full messages', () => {
  it('returns a body that starts with the fixture preview', async () => {
    const mailbox = createDemoMailbox(NOW);
    const preview = createFixtures(NOW).messages.find((m) => m.id === 'demo-msg-01')?.bodyPreview;
    const message = await mailbox.getMessage('demo-msg-01');
    expect(preview).toBeTruthy();
    expect(message?.body.startsWith(preview ?? '')).toBe(true);
    expect(message?.from.address).toBe('priya.raman@example.org');
  });

  it('has a text attachment that can be read', async () => {
    const mailbox = createDemoMailbox(NOW);
    const inbox = await mailbox.listInbox(50);
    let found = false;
    for (const summary of inbox) {
      const message = await mailbox.getMessage(summary.id);
      const attachment = message?.attachments.find((a) => a.name === 'budget-revision.txt');
      if (!message || !attachment) continue;
      found = true;
      expect(attachment.contentType).toBe('text/plain');
      const result = await mailbox.getAttachment(message.id, attachment.id, 1_000_000);
      expect(result?.status).toBe('ok');
      if (result?.status === 'ok') {
        expect(Buffer.from(result.contentBase64, 'base64').toString('utf8').length).toBeGreaterThan(
          0,
        );
      }
      expect(await mailbox.getAttachment(message.id, attachment.id, 1)).toMatchObject({
        status: 'too_large',
      });
    }
    expect(found).toBe(true);
  });

  it('records reply drafts per instance', async () => {
    const mailbox = createDemoMailbox(NOW);
    expect(await mailbox.createReplyDraft('demo-msg-01', 'Approved.')).toMatchObject({
      id: expect.any(String),
    });
    expect(mailbox.drafts()).toEqual([{ messageId: 'demo-msg-01', comment: 'Approved.' }]);
    expect(createDemoMailbox(NOW).drafts()).toEqual([]);
  });

  it('returns null for unknown ids', async () => {
    const mailbox = createDemoMailbox(NOW);
    expect(await mailbox.getMessage('nope')).toBeNull();
    expect(await mailbox.getAttachment('nope', 'a', 10)).toBeNull();
    expect(await mailbox.getAttachment('demo-msg-01', 'nope', 10)).toBeNull();
    expect(await mailbox.createReplyDraft('nope', 'x')).toBeNull();
    expect(mailbox.drafts()).toEqual([]);
  });
});
