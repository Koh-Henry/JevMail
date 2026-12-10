// Scan orchestration: mailbox -> minimized Jev state (#triage) -> Jev answers ->
// decisions (#triage), with bounded concurrency, per-message error isolation, and
// results sorted by score.

import type { ScanMessageError, ScanResponse, TriageResult } from '#contracts';
import {
  buildJevState,
  type Decision,
  decide,
  type MessageSummary,
  QUESTION_SET_VERSION,
  rankDecisions,
  type TriageContext,
} from '#triage';
import type { JevClient } from '../jev/client.ts';
import { mapPool } from '../lib/pool.ts';
import type { MailboxProvider } from '../mailbox/types.ts';

/** Upper bound on Sent Items read for reply detection. */
export const SENT_ITEMS_CAP = 250;
/** Reported when no message got a Jev answer. */
export const UNKNOWN_MODEL = 'unknown';

export interface ScanOptions {
  mailbox: MailboxProvider;
  jev: JevClient;
  limit: number;
  vipSenders: readonly string[];
  now: Date;
  /** Maximum Jev requests in flight. */
  concurrency: number;
}

function toResult(decision: Decision, message: MessageSummary): TriageResult {
  return {
    messageId: decision.messageId,
    subject: message.subject,
    senderName: message.from.name || message.from.address,
    senderAddress: message.from.address,
    receivedAt: message.receivedAt,
    preview: message.bodyPreview,
    categories: [...message.categories],
    priority: decision.priority,
    score: decision.score,
    replyState: decision.replyState,
    emailType: decision.emailType,
    senderRelationship: decision.senderRelationship,
    review: decision.review,
    confidence: decision.confidence,
    replyProbability: decision.replyProbability,
  };
}

function oldestReceivedAt(messages: readonly MessageSummary[]): string | null {
  let oldest: MessageSummary | null = null;
  for (const m of messages) {
    if (!oldest || Date.parse(m.receivedAt) < Date.parse(oldest.receivedAt)) oldest = m;
  }
  return oldest?.receivedAt ?? null;
}

export async function scan(options: ScanOptions): Promise<ScanResponse> {
  const { mailbox, jev, limit, vipSenders, now, concurrency } = options;
  const scannedAt = now.toISOString();

  // Two mailbox calls in parallel, never more.
  const [profile, messages] = await Promise.all([mailbox.getProfile(), mailbox.listInbox(limit)]);
  const since = oldestReceivedAt(messages);
  const sentItems = since ? await mailbox.listSentSince(since, SENT_ITEMS_CAP) : [];

  const ctx: TriageContext = { userAddress: profile.address, vipSenders, now: scannedAt };
  const settled = await mapPool(messages, concurrency, async (message) => {
    const { answers, model } = await jev.evaluate(buildJevState(message, ctx));
    return { decision: decide(message, answers, ctx, sentItems), model };
  });

  const decisions: Decision[] = [];
  const errors: ScanMessageError[] = [];
  let model: string | null = null;
  settled.forEach((outcome, index) => {
    const message = messages[index] as MessageSummary;
    if (outcome.ok) {
      decisions.push(outcome.value.decision);
      model ??= outcome.value.model;
    } else {
      errors.push({ messageId: message.id, code: 'jev_unavailable' });
    }
  });

  const byId = new Map(messages.map((m) => [m.id, m]));
  return {
    results: rankDecisions(decisions).map((d) =>
      toResult(d, byId.get(d.messageId) as MessageSummary),
    ),
    errors,
    checked: messages.length,
    model: model ?? UNKNOWN_MODEL,
    questionSetVersion: QUESTION_SET_VERSION,
    scannedAt,
  };
}
