import { describe, expect, it } from 'vitest';
import {
  ApplyLabelsInputSchema,
  CreateReplyDraftInputSchema,
  MAX_REPLY_LENGTH,
  RulesReasonSchema,
  TriagedMessageSchema,
  TriageInboxInputSchema,
} from '../src/index.ts';

const label = { messageId: 'm', priority: 'P2', replyState: 'needs_reply' };

describe('ApplyLabelsInputSchema', () => {
  it('accepts 25 labels and rejects 0 and 26', () => {
    expect(ApplyLabelsInputSchema.safeParse({ labels: Array(25).fill(label) }).success).toBe(true);
    expect(ApplyLabelsInputSchema.safeParse({ labels: [] }).success).toBe(false);
    expect(ApplyLabelsInputSchema.safeParse({ labels: Array(26).fill(label) }).success).toBe(false);
  });
});

describe('CreateReplyDraftInputSchema', () => {
  it('accepts a plain reply', () => {
    expect(CreateReplyDraftInputSchema.safeParse({ messageId: 'm', body: 'Hi' }).success).toBe(
      true,
    );
  });

  it('rejects recipient-like extra keys', () => {
    expect(
      CreateReplyDraftInputSchema.safeParse({ messageId: 'm', body: 'Hi', to: ['x@evil.example'] })
        .success,
    ).toBe(false);
    expect(
      CreateReplyDraftInputSchema.safeParse({ messageId: 'm', body: 'Hi', replyAll: true }).success,
    ).toBe(false);
  });

  it('rejects a blank body and an overlong body', () => {
    expect(CreateReplyDraftInputSchema.safeParse({ messageId: 'm', body: '   ' }).success).toBe(
      false,
    );
    expect(
      CreateReplyDraftInputSchema.safeParse({
        messageId: 'm',
        body: 'a'.repeat(MAX_REPLY_LENGTH + 1),
      }).success,
    ).toBe(false);
  });
});

describe('TriagedMessageSchema', () => {
  it('accepts a message without preview and with a null action', () => {
    const result = TriagedMessageSchema.safeParse({
      messageId: 'm',
      subject: 'Hello',
      senderName: 'Dana',
      senderAddress: 'dana@contoso.com',
      senderRelationship: 'external',
      receivedAt: '2026-10-13T09:30:00+10:00',
      priority: 'P2',
      replyState: 'needs_reply',
      alreadyReplied: false,
      action: null,
      jevUnsure: false,
      rankedBy: 'rules',
      labels: [],
    });
    expect(result.success).toBe(true);
  });

  it('accepts a null reply state for a rules-ranked message', () => {
    const result = TriagedMessageSchema.safeParse({
      messageId: 'm',
      subject: 'Hello',
      senderName: 'Dana',
      senderAddress: 'dana@contoso.com',
      senderRelationship: 'external',
      receivedAt: '2026-10-13T09:30:00+10:00',
      priority: 'P3',
      replyState: null,
      alreadyReplied: false,
      action: null,
      jevUnsure: false,
      rankedBy: 'rules',
      labels: [],
      preview: 'Hi there',
    });
    expect(result.success).toBe(true);
  });
});

describe('TriageInboxInputSchema', () => {
  it('rejects a limit above the maximum', () => {
    expect(TriageInboxInputSchema.safeParse({ limit: 26 }).success).toBe(false);
    expect(TriageInboxInputSchema.safeParse({}).success).toBe(true);
  });
});

describe('RulesReasonSchema', () => {
  it('accepts every reason, including jev_unavailable', () => {
    for (const r of ['no_key', 'key_rejected', 'jev_unavailable']) {
      expect(RulesReasonSchema.safeParse(r).success).toBe(true);
    }
    expect(RulesReasonSchema.safeParse('other').success).toBe(false);
  });
});
