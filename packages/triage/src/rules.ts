// Deterministic rules-only ranking for users without a Jev key.

import { hasReplied } from './replyState.ts';
import { priorityForScore } from './scoring.ts';
import { isAutomatedSender, recipientRole, senderRelationship } from './signals.ts';
import type { MessageSummary, RulesDecision, SentItem, TriageContext } from './types.ts';

/** Bump with any change to RULE_POINTS. */
export const RULES_VERSION = 'v1';

export const RULE_POINTS = {
  base: 30,
  vip: 40,
  internal: 15,
  to: 10,
  notAddressed: -10,
  highImportance: 15,
  lowImportance: -15,
  automated: -30,
  replied: -15,
} as const;

export function decideByRules(
  message: MessageSummary,
  ctx: TriageContext,
  sentItems: readonly SentItem[] = [],
): RulesDecision {
  const relationship = senderRelationship(message, ctx);
  const role = recipientRole(message, ctx);
  const automated = isAutomatedSender(message.from.address);
  const replied = hasReplied(message, sentItems);

  let sum: number = RULE_POINTS.base;
  if (relationship === 'vip') sum += RULE_POINTS.vip;
  if (relationship === 'internal') sum += RULE_POINTS.internal;
  if (role === 'to') sum += RULE_POINTS.to;
  if (role === 'other') sum += RULE_POINTS.notAddressed;
  if (message.senderImportance === 'high') sum += RULE_POINTS.highImportance;
  if (message.senderImportance === 'low') sum += RULE_POINTS.lowImportance;
  if (automated) sum += RULE_POINTS.automated;
  if (replied) sum += RULE_POINTS.replied;

  const score = Math.min(100, Math.max(0, sum));
  return {
    messageId: message.id,
    receivedAt: message.receivedAt,
    priority: priorityForScore(score),
    score,
    senderRelationship: relationship,
    recipientRole: role,
    automated,
    replied,
  };
}
