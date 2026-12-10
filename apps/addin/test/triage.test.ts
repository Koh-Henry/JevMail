import { describe, expect, it } from 'vitest';
import type { ScanResponse, TriageResult } from '#contracts';
import { ApiClientError } from '../src/api/client.ts';
import {
  countByFilter,
  filterResults,
  INITIAL_TRIAGE_STATE,
  triageReducer,
} from '../src/features/triage/useTriage.ts';

function result(overrides: Partial<TriageResult>): TriageResult {
  return {
    messageId: 'id',
    subject: 'Subject',
    senderName: 'Sender',
    senderAddress: 'sender@contoso.com',
    receivedAt: '2026-10-13T09:00:00Z',
    preview: 'Preview',
    categories: [],
    priority: 'P3',
    score: 50,
    replyState: 'none',
    emailType: 'fyi',
    senderRelationship: 'internal',
    review: false,
    confidence: 0.8,
    replyProbability: 0.2,
    ...overrides,
  };
}

const results = [
  result({ messageId: 'a', priority: 'P1', replyState: 'needs_reply' }),
  result({ messageId: 'b', priority: 'P1', review: true }),
  result({ messageId: 'c', priority: 'P2', replyState: 'waiting_on_others' }),
  result({ messageId: 'd', priority: 'P4', replyState: 'needs_reply', review: true }),
];

const ids = (items: TriageResult[]) => items.map((item) => item.messageId);

describe('filterResults', () => {
  it('keeps order and selects by filter', () => {
    expect(ids(filterResults(results, 'all'))).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(filterResults(results, 'critical'))).toEqual(['a', 'b']);
    expect(ids(filterResults(results, 'needs_reply'))).toEqual(['a', 'd']);
    expect(ids(filterResults(results, 'waiting_on_others'))).toEqual(['c']);
    expect(ids(filterResults(results, 'review'))).toEqual(['b', 'd']);
  });

  it('returns an empty list when nothing matches', () => {
    expect(filterResults([results[2] as TriageResult], 'critical')).toEqual([]);
  });
});

describe('countByFilter', () => {
  it('counts every filter', () => {
    expect(countByFilter(results)).toEqual({
      all: 4,
      critical: 2,
      needs_reply: 2,
      waiting_on_others: 1,
      review: 2,
    });
  });

  it('counts zero for no results', () => {
    expect(countByFilter([])).toEqual({
      all: 0,
      critical: 0,
      needs_reply: 0,
      waiting_on_others: 0,
      review: 0,
    });
  });
});

describe('triageReducer', () => {
  const response: ScanResponse = {
    results,
    errors: [{ messageId: 'e', code: 'jev_unavailable' }],
    checked: 5,
    model: 'jev-1.13.0',
    questionSetVersion: 'v1',
    scannedAt: '2026-10-13T09:05:00Z',
  };
  const ready = triageReducer(INITIAL_TRIAGE_STATE, { type: 'scan_succeeded', response });

  it('stores scan results and a summary', () => {
    expect(ready.status).toBe('ready');
    expect(ready.results).toHaveLength(4);
    expect(ready.summary).toMatchObject({ checked: 5, failed: 1, model: 'jev-1.13.0' });
  });

  it('keeps earlier results when a rescan fails', () => {
    const error = new ApiClientError('scan_cooldown', 'Wait', { retryAfterSeconds: 20 });
    const failed = triageReducer(ready, { type: 'scan_failed', error });
    expect(failed.status).toBe('error');
    expect(failed.error).toBe(error);
    expect(failed.results).toBe(ready.results);
  });

  it('updates priority and categories after an apply', () => {
    const applying = triageReducer(ready, { type: 'apply_started', messageId: 'c' });
    expect(applying.applyStatus.c).toEqual({ status: 'applying' });
    const applied = triageReducer(applying, {
      type: 'apply_succeeded',
      messageId: 'c',
      priority: 'P1',
      categories: ['Mine', 'Jev · P1 Critical'],
    });
    expect(applied.applyStatus.c).toEqual({ status: 'applied' });
    expect(applied.results.find((item) => item.messageId === 'c')).toMatchObject({
      priority: 'P1',
      categories: ['Mine', 'Jev · P1 Critical'],
    });
    expect(countByFilter(applied.results).critical).toBe(3);
  });

  it('ignores apply updates for messages no longer in the results', () => {
    const next = triageReducer(ready, { type: 'apply_started', messageId: 'gone' });
    expect(next).toBe(ready);
  });
});
