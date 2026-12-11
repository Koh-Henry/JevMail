// Runs each example through buildJevState → Jev → decide(), the same path the API takes.

import { buildJevState, decide, decideByRules, type JevAnswers, type SentItem } from '#triage';
import { contextFor, type Example, type Labels } from './dataset.ts';
import type { JevAnswerer } from './jev.ts';
import type { ScoredExample } from './metrics.ts';

export type Failure = { id: string; error: string };

export type EvaluationRun = {
  scored: ScoredExample[];
  failures: Failure[];
  /** Every model version that answered, in first-seen order. */
  models: string[];
  inputTokens: number;
  /** True when at least one answer's token count was estimated locally. */
  someTokensEstimated: boolean;
};

/** The labels as perfectly confident Jev answers, to test weights and bands on their own. */
export function labelsAsAnswers(labels: Labels): JevAnswers {
  return {
    urgency: { score: labels.urgency, confidence: 1 },
    importance: { score: labels.importance, confidence: 1 },
    needs_reply: { noul: labels.needs_reply ? 1 : 0 },
    review_requested: { noul: labels.review_requested ? 1 : 0 },
    email_type: { choice: labels.email_type, confidence: 1 },
  };
}

/** A short error label without the message, which could echo request content. */
export function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return 'UnknownError';
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' ? `${error.name} (HTTP ${status})` : error.name;
}

export async function evaluate(
  examples: readonly Example[],
  answerer: JevAnswerer,
  options: { concurrency?: number } = {},
): Promise<EvaluationRun> {
  const outcomes: Array<ScoredExample | Failure | undefined> = new Array(examples.length);
  const models: string[] = [];
  let inputTokens = 0;
  let someTokensEstimated = false;
  let next = 0;

  async function worker() {
    while (next < examples.length) {
      const index = next++;
      const example = examples[index] as Example;
      try {
        const ctx = contextFor(example);
        const sentItems: readonly SentItem[] = example.sentItems ?? [];
        const rulesPriority = decideByRules(example.message, ctx, sentItems).priority;
        const result = await answerer.answer(buildJevState(example.message, ctx));
        if (!models.includes(result.model)) models.push(result.model);
        inputTokens += result.inputTokens;
        if (result.inputTokensEstimated) someTokensEstimated = true;
        outcomes[index] = {
          id: example.id,
          tags: example.tags,
          labels: example.labels,
          answers: result.answers,
          decision: decide(example.message, result.answers, ctx, sentItems),
          oraclePriority: decide(example.message, labelsAsAnswers(example.labels), ctx, sentItems)
            .priority,
          rulesPriority,
        };
      } catch (error) {
        outcomes[index] = { id: example.id, error: describeFailure(error) };
      }
    }
  }

  const workers = Math.max(1, Math.min(options.concurrency ?? 4, examples.length));
  await Promise.all(Array.from({ length: workers }, worker));

  const scored: ScoredExample[] = [];
  const failures: Failure[] = [];
  for (const outcome of outcomes) {
    if (!outcome) continue;
    if ('error' in outcome) failures.push(outcome);
    else scored.push(outcome);
  }
  return { scored, failures, models, inputTokens, someTokensEstimated };
}
