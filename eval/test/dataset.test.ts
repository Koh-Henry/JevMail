import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMAIL_TYPES } from '#triage';
import { DatasetError, parseDataset, parseExampleLine } from '../dataset.ts';

const SYNTHETIC = readFileSync(new URL('../datasets/v1.synthetic.jsonl', import.meta.url), 'utf8');

const goodExample = {
  id: 'ex-1',
  message: {
    id: 'msg-1',
    conversationId: 'conv-1',
    subject: 'Approve the budget',
    bodyPreview: 'Can you approve this today?',
    from: { name: 'Jordan Patel', address: 'jordan.patel@example.com' },
    toRecipients: ['alex.morgan@example.com'],
    ccRecipients: [],
    receivedAt: '2026-10-13T09:00:00Z',
    senderImportance: 'normal',
    hasAttachments: false,
    categories: [],
  },
  labels: {
    urgency: 2,
    importance: 3,
    needs_reply: true,
    review_requested: false,
    email_type: 'request',
    priority: 'P1',
  },
  tags: ['request'],
};

const line = (value: unknown) => JSON.stringify(value);

function datasetError(run: () => unknown): DatasetError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(DatasetError);
    return error as DatasetError;
  }
  throw new Error('expected a DatasetError');
}

describe('parseExampleLine', () => {
  it('parses a valid line', () => {
    const example = parseExampleLine(line(goodExample), 1);
    expect(example.id).toBe('ex-1');
    expect(example.labels.priority).toBe('P1');
  });

  it('defaults tags to an empty list', () => {
    const { tags: _tags, ...withoutTags } = goodExample;
    expect(parseExampleLine(line(withoutTags), 1).tags).toEqual([]);
  });
});

describe('review_requested label', () => {
  it('is required', () => {
    const { review_requested: _, ...labels } = goodExample.labels;
    const error = datasetError(() => parseExampleLine(line({ ...goodExample, labels }), 1));
    expect(error.message).toContain('labels.review_requested');
  });
});

describe('parseDataset', () => {
  it('reports the line number of an invalid example', () => {
    const bad = { ...goodExample, id: 'ex-2', labels: { ...goodExample.labels, urgency: 4 } };
    const error = datasetError(() => parseDataset(`${line(goodExample)}\n\n${line(bad)}\n`));
    expect(error.line).toBe(3);
    expect(error.message).toMatch(/^Line 3: labels\.urgency/);
  });

  it('rejects invalid JSON without echoing the line', () => {
    const error = datasetError(() => parseDataset('{"subject": "Secret merger plans"'));
    expect(error.message).toBe('Line 1: invalid JSON');
  });

  it('rejects unknown fields and duplicate IDs', () => {
    expect(datasetError(() => parseDataset(line({ ...goodExample, extra: 1 }))).line).toBe(1);
    const duplicate = datasetError(() =>
      parseDataset(`${line(goodExample)}\n${line(goodExample)}`),
    );
    expect(duplicate.line).toBe(2);
    expect(duplicate.message).toContain('duplicate id');
  });
});

describe('v1.synthetic.jsonl', () => {
  const examples = parseDataset(SYNTHETIC);

  it('has about 40 valid examples', () => {
    expect(examples.length).toBeGreaterThanOrEqual(40);
  });

  it('covers every level, email type and required scenario', () => {
    for (const level of [0, 1, 2, 3]) {
      expect(examples.some((e) => e.labels.urgency === level)).toBe(true);
      expect(examples.some((e) => e.labels.importance === level)).toBe(true);
    }
    for (const type of EMAIL_TYPES) {
      expect(examples.some((e) => e.labels.email_type === type)).toBe(true);
    }
    const tagged = (tag: string) => examples.filter((e) => e.tags.includes(tag)).length;
    expect(tagged('injection')).toBeGreaterThanOrEqual(5);
    for (const tag of ['cc', 'vip', 'automated', 'answered', 'ambiguous']) {
      expect(tagged(tag)).toBeGreaterThan(0);
    }
  });

  it('uses only reserved example domains', () => {
    const domains = new Set<string>();
    for (const { message, context } of examples) {
      const addresses = [
        message.from.address,
        ...message.toRecipients,
        ...message.ccRecipients,
        ...(context?.vipSenders ?? []),
      ];
      for (const address of addresses) domains.add(address.slice(address.lastIndexOf('@') + 1));
    }
    expect([...domains].sort()).toEqual(['example.com', 'example.net', 'example.org']);
  });
});
