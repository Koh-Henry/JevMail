import { describe, expect, it } from 'vitest';
import { hasReplied, NEEDS_REPLY_THRESHOLD, replyStateFor } from '../src/index.ts';
import { message } from './fixtures.ts';

const msg = message();

describe('hasReplied', () => {
  it('counts a reply in the same conversation after receipt', () => {
    expect(
      hasReplied(msg, [{ conversationId: msg.conversationId, sentAt: '2026-10-13T09:30:00Z' }]),
    ).toBe(true);
  });

  it('ignores replies sent before or at receipt', () => {
    expect(
      hasReplied(msg, [
        { conversationId: msg.conversationId, sentAt: '2026-10-13T08:59:00Z' },
        { conversationId: msg.conversationId, sentAt: msg.receivedAt },
      ]),
    ).toBe(false);
  });

  it('ignores replies in another conversation', () => {
    expect(hasReplied(msg, [{ conversationId: 'other', sentAt: '2026-10-13T10:00:00Z' }])).toBe(
      false,
    );
  });

  it('ignores invalid timestamps', () => {
    expect(hasReplied(msg, [{ conversationId: msg.conversationId, sentAt: 'garbage' }])).toBe(
      false,
    );
    expect(
      hasReplied(message({ receivedAt: 'garbage' }), [
        { conversationId: msg.conversationId, sentAt: '2026-10-13T10:00:00Z' },
      ]),
    ).toBe(false);
  });
});

describe('replyStateFor', () => {
  it('uses the 0.7 threshold', () => {
    expect(NEEDS_REPLY_THRESHOLD).toBe(0.7);
    expect(replyStateFor(0.7, false)).toBe('needs_reply');
    expect(replyStateFor(0.7, true)).toBe('waiting_on_others');
    expect(replyStateFor(0.69, false)).toBe('none');
    expect(replyStateFor(0.69, true)).toBe('none');
    expect(replyStateFor(Number.NaN, false)).toBe('none');
  });
});
