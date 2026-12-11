import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDataset } from '../dataset.ts';
import { evaluate } from '../harness.ts';
import { createMockAnswerer, type JevAnswerer } from '../jev.ts';
import { buildReport, renderMarkdown } from '../report.ts';

const examples = parseDataset(
  readFileSync(new URL('../datasets/v1.synthetic.jsonl', import.meta.url), 'utf8'),
);

/** Every piece of mail text and every address in the dataset. */
function sensitiveStrings(): string[] {
  const values = examples.flatMap(({ message, context }) => [
    message.subject,
    message.bodyPreview,
    message.from.name,
    message.from.address,
    ...message.toRecipients,
    ...message.ccRecipients,
    ...(context?.vipSenders ?? []),
  ]);
  // Very short strings (such as the subject "Re:") could match by coincidence.
  return [...new Set(values)].filter((value) => value.length >= 6);
}

async function reportFor(answerer: JevAnswerer) {
  const run = await evaluate(examples, answerer, { concurrency: 3 });
  const report = buildReport({
    run,
    mode: answerer.mode,
    requestedModel: 'mock',
    tokensEstimated: answerer.tokensEstimated,
    dataset: {
      path: 'eval/datasets/v1.synthetic.jsonl',
      sha256: 'test',
      examples: examples.length,
    },
    generatedAt: '2026-10-13T12:00:00.000Z',
    durationMs: 1,
  });
  return { run, report, json: JSON.stringify(report), markdown: renderMarkdown(report) };
}

describe('eval report', () => {
  it('evaluates every example with the mock and records versions and usage', async () => {
    const { run, report } = await reportFor(createMockAnswerer());
    expect(run.failures).toEqual([]);
    expect(report.evaluated).toBe(examples.length);
    expect(report.results.map((r) => r.id)).toEqual(examples.map((e) => e.id));
    expect(report.answeringModels).toEqual(['mock']);
    expect(report.questionSetVersion).toBe('v2');
    expect(report.scoringVersion).toBe('v1');
    expect(report.rulesVersion).toBe('v1');
    expect(report.results[0]?.predicted.rulesPriority).toMatch(/^P[1-4]$/);
    expect(report.usage.inputTokens).toBeGreaterThan(0);
    expect(report.usage.estimatedCostUsd).toBeCloseTo((report.usage.inputTokens / 1e6) * 0.042);
    expect(report.metrics.injection.n).toBeGreaterThanOrEqual(5);
  });

  it('renders a rules-only ranking section with the accuracy', async () => {
    const { report, markdown } = await reportFor(createMockAnswerer());
    const accuracy = report.metrics.rules.priorityAccuracy;
    expect(accuracy).not.toBeNull();
    expect(markdown).toContain('## Rules-only ranking');
    expect(markdown).toContain(`${((accuracy as number) * 100).toFixed(1)}%`);
  });

  it('records review_requested as the predicted probability', async () => {
    const { run, report } = await reportFor(createMockAnswerer());
    expect(report.results.map((r) => r.predicted.reviewRequested)).toEqual(
      run.scored.map((e) => e.answers.review_requested.noul),
    );
    expect(report.metrics.reviewRequested.threshold).toBe(0.7);
  });

  it('contains no subject, preview, name or address from the dataset', async () => {
    const { json, markdown } = await reportFor(createMockAnswerer());
    const leaks = sensitiveStrings().filter(
      (value) => json.includes(value) || markdown.includes(value),
    );
    expect(leaks).toEqual([]);
    expect(json).not.toMatch(/@example\.(com|org|net)/);
    expect(markdown).not.toMatch(/@example\.(com|org|net)/);
  });

  it('marks usage as estimated when TypeSafe leaves out a token count', async () => {
    const mock = createMockAnswerer();
    const unreported: JevAnswerer = {
      mode: 'live',
      tokensEstimated: false,
      async answer(state) {
        return { ...(await mock.answer(state)), inputTokensEstimated: true };
      },
    };
    const { run, report, markdown } = await reportFor(unreported);
    expect(run.someTokensEstimated).toBe(true);
    expect(report.usage.estimated).toBe(true);
    expect(markdown).toContain(`${report.usage.inputTokens} (estimated)`);
  });

  it('records failures without their error messages', async () => {
    const failing: JevAnswerer = {
      mode: 'live',
      tokensEstimated: false,
      async answer(state) {
        throw new Error(`Rejected state: ${state.email.subject}`);
      },
    };
    const { run, report, json, markdown } = await reportFor(failing);
    expect(run.scored).toEqual([]);
    expect(report.failures).toHaveLength(examples.length);
    expect(report.failures[0]).toEqual({ id: examples[0]?.id, error: 'Error' });
    const leaks = sensitiveStrings().filter(
      (value) => json.includes(value) || markdown.includes(value),
    );
    expect(leaks).toEqual([]);
  });
});
