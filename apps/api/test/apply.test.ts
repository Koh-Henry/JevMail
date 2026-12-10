import { afterEach, describe, expect, it } from 'vitest';
import { ApiErrorSchema, ApplyResponseSchema } from '#contracts';
import { makeApp, type TestApp } from './helpers.ts';

let current: TestApp | undefined;
afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

async function setup() {
  current = await makeApp();
  return current;
}

const postApply = (t: TestApp, payload: object) =>
  t.app.inject({ method: 'POST', url: '/api/apply', payload });

describe('POST /api/apply', () => {
  it('keeps user categories and replaces old Jev categories', async () => {
    const t = await setup();
    await t.mailbox.setCategories(
      'demo-msg-02',
      ['Red category', 'Jev · P4 Low', 'Project X', 'Jev · Waiting on Others'],
      false,
    );
    const res = await postApply(t, {
      messageId: 'demo-msg-02',
      priority: 'P2',
      replyState: 'needs_reply',
    });
    expect(res.statusCode).toBe(200);
    const expected = ['Red category', 'Project X', 'Jev · P2 High', 'Jev · Needs Reply'];
    expect(ApplyResponseSchema.parse(res.json())).toEqual({ categories: expected, flagged: false });
    expect(await t.mailbox.getCategories('demo-msg-02')).toEqual(expected);
  });

  it('flags only P1 messages, and only when asked', async () => {
    const t = await setup();
    const apply = (messageId: string, priority: string, flag?: boolean) =>
      postApply(t, {
        messageId,
        priority,
        replyState: 'none',
        ...(flag === undefined ? {} : { flag }),
      });

    expect((await apply('demo-msg-01', 'P1', true)).json().flagged).toBe(true);
    expect(t.mailbox.isFlagged('demo-msg-01')).toBe(true);

    expect((await apply('demo-msg-03', 'P1')).json().flagged).toBe(false);
    expect((await apply('demo-msg-04', 'P2', true)).json().flagged).toBe(false);
    expect(t.mailbox.isFlagged('demo-msg-03')).toBe(false);
    expect(t.mailbox.isFlagged('demo-msg-04')).toBe(false);
  });

  it('never clears an existing flag', async () => {
    const t = await setup();
    await postApply(t, {
      messageId: 'demo-msg-01',
      priority: 'P1',
      replyState: 'none',
      flag: true,
    });
    await postApply(t, {
      messageId: 'demo-msg-01',
      priority: 'P3',
      replyState: 'none',
      flag: false,
    });
    expect(t.mailbox.isFlagged('demo-msg-01')).toBe(true);
  });

  it('answers an unknown message with 404 not_found', async () => {
    const t = await setup();
    const res = await postApply(t, { messageId: 'nope', priority: 'P1', replyState: 'none' });
    expect(res.statusCode).toBe(404);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('not_found');
  });

  it('rejects an invalid priority with 400 bad_request', async () => {
    const t = await setup();
    const res = await postApply(t, {
      messageId: 'demo-msg-01',
      priority: 'P0',
      replyState: 'none',
    });
    expect(res.statusCode).toBe(400);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('bad_request');
  });
});
