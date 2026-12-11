import { describe, expect, it } from 'vitest';
import { decide } from '#triage';
import {
  binaryMetrics,
  calibration,
  calibrationBuckets,
  computeMetrics,
  confusionMatrix,
  reviewMetrics,
  scoreMetrics,
} from '../metrics.ts';

describe('scoreMetrics', () => {
  it('rounds to the nearest level and computes within-one and MAE', () => {
    // Rounded predictions: 2, 1, 3, 2 against labels 2, 0, 1, 3.
    const metrics = scoreMetrics([
      { predicted: 2.4, actual: 2 },
      { predicted: 0.6, actual: 0 },
      { predicted: 3, actual: 1 },
      { predicted: 1.5, actual: 3 },
    ]);
    expect(metrics.n).toBe(4);
    expect(metrics.accuracy).toBe(0.25);
    expect(metrics.withinOne).toBe(0.75);
    expect(metrics.mae).toBeCloseTo((0.4 + 0.6 + 2 + 1.5) / 4);
  });

  it('clamps out-of-range scores before rounding', () => {
    const metrics = scoreMetrics([
      { predicted: 3.6, actual: 3 },
      { predicted: -0.4, actual: 0 },
    ]);
    expect(metrics.accuracy).toBe(1);
  });

  it('reports null for an empty sample', () => {
    expect(scoreMetrics([])).toEqual({ n: 0, accuracy: null, withinOne: null, mae: null });
  });
});

describe('binaryMetrics', () => {
  it('thresholds inclusively and computes the Brier score', () => {
    const metrics = binaryMetrics(
      [
        { probability: 0.9, actual: true },
        { probability: 0.7, actual: false },
        { probability: 0.2, actual: true },
        { probability: 0.1, actual: false },
      ],
      0.7,
    );
    expect(metrics.accuracy).toBe(0.5);
    expect(metrics.precision).toBe(0.5);
    expect(metrics.recall).toBe(0.5);
    expect(metrics.brier).toBeCloseTo((0.01 + 0.49 + 0.64 + 0.01) / 4);
  });

  it('leaves precision null when nothing is predicted positive', () => {
    const metrics = binaryMetrics([{ probability: 0.1, actual: true }], 0.7);
    expect(metrics.precision).toBeNull();
    expect(metrics.recall).toBe(0);
  });
});

describe('confusionMatrix', () => {
  it('counts rows by actual label and columns by prediction', () => {
    const matrix = confusionMatrix(['a', 'b', 'c'] as const, [
      { predicted: 'a', actual: 'a' },
      { predicted: 'a', actual: 'b' },
      { predicted: 'c', actual: 'c' },
      { predicted: 'b', actual: 'a' },
      { predicted: 'c', actual: 'c' },
    ]);
    expect(matrix.n).toBe(5);
    expect(matrix.accuracy).toBe(0.6);
    expect(matrix.rows).toEqual({
      a: { a: 1, b: 1, c: 0 },
      b: { a: 1, b: 0, c: 0 },
      c: { a: 0, b: 0, c: 2 },
    });
  });
});

describe('calibrationBuckets', () => {
  it('places values in five equal-width buckets, with 1.0 in the last', () => {
    const buckets = calibrationBuckets([
      { value: 0, outcome: false },
      { value: 0.19, outcome: true },
      { value: 0.2, outcome: true },
      { value: 0.55, outcome: false },
      { value: 1, outcome: true },
    ]);
    expect(buckets.map((b) => b.count)).toEqual([2, 1, 1, 0, 1]);
    expect(buckets[0]?.lower).toBe(0);
    expect(buckets[4]?.upper).toBe(1);
    expect(buckets[0]?.meanValue).toBeCloseTo(0.095);
    expect(buckets[0]?.observedRate).toBe(0.5);
    expect(buckets[3]).toMatchObject({ count: 0, meanValue: null, observedRate: null });
    expect(buckets[4]?.observedRate).toBe(1);
  });

  it('computes the expected calibration error', () => {
    const result = calibration([
      { value: 0.9, outcome: true },
      { value: 0.9, outcome: false },
      { value: 0.1, outcome: false },
      { value: 0.1, outcome: false },
    ]);
    // Bucket 0.8–1.0: |0.9 − 0.5| over 2 samples; bucket 0.0–0.2: |0.1 − 0| over 2.
    expect(result.ece).toBeCloseTo((2 * 0.4 + 2 * 0.1) / 4);
  });
});

describe('reviewMetrics', () => {
  it('splits accuracy by the review flag', () => {
    const metrics = reviewMetrics([
      { review: true, correct: false },
      { review: true, correct: true },
      { review: false, correct: true },
      { review: false, correct: true },
      { review: false, correct: false },
    ]);
    expect(metrics.flagged).toBe(2);
    expect(metrics.flagRate).toBe(0.4);
    expect(metrics.flaggedAccuracy).toBe(0.5);
    expect(metrics.unflaggedAccuracy).toBeCloseTo(2 / 3);
  });
});

describe('computeMetrics reviewRequested', () => {
  it('thresholds review_requested at 0.7', () => {
    const message = {
      id: 'm',
      conversationId: 'c',
      subject: 's',
      bodyPreview: 'p',
      from: { name: 'A', address: 'a@example.com' },
      toRecipients: ['me@example.com'],
      ccRecipients: [],
      receivedAt: '2026-10-13T09:00:00.000Z',
      senderImportance: 'normal' as const,
      hasAttachments: false,
      categories: [],
    };
    const ctx = { userAddress: 'me@example.com', vipSenders: [], now: '2026-10-13T12:00:00.000Z' };
    const example = (noul: number, actual: boolean) => {
      const answers = {
        urgency: { score: 1, confidence: 0.9 },
        importance: { score: 1, confidence: 0.9 },
        needs_reply: { noul: 0.1 },
        review_requested: { noul },
        email_type: { choice: 'fyi', confidence: 0.9 },
      };
      const decision = decide(message, answers, ctx);
      return {
        id: 'x',
        tags: [],
        labels: {
          urgency: 1 as const,
          importance: 1 as const,
          needs_reply: false,
          review_requested: actual,
          email_type: 'fyi' as const,
          priority: 'P3' as const,
        },
        answers,
        decision,
        oraclePriority: decision.priority,
        rulesPriority: decision.priority,
      };
    };
    const metrics = computeMetrics([
      example(0.9, true),
      example(0.7, false),
      example(0.2, true),
      example(0.1, false),
    ]).reviewRequested;
    expect(metrics.threshold).toBe(0.7);
    expect(metrics.accuracy).toBe(0.5);
    expect(metrics.precision).toBe(0.5);
    expect(metrics.recall).toBe(0.5);
  });
});

describe('computeMetrics rules', () => {
  it('measures rules-only priority accuracy against the labeled priority', () => {
    const answers = {
      urgency: { score: 1 as const, confidence: 0.9 },
      importance: { score: 1 as const, confidence: 0.9 },
      needs_reply: { noul: 0.1 },
      review_requested: { noul: 0.1 },
      email_type: { choice: 'fyi' as const, confidence: 0.9 },
    };
    const message = {
      id: 'm',
      conversationId: 'c',
      subject: 's',
      bodyPreview: 'p',
      from: { name: 'A', address: 'a@example.com' },
      toRecipients: ['me@example.com'],
      ccRecipients: [],
      receivedAt: '2026-10-13T09:00:00.000Z',
      senderImportance: 'normal' as const,
      hasAttachments: false,
      categories: [],
    };
    const ctx = { userAddress: 'me@example.com', vipSenders: [], now: '2026-10-13T12:00:00.000Z' };
    const decision = decide(message, answers, ctx);
    const example = (rulesPriority: 'P1' | 'P3') => ({
      id: 'x',
      tags: [],
      labels: {
        urgency: 1 as const,
        importance: 1 as const,
        needs_reply: false,
        review_requested: false,
        email_type: 'fyi' as const,
        priority: 'P3' as const,
      },
      answers,
      decision,
      oraclePriority: decision.priority,
      rulesPriority,
    });
    const { rules } = computeMetrics([example('P3'), example('P1')]);
    expect(rules.priorityAccuracy).toBe(0.5);
    expect(rules.confusion.rows.P3.P1).toBe(1);
  });
});
