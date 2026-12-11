// Inbox triage for the triage_inbox tool: read the inbox, then rank every message with
// Jev (a TypeSafe key is set) or with JevMail's deterministic rules. A message the rules
// ranked is always reported as rules-ranked, never as Jev.

import { mapPool } from '#common';
import type { RulesReason, TriagedMessage, TriageInboxOutput } from '#contracts';
import type { JevClient } from '#jev';
import type { MailboxProvider } from '#mailbox';
import {
  buildJevState,
  type Decision,
  decide,
  decideByRules,
  hasReplied,
  isManagedCategory,
  type MessageSummary,
  QUESTION_SET_VERSION,
  RULES_VERSION,
  rankDecisions,
  SCORING_VERSION,
  type SentItem,
  suggestedAction,
  type TriageContext,
} from '#triage';

/** Upper bound on Sent Items read for reply detection. */
export const SENT_ITEMS_CAP = 250;

export interface TriageInboxOptions {
  mailbox: MailboxProvider;
  jev: JevClient | null;
  limit: number;
  vipSenders: readonly string[];
  /**
   * Asked once the mailbox has answered: on first use the account is cached only after
   * the mailbox calls sign in.
   */
  personalAccount: () => Promise<boolean>;
  now: Date;
  /** Maximum Jev requests in flight. */
  concurrency: number;
}

/** TypeSafe answers 401 when it rejects the key. */
export function isKeyRejected(error: unknown): boolean {
  return (error as { status?: unknown } | null)?.status === 401;
}

type Ranked =
  | { kind: 'jev'; decision: Decision }
  | { kind: 'rules'; decision: ReturnType<typeof decideByRules> };

function oldestReceivedAt(messages: readonly MessageSummary[]): string | null {
  let oldest: MessageSummary | null = null;
  for (const m of messages) {
    if (!oldest || Date.parse(m.receivedAt) < Date.parse(oldest.receivedAt)) oldest = m;
  }
  return oldest?.receivedAt ?? null;
}

function toMessage(
  ranked: Ranked,
  message: MessageSummary,
  sentItems: readonly SentItem[],
): TriagedMessage {
  const common = {
    messageId: message.id,
    subject: message.subject,
    senderName: message.from.name || message.from.address,
    senderAddress: message.from.address,
    senderRelationship: ranked.decision.senderRelationship,
    receivedAt: message.receivedAt,
    priority: ranked.decision.priority,
    alreadyReplied: hasReplied(message, sentItems),
    labels: message.categories.filter(isManagedCategory),
  };
  if (ranked.kind === 'jev') {
    return {
      ...common,
      replyState: ranked.decision.replyState,
      action: suggestedAction(ranked.decision),
      jevUnsure: ranked.decision.review,
      rankedBy: 'jev',
    };
  }
  return {
    ...common,
    replyState: 'none',
    action: null,
    jevUnsure: false,
    rankedBy: 'rules',
    preview: message.bodyPreview,
  };
}

export async function triageInbox(
  options: TriageInboxOptions,
): Promise<{ output: TriageInboxOutput; keyRejected: boolean }> {
  const { mailbox, jev, limit, vipSenders, personalAccount, now, concurrency } = options;

  const [profile, messages] = await Promise.all([mailbox.getProfile(), mailbox.listInbox(limit)]);
  const since = oldestReceivedAt(messages);
  const sentItems = since ? await mailbox.listSentSince(since, SENT_ITEMS_CAP) : [];
  const ctx: TriageContext = {
    userAddress: profile.address,
    vipSenders,
    now: now.toISOString(),
    personalAccount: await personalAccount(),
  };

  const byRules = (): Ranked[] =>
    messages.map((m) => ({ kind: 'rules', decision: decideByRules(m, ctx, sentItems) }));

  let ranked: Ranked[];
  let model: string | null = null;
  let rulesReason: RulesReason | null = null;
  let keyRejected = false;

  if (!jev) {
    ranked = byRules();
    rulesReason = 'no_key';
  } else {
    const settled = await mapPool(messages, concurrency, async (message) => {
      const { answers, model } = await jev.evaluate(buildJevState(message, ctx));
      return { decision: decide(message, answers, ctx, sentItems), model };
    });
    if (settled.some((s) => !s.ok && isKeyRejected(s.error))) {
      keyRejected = true;
      rulesReason = 'key_rejected';
      ranked = byRules();
    } else if (messages.length > 0 && settled.every((s) => !s.ok)) {
      rulesReason = 'jev_unavailable';
      ranked = byRules();
    } else {
      ranked = settled.map((s, i): Ranked => {
        if (s.ok) {
          model ??= s.value.model;
          return { kind: 'jev', decision: s.value.decision };
        }
        return {
          kind: 'rules',
          decision: decideByRules(messages[i] as MessageSummary, ctx, sentItems),
        };
      });
    }
  }

  const byId = new Map(messages.map((m) => [m.id, m]));
  const kindById = new Map(ranked.map((r) => [r.decision.messageId, r]));
  const ordered = rankDecisions(ranked.map((r) => r.decision));
  const out = ordered.map((d) =>
    toMessage(
      kindById.get(d.messageId) as Ranked,
      byId.get(d.messageId) as MessageSummary,
      sentItems,
    ),
  );

  const allRules = rulesReason !== null;
  return {
    keyRejected,
    output: {
      rankedBy: allRules ? 'rules' : 'jev',
      rulesReason,
      model: allRules ? null : model,
      questionSetVersion: QUESTION_SET_VERSION,
      scoringVersion: SCORING_VERSION,
      rulesVersion: RULES_VERSION,
      checked: messages.length,
      messages: out,
    },
  };
}
