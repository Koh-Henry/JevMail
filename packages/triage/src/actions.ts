// Suggested next action for a message, from Jev-derived fields.

import { REVIEW_REQUESTED_THRESHOLD } from './questions.ts';
import type { Decision, SuggestedAction } from './types.ts';

export function suggestedAction(
  d: Pick<Decision, 'reviewProbability' | 'replyState' | 'emailType'>,
): SuggestedAction {
  if (d.reviewProbability >= REVIEW_REQUESTED_THRESHOLD && d.replyState !== 'waiting_on_others') {
    return 'review';
  }
  if (d.replyState === 'needs_reply') return 'reply';
  if (d.emailType === 'task') return 'task';
  if (d.emailType === 'notification' || d.emailType === 'marketing') return 'none';
  return 'read';
}
