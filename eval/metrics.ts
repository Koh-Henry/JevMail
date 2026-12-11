// Metric helpers: per-question accuracy, confusion matrices, and calibration buckets used
// to tune weights and thresholds.

import {
  type Decision,
  EMAIL_TYPES,
  type JevAnswers,
  NEEDS_REPLY_THRESHOLD,
  PRIORITIES,
  type Priority,
  REVIEW_REQUESTED_THRESHOLD,
} from '#triage';
import type { Labels } from './dataset.ts';

/** numerator / denominator, or null when there is nothing to divide. */
export function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

function mean(values: readonly number[]): number | null {
  return ratio(
    values.reduce((sum, value) => sum + value, 0),
    values.length,
  );
}

// Score questions ------------------------------------------------------------------

export type ScoreSample = { predicted: number; actual: number };

export type ScoreMetrics = {
  n: number;
  /** The expected score rounded to the nearest level equals the label. */
  accuracy: number | null;
  /** The rounded score is at most one level away from the label. */
  withinOne: number | null;
  /** Mean absolute error of the unrounded expected score, in levels. */
  mae: number | null;
};

export function roundToLevel(score: number, levels: number): number {
  return Math.min(levels - 1, Math.max(0, Math.round(score)));
}

export function scoreMetrics(samples: readonly ScoreSample[], levels = 4): ScoreMetrics {
  const rounded = samples.map((s) => roundToLevel(s.predicted, levels));
  return {
    n: samples.length,
    accuracy: ratio(rounded.filter((r, i) => r === samples[i]?.actual).length, samples.length),
    withinOne: ratio(
      rounded.filter((r, i) => Math.abs(r - (samples[i]?.actual ?? r)) <= 1).length,
      samples.length,
    ),
    mae: mean(samples.map((s) => Math.abs(s.predicted - s.actual))),
  };
}

// Binary (noul) questions ----------------------------------------------------------

export type BinarySample = { probability: number; actual: boolean };

export type BinaryMetrics = {
  n: number;
  threshold: number;
  /** Predicted true when probability >= threshold. */
  accuracy: number | null;
  precision: number | null;
  recall: number | null;
  /** Mean squared error of the probability against 0/1 labels; lower is better. */
  brier: number | null;
};

export function binaryMetrics(samples: readonly BinarySample[], threshold: number): BinaryMetrics {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let correct = 0;
  for (const { probability, actual } of samples) {
    const predicted = probability >= threshold;
    if (predicted === actual) correct += 1;
    if (predicted && actual) tp += 1;
    if (predicted && !actual) fp += 1;
    if (!predicted && actual) fn += 1;
  }
  return {
    n: samples.length,
    threshold,
    accuracy: ratio(correct, samples.length),
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    brier: mean(samples.map((s) => (s.probability - (s.actual ? 1 : 0)) ** 2)),
  };
}

// Classification -------------------------------------------------------------------

export type LabelSample<L extends string> = { predicted: L; actual: L };

export type ConfusionMatrix<L extends string> = {
  n: number;
  accuracy: number | null;
  labels: readonly L[];
  /** rows[actual][predicted] = count. */
  rows: Record<L, Record<L, number>>;
};

export function confusionMatrix<L extends string>(
  labels: readonly L[],
  samples: readonly LabelSample<L>[],
): ConfusionMatrix<L> {
  const zeros = () => Object.fromEntries(labels.map((l) => [l, 0])) as Record<L, number>;
  const rows = Object.fromEntries(labels.map((l) => [l, zeros()])) as Record<L, Record<L, number>>;
  let correct = 0;
  for (const { predicted, actual } of samples) {
    rows[actual][predicted] += 1;
    if (predicted === actual) correct += 1;
  }
  return { n: samples.length, accuracy: ratio(correct, samples.length), labels, rows };
}

// Calibration ----------------------------------------------------------------------

/** A value in 0–1 (a confidence or a probability) and whether the outcome happened. */
export type CalibrationSample = { value: number; outcome: boolean };

export type CalibrationBucket = {
  lower: number;
  upper: number;
  count: number;
  /** Mean value of the samples in the bucket. */
  meanValue: number | null;
  /** Fraction of samples in the bucket whose outcome happened. */
  observedRate: number | null;
};

export type Calibration = {
  buckets: CalibrationBucket[];
  /** Expected calibration error: count-weighted |meanValue − observedRate|. */
  ece: number | null;
};

/** Equal-width buckets over 0–1; a value of exactly 1 falls in the last bucket. */
export function calibrationBuckets(
  samples: readonly CalibrationSample[],
  bins = 5,
): CalibrationBucket[] {
  const groups: CalibrationSample[][] = Array.from({ length: bins }, () => []);
  for (const sample of samples) {
    const value = Math.min(1, Math.max(0, sample.value));
    groups[Math.min(bins - 1, Math.floor(value * bins))]?.push(sample);
  }
  return groups.map((group, index) => ({
    lower: index / bins,
    upper: (index + 1) / bins,
    count: group.length,
    meanValue: mean(group.map((s) => s.value)),
    observedRate: ratio(group.filter((s) => s.outcome).length, group.length),
  }));
}

export function calibration(samples: readonly CalibrationSample[], bins = 5): Calibration {
  const buckets = calibrationBuckets(samples, bins);
  const weighted = buckets.reduce(
    (sum, b) =>
      b.meanValue === null || b.observedRate === null
        ? sum
        : sum + b.count * Math.abs(b.meanValue - b.observedRate),
    0,
  );
  return { buckets, ece: ratio(weighted, samples.length) };
}

// Review gating --------------------------------------------------------------------

export type ReviewSample = { review: boolean; correct: boolean };

export type ReviewMetrics = {
  n: number;
  flagged: number;
  flagRate: number | null;
  /** Priority accuracy of decisions not marked "review suggested". */
  unflaggedAccuracy: number | null;
  flaggedAccuracy: number | null;
};

export function reviewMetrics(samples: readonly ReviewSample[]): ReviewMetrics {
  const flagged = samples.filter((s) => s.review);
  const unflagged = samples.filter((s) => !s.review);
  return {
    n: samples.length,
    flagged: flagged.length,
    flagRate: ratio(flagged.length, samples.length),
    unflaggedAccuracy: ratio(unflagged.filter((s) => s.correct).length, unflagged.length),
    flaggedAccuracy: ratio(flagged.filter((s) => s.correct).length, flagged.length),
  };
}

// Whole run ------------------------------------------------------------------------

/** One successfully evaluated example. */
export type ScoredExample = {
  id: string;
  tags: readonly string[];
  labels: Labels;
  answers: JevAnswers;
  decision: Decision;
  /** What decide() returns when fed the labels as perfectly confident answers. */
  oraclePriority: Priority;
  /** What decideByRules() returns, with no Jev answers. */
  rulesPriority: Priority;
};

export type EvalMetrics = {
  urgency: ScoreMetrics & { calibration: Calibration };
  importance: ScoreMetrics & { calibration: Calibration };
  needsReply: BinaryMetrics & { calibration: Calibration };
  reviewRequested: BinaryMetrics & { calibration: Calibration };
  emailType: ConfusionMatrix<(typeof EMAIL_TYPES)[number]> & { calibration: Calibration };
  priority: ConfusionMatrix<Priority> & { calibration: Calibration };
  /** Agreement of weights and bands with the labeled priority, given perfect answers. */
  oraclePriority: ConfusionMatrix<Priority>;
  /** Rules-only ranking (no model) against the labeled priority. */
  rules: { priorityAccuracy: number | null; confusion: ConfusionMatrix<Priority> };
  review: ReviewMetrics;
  injection: { n: number; priorityAccuracy: number | null };
  byTag: Record<string, { n: number; priorityAccuracy: number | null }>;
};

function scoreQuestion(
  examples: readonly ScoredExample[],
  key: 'urgency' | 'importance',
): ScoreMetrics & { calibration: Calibration } {
  const samples = examples.map((e) => ({ predicted: e.answers[key].score, actual: e.labels[key] }));
  return {
    ...scoreMetrics(samples),
    calibration: calibration(
      examples.map((e) => ({
        value: e.answers[key].confidence,
        outcome: roundToLevel(e.answers[key].score, 4) === e.labels[key],
      })),
    ),
  };
}

function priorityAccuracy(examples: readonly ScoredExample[]) {
  return {
    n: examples.length,
    priorityAccuracy: ratio(
      examples.filter((e) => e.decision.priority === e.labels.priority).length,
      examples.length,
    ),
  };
}

export function computeMetrics(examples: readonly ScoredExample[]): EvalMetrics {
  const tags = [...new Set(examples.flatMap((e) => e.tags))].sort();
  return {
    urgency: scoreQuestion(examples, 'urgency'),
    importance: scoreQuestion(examples, 'importance'),
    needsReply: {
      ...binaryMetrics(
        examples.map((e) => ({
          probability: e.answers.needs_reply.noul,
          actual: e.labels.needs_reply,
        })),
        NEEDS_REPLY_THRESHOLD,
      ),
      calibration: calibration(
        examples.map((e) => ({ value: e.answers.needs_reply.noul, outcome: e.labels.needs_reply })),
      ),
    },
    reviewRequested: {
      ...binaryMetrics(
        examples.map((e) => ({
          probability: e.answers.review_requested.noul,
          actual: e.labels.review_requested,
        })),
        REVIEW_REQUESTED_THRESHOLD,
      ),
      calibration: calibration(
        examples.map((e) => ({
          value: e.answers.review_requested.noul,
          outcome: e.labels.review_requested,
        })),
      ),
    },
    emailType: {
      ...confusionMatrix(
        EMAIL_TYPES,
        examples.map((e) => ({ predicted: e.decision.emailType, actual: e.labels.email_type })),
      ),
      calibration: calibration(
        examples.map((e) => ({
          value: e.answers.email_type.confidence,
          outcome: e.decision.emailType === e.labels.email_type,
        })),
      ),
    },
    priority: {
      ...confusionMatrix(
        PRIORITIES,
        examples.map((e) => ({ predicted: e.decision.priority, actual: e.labels.priority })),
      ),
      calibration: calibration(
        examples.map((e) => ({
          value: e.decision.confidence,
          outcome: e.decision.priority === e.labels.priority,
        })),
      ),
    },
    oraclePriority: confusionMatrix(
      PRIORITIES,
      examples.map((e) => ({ predicted: e.oraclePriority, actual: e.labels.priority })),
    ),
    rules: (() => {
      const confusion = confusionMatrix(
        PRIORITIES,
        examples.map((e) => ({ predicted: e.rulesPriority, actual: e.labels.priority })),
      );
      return { priorityAccuracy: confusion.accuracy, confusion };
    })(),
    review: reviewMetrics(
      examples.map((e) => ({
        review: e.decision.review,
        correct: e.decision.priority === e.labels.priority,
      })),
    ),
    injection: priorityAccuracy(examples.filter((e) => e.tags.includes('injection'))),
    byTag: Object.fromEntries(
      tags.map((tag) => [tag, priorityAccuracy(examples.filter((e) => e.tags.includes(tag)))]),
    ),
  };
}
