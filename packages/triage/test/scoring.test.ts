import { describe, expect, it } from 'vitest';
import {
  type Decision,
  decide,
  JEV_QUESTIONS,
  type JevAnswers,
  needsReview,
  priorityForScore,
  QUESTION_SET_VERSION,
  type RulesDecision,
  rankDecisions,
  WEIGHTS,
} from '../src/index.ts';
import { answers, ctx, message } from './fixtures.ts';

describe('decide', () => {
  it('matches the MVP: urgent, important reply request is P1', () => {
    const decision = decide(
      message(),
      answers({
        urgency: { score: 3, confidence: 0.9 },
        importance: { score: 3, confidence: 0.9 },
        needs_reply: { noul: 0.95 },
        email_type: { choice: 'request', confidence: 0.9 },
      }),
      ctx,
    );
    expect(decision).toEqual({
      messageId: 'AAMkAGI2-message-id-001',
      receivedAt: '2026-10-13T09:00:00.000Z',
      priority: 'P1',
      score: 100,
      replyState: 'needs_reply',
      emailType: 'request',
      senderRelationship: 'external',
      review: false,
      confidence: 0.9,
      replyProbability: 0.95,
      reviewProbability: 0.05,
      components: { urgency: 1, importance: 1, needsReply: 1, sender: 0 },
    });
  });

  it('matches the MVP: newsletter is P4', () => {
    const decision = decide(
      message({ subject: 'Weekly digest', from: { name: 'News', address: 'news@shop.com' } }),
      answers({
        urgency: { score: 0, confidence: 0.9 },
        importance: { score: 0.1, confidence: 0.9 },
        needs_reply: { noul: 0.02 },
        email_type: { choice: 'marketing', confidence: 0.95 },
      }),
      ctx,
    );
    expect(decision.priority).toBe('P4');
    expect(decision.score).toBe(1);
    expect(decision.replyState).toBe('none');
    expect(decision.emailType).toBe('marketing');
  });

  it('does not add the reply weight once the user has replied', () => {
    const a = answers({ needs_reply: { noul: 0.9 } });
    const msg = message();
    const open = decide(msg, a, ctx);
    const replied = decide(msg, a, ctx, [
      { conversationId: msg.conversationId, sentAt: '2026-10-13T10:00:00Z' },
    ]);
    expect(open.replyState).toBe('needs_reply');
    expect(replied.replyState).toBe('waiting_on_others');
    expect(open.score - replied.score).toBe(12);
  });

  it('clamps out-of-range and NaN Jev answers', () => {
    const decision = decide(
      message(),
      answers({
        urgency: { score: 7, confidence: 3 },
        importance: { score: -2, confidence: 0.9 },
        needs_reply: { noul: Number.NaN },
      }),
      ctx,
    );
    expect(decision.components).toEqual({ urgency: 1, importance: 0, needsReply: 0, sender: 0 });
    expect(decision.score).toBe(46);
    expect(decision.confidence).toBe(0.9);
    expect(decision.replyProbability).toBe(0);

    const nan = decide(message(), answers({ urgency: { score: Number.NaN, confidence: 1 } }), ctx);
    expect(nan.components.urgency).toBe(0);
  });

  it('reports the sender signal without weighting it yet', () => {
    expect(WEIGHTS.sender).toBe(0);
    const vip = decide(
      message({ from: { name: 'CEO', address: 'ceo@fabrikam.com' } }),
      answers(),
      ctx,
    );
    const internal = decide(
      message({ from: { name: 'Pat', address: 'pat@contoso.com' } }),
      answers(),
      ctx,
    );
    const external = decide(message(), answers(), ctx);
    expect([vip, internal, external].map((d) => d.components.sender)).toEqual([1, 0.5, 0]);
    expect(vip.senderRelationship).toBe('vip');
    expect(vip.score).toBe(external.score);
  });

  it('maps an unknown email_type choice to other', () => {
    const decision = decide(
      message(),
      answers({ email_type: { choice: 'spam', confidence: 0.9 } }),
      ctx,
    );
    expect(decision.emailType).toBe('other');
  });

  it('is question set v2 with a review_requested noul question', () => {
    expect(QUESTION_SET_VERSION).toBe('v2');
    expect(JEV_QUESTIONS.review_requested.type).toBe('noul');
  });

  it('clamps the review_requested answer into reviewProbability', () => {
    const high = decide(message(), answers({ review_requested: { noul: 1.4 } }), ctx);
    expect(high.reviewProbability).toBe(1);
    const low = decide(message(), answers({ review_requested: { noul: 0.3 } }), ctx);
    expect(low.reviewProbability).toBe(0.3);
  });

  it('throws when review_requested is missing', () => {
    const { review_requested: _, ...incomplete } = answers();
    expect(() => decide(message(), incomplete as JevAnswers, ctx)).toThrow(
      'Jev answers missing: review_requested',
    );
  });

  it('throws on missing answers', () => {
    const { email_type: _, ...incomplete } = answers();
    expect(() => decide(message(), incomplete as JevAnswers, ctx)).toThrow(/email_type/);
    expect(() => decide(message(), undefined as unknown as JevAnswers, ctx)).toThrow(/urgency/);
  });
});

describe('priorityForScore', () => {
  it.each([
    [100, 'P1'],
    [85, 'P1'],
    [84, 'P2'],
    [65, 'P2'],
    [64, 'P3'],
    [35, 'P3'],
    [34, 'P4'],
    [0, 'P4'],
  ] as const)('%i → %s', (score, priority) => {
    expect(priorityForScore(score)).toBe(priority);
  });
});

describe('review flag', () => {
  it('is set when the lower confidence is below 0.5', () => {
    expect(needsReview(0.49, 0.1)).toBe(true);
    expect(needsReview(0.5, 0.1)).toBe(false);
    const decision = decide(
      message(),
      answers({
        importance: { score: 2, confidence: 0.3 },
        urgency: { score: 2, confidence: 0.9 },
      }),
      ctx,
    );
    expect(decision.confidence).toBe(0.3);
    expect(decision.review).toBe(true);
  });

  it('is set when needs_reply is strictly between 0.4 and 0.7', () => {
    expect(needsReview(0.9, 0.4)).toBe(false);
    expect(needsReview(0.9, 0.41)).toBe(true);
    expect(needsReview(0.9, 0.69)).toBe(true);
    expect(needsReview(0.9, 0.7)).toBe(false);
  });

  it('treats a NaN confidence as 0', () => {
    const decision = decide(
      message(),
      answers({ urgency: { score: 2, confidence: Number.NaN } }),
      ctx,
    );
    expect(decision.review).toBe(true);
  });
});

describe('rankDecisions', () => {
  const d = (messageId: string, score: number, receivedAt: string) =>
    ({ messageId, score, receivedAt }) as Decision;

  it('sorts by score descending, then newest first, without mutating the input', () => {
    const input = [
      d('a', 50, '2026-10-13T08:00:00Z'),
      d('b', 90, '2026-10-12T08:00:00Z'),
      d('c', 50, '2026-10-13T09:00:00Z'),
      d('d', 50, '2026-10-13T09:00:00Z'),
    ];
    expect(rankDecisions(input).map((x) => x.messageId)).toEqual(['b', 'c', 'd', 'a']);
    expect(input.map((x) => x.messageId)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('rankDecisions with mixed decision kinds', () => {
  it('orders Decision and RulesDecision objects together', () => {
    const jev = { messageId: 'j', score: 50, receivedAt: '2026-10-13T08:00:00Z' } as Decision;
    const rules = {
      messageId: 'r',
      score: 50,
      receivedAt: '2026-10-13T09:00:00Z',
    } as RulesDecision;
    const top = { messageId: 't', score: 90, receivedAt: '2026-10-12T09:00:00Z' } as RulesDecision;
    expect(
      rankDecisions<Decision | RulesDecision>([jev, rules, top]).map((x) => x.messageId),
    ).toEqual(['t', 'r', 'j']);
  });
});
