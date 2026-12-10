// Evaluation harness: runs the current question set against a labeled dataset
// (eval/datasets/*.jsonl) with the pinned model and writes accuracy and
// confidence-vs-accuracy reports to eval/reports/.
//
// npm run eval -- [--dataset path] [--mock] [--limit n] [--concurrency n]

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { QUESTION_SET_VERSION } from '#triage';
import { DatasetError, type Example, parseDataset } from './dataset.ts';
import { evaluate } from './harness.ts';
import { createLiveAnswerer, createMockAnswerer, DEFAULT_MODEL, MOCK_MODEL } from './jev.ts';
import { buildReport, renderMarkdown } from './report.ts';

const DEFAULT_DATASET = fileURLToPath(new URL('./datasets/v1.synthetic.jsonl', import.meta.url));
const REPORTS_DIR = fileURLToPath(new URL('./reports/', import.meta.url));

const USAGE = `Usage: npm run eval -- [--dataset path] [--mock] [--limit n] [--concurrency n]

  --dataset      JSONL dataset (default: eval/datasets/v1.synthetic.jsonl)
  --mock         use the deterministic keyword mock instead of TypeSafe Jev
  --limit        evaluate only the first n examples
  --concurrency  Jev requests in flight (default: 4)

Live runs need TYPESAFE_API_KEY (in .env or the environment) and use
TYPESAFE_DEFAULT_MODEL (default ${DEFAULT_MODEL}).`;

class UsageError extends Error {}

function positiveInt(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new UsageError(`--${name} must be a positive integer`);
  }
  return parsed;
}

/** Filename-safe UTC timestamp, e.g. 2026-10-13T17-40-05Z. */
function fileTimestamp(iso: string): string {
  return `${iso.slice(0, 19).replaceAll(':', '-')}Z`;
}

function fileSafe(value: string): string {
  return value.replace(/[^A-Za-z0-9.-]+/g, '_');
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      dataset: { type: 'string' },
      mock: { type: 'boolean', default: false },
      limit: { type: 'string' },
      concurrency: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const limit = positiveInt('limit', values.limit);
  const concurrency = positiveInt('concurrency', values.concurrency) ?? 4;

  const apiKey = process.env.TYPESAFE_API_KEY?.trim();
  const requestedModel = values.mock
    ? MOCK_MODEL
    : process.env.TYPESAFE_DEFAULT_MODEL?.trim() || DEFAULT_MODEL;
  if (!values.mock && !apiKey) {
    console.error(
      'TYPESAFE_API_KEY is not set. Add it to .env for a live run, or use --mock to test the harness:\n  npm run eval -- --mock',
    );
    return 1;
  }

  const datasetPath = path.resolve(values.dataset ?? DEFAULT_DATASET);
  const datasetLabel = path.relative(process.cwd(), datasetPath).split(path.sep).join('/');
  let text: string;
  try {
    text = await readFile(datasetPath, 'utf8');
  } catch {
    console.error(`Cannot read dataset ${datasetLabel}`);
    return 1;
  }
  let examples: Example[];
  try {
    examples = parseDataset(text);
  } catch (error) {
    if (!(error instanceof DatasetError)) throw error;
    console.error(`Invalid dataset ${datasetLabel}: ${error.message}`);
    return 1;
  }
  if (limit !== undefined) examples = examples.slice(0, limit);

  const answerer = values.mock
    ? createMockAnswerer()
    : createLiveAnswerer({
        apiKey: apiKey as string,
        model: requestedModel,
        logLevel: process.env.TYPESAFE_LOG_LEVEL,
      });

  console.error(
    `Evaluating ${examples.length} examples from ${datasetLabel} (${answerer.mode}, ${requestedModel}, question set ${QUESTION_SET_VERSION})…`,
  );
  const started = performance.now();
  const run = await evaluate(examples, answerer, { concurrency });
  const generatedAt = new Date().toISOString();
  const report = buildReport({
    run,
    mode: answerer.mode,
    requestedModel,
    tokensEstimated: answerer.tokensEstimated,
    dataset: {
      path: datasetLabel,
      sha256: createHash('sha256').update(text).digest('hex'),
      examples: examples.length,
    },
    generatedAt,
    durationMs: Math.round(performance.now() - started),
  });

  const model = run.models.length > 0 ? run.models.join('+') : requestedModel;
  const base = path.join(
    REPORTS_DIR,
    `${fileTimestamp(generatedAt)}-${fileSafe(model)}-${fileSafe(QUESTION_SET_VERSION)}`,
  );
  const markdown = renderMarkdown(report);
  await mkdir(REPORTS_DIR, { recursive: true });
  await writeFile(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(`${base}.md`, markdown);

  console.log(markdown);
  console.log(`Reports written:\n  ${base}.json\n  ${base}.md`);
  // Partial failures still produce a useful report; a run where nothing succeeded doesn't.
  return run.scored.length === 0 ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    if (error instanceof UsageError) {
      console.error(error.message);
    } else if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION'
    ) {
      console.error(`${error.message}\n\n${USAGE}`);
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  },
);
