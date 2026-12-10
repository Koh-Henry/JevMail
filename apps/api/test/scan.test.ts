import { afterEach, describe, expect, it } from 'vitest';
import { ApiErrorSchema, ScanResponseSchema } from '#contracts';
import type { JevState } from '#triage';
import type { JevClient } from '../src/jev/client.ts';
import { createMockJev } from '../src/jev/mock.ts';
import { createFixtures } from '../src/mailbox/fixtures.ts';
import { makeApp, NOW, type TestApp } from './helpers.ts';

let current: TestApp | undefined;
afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

async function setup(options: Parameters<typeof makeApp>[0] = {}) {
  current = await makeApp(options);
  return current;
}

const postScan = (t: TestApp, payload: unknown = {}) =>
  t.app.inject({ method: 'POST', url: '/api/scan', payload: payload as object });

describe('POST /api/scan', () => {
  it('returns a ranked ScanResponse', async () => {
    const t = await setup();
    const res = await postScan(t, { limit: 25 });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = ScanResponseSchema.parse(res.json());

    expect(body.checked).toBe(createFixtures(NOW).messages.length);
    expect(body.results).toHaveLength(body.checked);
    expect(body.errors).toEqual([]);
    expect(body.model).toBe('jev-mock');
    expect(body.questionSetVersion).toBe('v1');
    expect(body.scannedAt).toBe(NOW.toISOString());

    for (let i = 1; i < body.results.length; i++) {
      const [prev, next] = [body.results[i - 1], body.results[i]];
      expect(prev?.score).toBeGreaterThanOrEqual(next?.score ?? 0);
    }
    expect(body.results[0]?.priority).toBe('P1');
    const injection = body.results.find((r) => r.subject === 'Quick note about your account');
    expect(injection?.priority).toBe('P4');
  });

  it('uses SCAN_DEFAULT_LIMIT and respects the requested limit', async () => {
    const t = await setup({ env: { SCAN_DEFAULT_LIMIT: '4' } });
    expect(ScanResponseSchema.parse((await postScan(t)).json()).checked).toBe(4);
    expect(ScanResponseSchema.parse((await postScan(t, { limit: 2 })).json()).checked).toBe(2);
  });

  it('caps the limit at SCAN_MAX_LIMIT', async () => {
    const t = await setup({ env: { SCAN_DEFAULT_LIMIT: '3', SCAN_MAX_LIMIT: '5' } });
    expect(ScanResponseSchema.parse((await postScan(t, { limit: 20 })).json()).checked).toBe(5);
  });

  it('marks the already-answered thread waiting_on_others', async () => {
    const t = await setup();
    const body = ScanResponseSchema.parse((await postScan(t, { limit: 25 })).json());
    const answered = body.results.find((r) => r.messageId === 'demo-msg-07');
    expect(answered?.replyState).toBe('waiting_on_others');
    const open = body.results.find((r) => r.messageId === 'demo-msg-01');
    expect(open?.replyState).toBe('needs_reply');
  });

  it('applies VIP senders from the request', async () => {
    const t = await setup();
    const body = ScanResponseSchema.parse(
      (await postScan(t, { limit: 25, vipSenders: ['@Example.com'] })).json(),
    );
    const marco = body.results.find((r) => r.senderAddress === 'marco.silva@example.com');
    expect(marco?.senderRelationship).toBe('vip');
  });

  it('isolates a Jev failure to one message', async () => {
    const mock = createMockJev();
    const jev: JevClient = {
      evaluate: async (state) => {
        if (state.email.subject.startsWith('Sprint 42')) throw new Error('boom');
        return mock.evaluate(state);
      },
    };
    const t = await setup({ jev });
    const body = ScanResponseSchema.parse((await postScan(t, { limit: 25 })).json());
    expect(body.errors).toEqual([{ messageId: 'demo-msg-06', code: 'jev_unavailable' }]);
    expect(body.results).toHaveLength(body.checked - 1);
  });

  it('reports an unknown model when every Jev call fails', async () => {
    const t = await setup({ jev: { evaluate: () => Promise.reject(new Error('down')) } });
    const body = ScanResponseSchema.parse((await postScan(t, { limit: 3 })).json());
    expect(body.results).toEqual([]);
    expect(body.errors).toHaveLength(3);
    expect(body.model).toBe('unknown');
  });

  it('never sends Jev an email address, message ID or conversation ID', async () => {
    const seen: JevState[] = [];
    const mock = createMockJev();
    const t = await setup({
      jev: {
        evaluate: (state) => {
          seen.push(state);
          return mock.evaluate(state);
        },
      },
    });
    await postScan(t, { limit: 25 });
    const { messages, sentItems } = createFixtures(NOW);
    expect(seen).toHaveLength(messages.length);
    const json = JSON.stringify(seen);
    expect(json).not.toMatch(/[^\s"]+@[^\s"]+/);
    for (const m of messages) {
      expect(json).not.toContain(m.id);
      expect(json).not.toContain(m.conversationId);
    }
    for (const s of sentItems) expect(json).not.toContain(s.conversationId);
    expect(json).not.toContain('demo-');
  });

  it.each([[{ limit: 0 }], [{ limit: 'ten' }], [{ vipSenders: ['not an address'] }]])(
    'rejects an invalid body %j with 400 bad_request',
    async (payload) => {
      const t = await setup();
      const res = await postScan(t, payload);
      expect(res.statusCode).toBe(400);
      expect(ApiErrorSchema.parse(res.json()).error.code).toBe('bad_request');
    },
  );

  it('rejects malformed JSON with 400 bad_request', async () => {
    const t = await setup();
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/scan',
      headers: { 'content-type': 'application/json' },
      payload: '{"limit":',
    });
    expect(res.statusCode).toBe(400);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('bad_request');
  });

  it('accepts 200 VIP entries but rejects bodies over 64 KB', async () => {
    const t = await setup();
    const vipSenders = Array.from(
      { length: 200 },
      (_, i) => `${'a'.repeat(60)}${i}@${'b'.repeat(60)}.${'c'.repeat(60)}.example.com`,
    );
    expect((await postScan(t, { vipSenders })).statusCode).toBe(200);

    const res = await postScan(t, { padding: 'x'.repeat(70 * 1024) });
    expect(res.statusCode).toBe(413);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('bad_request');
  });

  it('answers a second scan inside the cooldown with 429 scan_cooldown', async () => {
    const t = await setup({ env: { SCAN_COOLDOWN_SECONDS: '15' } });
    expect((await postScan(t)).statusCode).toBe(200);
    const res = await postScan(t);
    expect(res.statusCode).toBe(429);
    expect(res.headers['retry-after']).toBe('15');
    expect(ApiErrorSchema.parse(res.json()).error).toEqual({
      code: 'scan_cooldown',
      message: expect.any(String),
      retryAfterSeconds: 15,
    });
  });
});
