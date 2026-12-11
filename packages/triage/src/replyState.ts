// Needs-reply vs. waiting-on-others, from the needs_reply probability and Sent Items in
// the same conversation.

import type { MessageSummary, ReplyState, SentItem } from './types.ts';

export const NEEDS_REPLY_THRESHOLD = 0.7;

/** True when the user sent something in the same conversation after the message arrived. */
export function hasReplied(
  message: Pick<MessageSummary, 'conversationId' | 'receivedAt'>,
  sentItems: readonly SentItem[],
): boolean {
  const received = Date.parse(message.receivedAt);
  if (!message.conversationId || Number.isNaN(received)) return false;
  return sentItems.some(
    (item) => item.conversationId === message.conversationId && Date.parse(item.sentAt) > received,
  );
}

export function replyStateFor(replyProbability: number, replied: boolean): ReplyState {
  if (!(replyProbability >= NEEDS_REPLY_THRESHOLD)) return 'none';
  return replied ? 'waiting_on_others' : 'needs_reply';
}
