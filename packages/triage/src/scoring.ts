// Composite score with explicit, versioned weights; P1-P4 bands; and confidence gating
// that marks uncertain decisions "review suggested".

import { JEV_QUESTIONS } from './questions.ts';
import { hasReplied, replyStateFor } from './replyState.ts';
import { senderRelationship } from './signals.ts';
import {
  type Decision,
  EMAIL_TYPES,
  type EmailType,
  type JevAnswers,
  type MessageSummary,
  type Priority,
  type ScoreComponents,
  type SenderRelationship,
  type SentItem,
  type TriageContext,
} from './types.ts';

/** Bump with any change to WEIGHTS, SENDER_SIGNAL, BANDS or the review gates. */
export const SCORING_VERSION = 'v1';

export const WEIGHTS = { urgency: 0.46, importance: 0.42, needsReply: 0.12, sender: 0 } as const;

export const SENDER_SIGNAL: Readonly<Record<SenderRelationship, number>> = {
  vip: 1,
  internal: 0.5,
  external: 0,
};

/** Minimum score for each band, checked in order; anything lower is P4. */
export const BANDS: readonly { priority: Priority; min: number }[] = [
  { priority: 'P1', min: 85 },
  { priority: 'P2', min: 65 },
  { priority: 'P3', min: 35 },
];

export const REVIEW_MIN_CONFIDENCE = 0.5;
/** needs_reply answers strictly inside this range are uncertain. */
export const REVIEW_REPLY_RANGE = { above: 0.4, below: 0.7 } as const;

/** Clamps to 0–1, treating NaN and non-numbers as 0. */
export function clamp01(value: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Normalizes a Jev score answer (0 … levels − 1) to 0–1. */
export function normalizeScore(score: number, levels: number): number {
  return clamp01(score / (levels - 1));
}

export function priorityForScore(score: number): Priority {
  for (const band of BANDS) if (score >= band.min) return band.priority;
  return 'P4';
}

export function compositeScore(components: ScoreComponents): number {
  const sum =
    WEIGHTS.urgency * components.urgency +
    WEIGHTS.importance * components.importance +
    WEIGHTS.needsReply * components.needsReply +
    WEIGHTS.sender * components.sender;
  return Math.round(100 * sum);
}

export function needsReview(confidence: number, replyProbability: number): boolean {
  return (
    confidence < REVIEW_MIN_CONFIDENCE ||
    (replyProbability > REVIEW_REPLY_RANGE.above && replyProbability < REVIEW_REPLY_RANGE.below)
  );
}

const REQUIRED_ANSWERS = [
  'urgency',
  'importance',
  'needs_reply',
  'review_requested',
  'email_type',
] as const;

function assertComplete(answers: JevAnswers | undefined): asserts answers is JevAnswers {
  const missing = REQUIRED_ANSWERS.filter((key) => answers?.[key] == null);
  if (missing.length > 0) throw new Error(`Jev answers missing: ${missing.join(', ')}`);
}

function toEmailType(choice: string): EmailType {
  return EMAIL_TYPES.find((type) => type === choice) ?? 'other';
}

export function decide(
  message: MessageSummary,
  answers: JevAnswers,
  ctx: TriageContext,
  sentItems: readonly SentItem[] = [],
): Decision {
  assertComplete(answers);
  const relationship = senderRelationship(message, ctx);
  const replyProbability = clamp01(answers.needs_reply.noul);
  const replyState = replyStateFor(replyProbability, hasReplied(message, sentItems));
  const components: ScoreComponents = {
    urgency: normalizeScore(answers.urgency.score, JEV_QUESTIONS.urgency.criteria.length),
    importance: normalizeScore(answers.importance.score, JEV_QUESTIONS.importance.criteria.length),
    // As in the MVP, only an unanswered reply request adds to the score.
    needsReply: replyState === 'needs_reply' ? 1 : 0,
    sender: SENDER_SIGNAL[relationship],
  };
  const score = compositeScore(components);
  const confidence = Math.min(
    clamp01(answers.urgency.confidence),
    clamp01(answers.importance.confidence),
  );
  return {
    messageId: message.id,
    receivedAt: message.receivedAt,
    priority: priorityForScore(score),
    score,
    replyState,
    emailType: toEmailType(answers.email_type.choice),
    senderRelationship: relationship,
    review: needsReview(confidence, replyProbability),
    confidence,
    replyProbability,
    reviewProbability: clamp01(answers.review_requested.noul),
    components,
  };
}

type Rankable = Pick<Decision, 'messageId' | 'receivedAt' | 'score'>;

function receivedTime(decision: Rankable): number {
  const time = Date.parse(decision.receivedAt);
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

/** Score descending, then newest first, then by message ID so the order is stable. */
export function rankDecisions<T extends Rankable>(decisions: readonly T[]): T[] {
  return [...decisions].sort((a, b) => {
    const byScore = b.score - a.score;
    if (byScore !== 0) return byScore;
    const ta = receivedTime(a);
    const tb = receivedTime(b);
    if (ta !== tb) return tb > ta ? 1 : -1;
    return a.messageId < b.messageId ? -1 : a.messageId > b.messageId ? 1 : 0;
  });
}
