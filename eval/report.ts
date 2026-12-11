// Eval reports: a machine-readable JSON object and a Markdown summary. Reports carry IDs,
// tags, labels, predictions and metrics only, never subjects, previews, names or addresses.

import {
  BANDS,
  NEEDS_REPLY_THRESHOLD,
  type Priority,
  QUESTION_SET_VERSION,
  REVIEW_MIN_CONFIDENCE,
  REVIEW_REPLY_RANGE,
  type ReplyState,
  RULES_VERSION,
  SCORING_VERSION,
  WEIGHTS,
} from '#triage';
import type { Labels } from './dataset.ts';
import type { EvaluationRun, Failure } from './harness.ts';
import {
  type Calibration,
  type ConfusionMatrix,
  computeMetrics,
  type EvalMetrics,
} from './metrics.ts';

/** TypeSafe's price for Jev input tokens; output tokens are free. */
export const USD_PER_MILLION_INPUT_TOKENS = 0.042;

export type ExampleResult = {
  id: string;
  tags: readonly string[];
  labels: Labels;
  predicted: {
    urgency: number;
    urgencyConfidence: number;
    importance: number;
    importanceConfidence: number;
    needsReply: number;
    reviewRequested: number;
    emailType: string;
    emailTypeConfidence: number;
    priority: Priority;
    score: number;
    replyState: ReplyState;
    review: boolean;
    confidence: number;
    rulesPriority: Priority;
  };
  oraclePriority: Priority;
};

export type EvalReport = {
  generatedAt: string;
  mode: 'live' | 'mock';
  /** The model the harness asked for (TYPESAFE_DEFAULT_MODEL), or "mock". */
  requestedModel: string;
  /** Every model version that actually answered. */
  answeringModels: string[];
  questionSetVersion: string;
  scoringVersion: string;
  rulesVersion: string;
  dataset: { path: string; sha256: string; examples: number };
  scoring: {
    weights: typeof WEIGHTS;
    bands: typeof BANDS;
    needsReplyThreshold: number;
    reviewMinConfidence: number;
    reviewReplyRange: typeof REVIEW_REPLY_RANGE;
  };
  evaluated: number;
  failures: Failure[];
  usage: { inputTokens: number; estimated: boolean; estimatedCostUsd: number };
  durationMs: number;
  metrics: EvalMetrics;
  results: ExampleResult[];
};

export type ReportInput = {
  run: EvaluationRun;
  mode: 'live' | 'mock';
  requestedModel: string;
  tokensEstimated: boolean;
  dataset: { path: string; sha256: string; examples: number };
  generatedAt: string;
  durationMs: number;
};

export function buildReport(input: ReportInput): EvalReport {
  const { run } = input;
  return {
    generatedAt: input.generatedAt,
    mode: input.mode,
    requestedModel: input.requestedModel,
    answeringModels: run.models,
    questionSetVersion: QUESTION_SET_VERSION,
    scoringVersion: SCORING_VERSION,
    rulesVersion: RULES_VERSION,
    dataset: input.dataset,
    scoring: {
      weights: WEIGHTS,
      bands: BANDS,
      needsReplyThreshold: NEEDS_REPLY_THRESHOLD,
      reviewMinConfidence: REVIEW_MIN_CONFIDENCE,
      reviewReplyRange: REVIEW_REPLY_RANGE,
    },
    evaluated: run.scored.length,
    failures: run.failures,
    usage: {
      inputTokens: run.inputTokens,
      estimated: input.tokensEstimated || run.someTokensEstimated,
      estimatedCostUsd: (run.inputTokens / 1_000_000) * USD_PER_MILLION_INPUT_TOKENS,
    },
    durationMs: input.durationMs,
    metrics: computeMetrics(run.scored),
    results: run.scored.map((e) => ({
      id: e.id,
      tags: e.tags,
      labels: e.labels,
      predicted: {
        urgency: e.answers.urgency.score,
        urgencyConfidence: e.answers.urgency.confidence,
        importance: e.answers.importance.score,
        importanceConfidence: e.answers.importance.confidence,
        needsReply: e.answers.needs_reply.noul,
        reviewRequested: e.answers.review_requested.noul,
        emailType: e.decision.emailType,
        emailTypeConfidence: e.answers.email_type.confidence,
        priority: e.decision.priority,
        score: e.decision.score,
        replyState: e.decision.replyState,
        review: e.decision.review,
        confidence: e.decision.confidence,
        rulesPriority: e.rulesPriority,
      },
      oraclePriority: e.oraclePriority,
    })),
  };
}

const pct = (value: number | null) => (value === null ? '–' : `${(100 * value).toFixed(1)}%`);
const num = (value: number | null, digits = 3) => (value === null ? '–' : value.toFixed(digits));

function table(header: string[], rows: string[][]): string {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function confusionTable<L extends string>(matrix: ConfusionMatrix<L>): string {
  return table(
    ['actual \\ predicted', ...matrix.labels],
    matrix.labels.map((actual) => [
      actual,
      ...matrix.labels.map((predicted) => String(matrix.rows[actual][predicted])),
    ]),
  );
}

function calibrationTable(cal: Calibration): string {
  return table(
    ['bucket', 'n', 'mean value', 'observed'],
    cal.buckets.map((b) => [
      `${b.lower.toFixed(1)}–${b.upper.toFixed(1)}`,
      String(b.count),
      num(b.meanValue, 2),
      pct(b.observedRate),
    ]),
  );
}

export function renderMarkdown(report: EvalReport): string {
  const m = report.metrics;
  const models = report.answeringModels.join(', ') || '–';
  const tokens = `${report.usage.inputTokens}${report.usage.estimated ? ' (estimated)' : ''}`;
  const lines = [
    `# JevMail eval: ${report.generatedAt}`,
    '',
    table(
      ['field', 'value'],
      [
        ['mode', report.mode],
        ['requested model', report.requestedModel],
        ['answering model', models],
        ['question set', report.questionSetVersion],
        ['scoring', report.scoringVersion],
        ['rules', report.rulesVersion],
        ['dataset', `${report.dataset.path} (${report.dataset.examples} examples)`],
        ['evaluated / failed', `${report.evaluated} / ${report.failures.length}`],
        ['input tokens', tokens],
        ['estimated cost', `$${report.usage.estimatedCostUsd.toFixed(6)}`],
        ['duration', `${(report.durationMs / 1000).toFixed(1)} s`],
      ],
    ),
    '',
    '## Headline',
    '',
    table(
      ['metric', 'value'],
      [
        ['priority accuracy (end to end)', pct(m.priority.accuracy)],
        [
          'priority accuracy with label answers (weights and bands only)',
          pct(m.oraclePriority.accuracy),
        ],
        ['review-suggested rate', pct(m.review.flagRate)],
        ['priority accuracy, not flagged for review', pct(m.review.unflaggedAccuracy)],
        ['priority accuracy, flagged for review', pct(m.review.flaggedAccuracy)],
        [
          `injection subset priority accuracy (n=${m.injection.n})`,
          pct(m.injection.priorityAccuracy),
        ],
      ],
    ),
    '',
    '## Questions',
    '',
    table(
      ['question', 'n', 'accuracy', 'within one', 'MAE', 'ECE'],
      [
        [
          'urgency',
          String(m.urgency.n),
          pct(m.urgency.accuracy),
          pct(m.urgency.withinOne),
          num(m.urgency.mae),
          num(m.urgency.calibration.ece),
        ],
        [
          'importance',
          String(m.importance.n),
          pct(m.importance.accuracy),
          pct(m.importance.withinOne),
          num(m.importance.mae),
          num(m.importance.calibration.ece),
        ],
      ],
    ),
    '',
    table(
      ['needs_reply', 'value'],
      [
        ['threshold', String(m.needsReply.threshold)],
        ['accuracy', pct(m.needsReply.accuracy)],
        ['precision', pct(m.needsReply.precision)],
        ['recall', pct(m.needsReply.recall)],
        ['Brier score', num(m.needsReply.brier)],
        ['ECE', num(m.needsReply.calibration.ece)],
      ],
    ),
    '',
    table(
      ['review_requested', 'value'],
      [
        ['threshold', String(m.reviewRequested.threshold)],
        ['accuracy', pct(m.reviewRequested.accuracy)],
        ['precision', pct(m.reviewRequested.precision)],
        ['recall', pct(m.reviewRequested.recall)],
        ['Brier score', num(m.reviewRequested.brier)],
        ['ECE', num(m.reviewRequested.calibration.ece)],
      ],
    ),
    '',
    `### email_type (accuracy ${pct(m.emailType.accuracy)})`,
    '',
    confusionTable(m.emailType),
    '',
    `### Priority (accuracy ${pct(m.priority.accuracy)})`,
    '',
    confusionTable(m.priority),
    '',
    `### Priority from label answers (accuracy ${pct(m.oraclePriority.accuracy)})`,
    '',
    confusionTable(m.oraclePriority),
    '',
    '## Rules-only ranking',
    '',
    `Priority from rules alone, with no model (accuracy ${pct(m.rules.priorityAccuracy)} of ${m.rules.confusion.n}). Compare with Jev priority accuracy ${pct(m.priority.accuracy)}.`,
    '',
    confusionTable(m.rules.confusion),
    '',
    '## Calibration',
    '',
    '### urgency confidence vs. rounded-score accuracy',
    '',
    calibrationTable(m.urgency.calibration),
    '',
    '### importance confidence vs. rounded-score accuracy',
    '',
    calibrationTable(m.importance.calibration),
    '',
    '### needs_reply probability vs. labeled rate',
    '',
    calibrationTable(m.needsReply.calibration),
    '',
    '### email_type confidence vs. accuracy',
    '',
    calibrationTable(m.emailType.calibration),
    '',
    '### Decision confidence vs. priority accuracy',
    '',
    calibrationTable(m.priority.calibration),
    '',
    '## By tag',
    '',
    table(
      ['tag', 'n', 'priority accuracy'],
      Object.entries(m.byTag).map(([tag, value]) => [
        tag,
        String(value.n),
        pct(value.priorityAccuracy),
      ]),
    ),
  ];
  if (report.failures.length > 0) {
    lines.push(
      '',
      '## Failures',
      '',
      table(
        ['id', 'error'],
        report.failures.map((f) => [f.id, f.error]),
      ),
    );
  }
  return `${lines.join('\n')}\n`;
}
