import { describe, expect, it } from 'vitest';
import { buildJevState, JEV_QUESTIONS } from '#triage';
import { createTypeSafeJev, JEV_PROCESS_CAP, type SystemOneClient } from '../src/client.ts';
import { mockAnswers } from '../src/mock.ts';

const ctx = { userAddress: 'me@contoso.com', vipSenders: [], now: '2026-10-13T12:00:00.000Z' };
const state = buildJevState(
  {
    id: 'm1',
    conversationId: 'c1',
    subject: 'Subject',
    bodyPreview: 'Preview',
    from: { name: 'Alex', address: 'alex@contoso.com' },
    toRecipients: ['me@contoso.com'],
    ccRecipients: [],
    receivedAt: '2026-10-13T09:00:00Z',
    senderImportance: 'normal',
    hasAttachments: false,
    categories: [],
  },
  ctx,
);

const sdkResult = {
  model: 'jev-1.13.0',
  usage: { input_tokens: 700, output_tokens: 0 },
  answers: {
    urgency: { type: 'score', score: 2.4, confidence: 0.8, legend: {}, probabilities: {} },
    importance: { type: 'score', score: 1.1, confidence: 0.6, legend: {}, probabilities: {} },
    needs_reply: { type: 'noul', noul: 0.83 },
    review_requested: { type: 'noul', noul: 0.77 },
    email_type: { type: 'choice', choice: 'request', confidence: 0.9, probabilities: {} },
  },
};

describe('createTypeSafeJev', () => {
  it('sends the state with the question set and maps the answers', async () => {
    const requests: unknown[] = [];
    const client = {
      systemOne: async (request: unknown) => {
        requests.push(request);
        return sdkResult;
      },
    } as unknown as SystemOneClient;
    const jev = createTypeSafeJev({ apiKey: 'k', model: 'jev-1.13.0', client });

    expect(await jev.evaluate(state)).toEqual({
      model: 'jev-1.13.0',
      answers: {
        urgency: { score: 2.4, confidence: 0.8 },
        importance: { score: 1.1, confidence: 0.6 },
        needs_reply: { noul: 0.83 },
        review_requested: { noul: 0.77 },
        email_type: { choice: 'request', confidence: 0.9 },
      },
    });
    expect(requests).toEqual([{ state, questions: JEV_QUESTIONS }]);
  });

  it('passes the answering model through', async () => {
    const client = {
      systemOne: async () => ({ ...sdkResult, model: 'jev-1.14.0' }),
    } as unknown as SystemOneClient;
    const jev = createTypeSafeJev({ apiKey: 'k', model: 'jev-1.13.0', client });
    expect((await jev.evaluate(state)).model).toBe('jev-1.14.0');
  });

  it('propagates SDK errors', async () => {
    const client = {
      systemOne: async () => {
        throw new Error('529 overloaded');
      },
    } as unknown as SystemOneClient;
    const jev = createTypeSafeJev({ apiKey: 'k', model: 'jev-1.13.0', client });
    await expect(jev.evaluate(state)).rejects.toThrow('529');
  });

  it('caps Jev requests in flight across the process', async () => {
    let inFlight = 0;
    let peak = 0;
    const client = {
      systemOne: async () => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight--;
        return sdkResult;
      },
    } as unknown as SystemOneClient;
    // Two clients share the one process-wide cap.
    const a = createTypeSafeJev({ apiKey: 'k', model: 'm', client });
    const b = createTypeSafeJev({ apiKey: 'k', model: 'm', client });
    await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).evaluate(state)));
    expect(peak).toBe(JEV_PROCESS_CAP);
  });

  it('builds a real SDK client without calling it', () => {
    expect(() => createTypeSafeJev({ apiKey: 'k', model: 'jev-1.13.0' })).not.toThrow();
  });
});

describe('mockAnswers review_requested', () => {
  const stateFor = (subject: string) => ({ ...state, email: { ...state.email, subject } });

  it('is high when the subject asks for a review', () => {
    expect(mockAnswers(stateFor('Please review the Q4 deck')).review_requested.noul).toBe(0.9);
  });

  it('is low otherwise', () => {
    expect(mockAnswers(stateFor('Lunch on Friday')).review_requested.noul).toBe(0.05);
  });
});
