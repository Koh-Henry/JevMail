// Labeled evaluation datasets: one JSON object per line (see datasets/README.md).
// Validation errors name the line but never echo its content, since datasets may hold
// real mail.

import { z } from 'zod';
import { EMAIL_TYPES, PRIORITIES, type TriageContext } from '#triage';

/** Defaults for fields an example's `context` doesn't override. */
export const DEFAULT_CONTEXT: TriageContext = {
  userAddress: 'alex.morgan@example.com',
  vipSenders: [],
  now: '2026-10-13T12:00:00Z',
};

const ISO_DATETIME = z.iso.datetime({ offset: true });
const LEVEL = z.int().min(0).max(3);

const MessageSummarySchema = z.strictObject({
  id: z.string().min(1),
  conversationId: z.string(),
  subject: z.string(),
  bodyPreview: z.string(),
  from: z.strictObject({ name: z.string(), address: z.string() }),
  toRecipients: z.array(z.string()),
  ccRecipients: z.array(z.string()),
  receivedAt: ISO_DATETIME,
  senderImportance: z.enum(['low', 'normal', 'high']),
  hasAttachments: z.boolean(),
  categories: z.array(z.string()),
});

export const LabelsSchema = z.strictObject({
  urgency: LEVEL,
  importance: LEVEL,
  needs_reply: z.boolean(),
  review_requested: z.boolean(),
  email_type: z.enum(EMAIL_TYPES),
  priority: z.enum(PRIORITIES),
});
export type Labels = z.infer<typeof LabelsSchema>;

export const ExampleSchema = z.strictObject({
  id: z.string().min(1),
  message: MessageSummarySchema,
  context: z
    .strictObject({
      userAddress: z.string().optional(),
      vipSenders: z.array(z.string()).optional(),
      now: ISO_DATETIME.optional(),
    })
    .optional(),
  /** The user's Sent Items in the same conversation, for threads they already answered. */
  sentItems: z
    .array(z.strictObject({ conversationId: z.string(), sentAt: ISO_DATETIME }))
    .optional(),
  labels: LabelsSchema,
  tags: z.array(z.string()).default([]),
});
export type Example = z.infer<typeof ExampleSchema>;

export class DatasetError extends Error {
  readonly line: number;

  constructor(line: number, detail: string) {
    super(`Line ${line}: ${detail}`);
    this.name = 'DatasetError';
    this.line = line;
  }
}

/** Parses one JSONL line. `line` is 1-based and only used in error messages. */
export function parseExampleLine(text: string, line: number): Example {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // JSON.parse messages quote the input, so don't pass them on.
    throw new DatasetError(line, 'invalid JSON');
  }
  const parsed = ExampleSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join('.') || '(root)';
    throw new DatasetError(line, `${path}: ${issue?.message ?? 'invalid example'}`);
  }
  return parsed.data;
}

/** Parses a whole JSONL file; blank lines are skipped and IDs must be unique. */
export function parseDataset(text: string): Example[] {
  const examples: Example[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    if (!raw.trim()) continue;
    const example = parseExampleLine(raw, index + 1);
    if (seen.has(example.id)) throw new DatasetError(index + 1, `duplicate id "${example.id}"`);
    seen.add(example.id);
    examples.push(example);
  }
  if (examples.length === 0) throw new DatasetError(1, 'dataset is empty');
  return examples;
}

export function contextFor(example: Example): TriageContext {
  return { ...DEFAULT_CONTEXT, ...example.context };
}
