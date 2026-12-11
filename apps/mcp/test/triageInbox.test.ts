import { describe, expect, it } from 'vitest';
import { TriageInboxOutputSchema } from '#contracts';
import { createMockJev } from '#jev';
import { createDemoMailbox } from '#mailbox';
import { isKeyRejected, triageInbox } from '../src/triageInbox.ts';

const NOW = new Date('2026-10-13T12:00:00.000Z');
const base = {
  limit: 10,
  vipSenders: [],
  personalAccount: async () => false,
  now: NOW,
  concurrency: 4,
};
const unauthorized = Object.assign(new Error('unauthorized'), { status: 401 });
const overloaded = Object.assign(new Error('overloaded'), { status: 529 });

describe('isKeyRejected', () => {
  it('matches only status 401', () => {
    expect(isKeyRejected(unauthorized)).toBe(true);
    expect(isKeyRejected(overloaded)).toBe(false);
    expect(isKeyRejected(null)).toBe(false);
    expect(isKeyRejected('401')).toBe(false);
  });
});

describe('triageInbox', () => {
  it('ranks by rules without a Jev client', async () => {
    const { output, keyRejected } = await triageInbox({
      ...base,
      mailbox: createDemoMailbox(NOW),
      jev: null,
    });
    expect(TriageInboxOutputSchema.parse(output)).toEqual(output);
    expect(keyRejected).toBe(false);
    expect(output.rankedBy).toBe('rules');
    expect(output.rulesReason).toBe('no_key');
    expect(output.model).toBeNull();
    expect(output.checked).toBe(output.messages.length);
    expect(output.messages.length).toBeGreaterThan(0);
    for (const m of output.messages) {
      expect(m.rankedBy).toBe('rules');
      expect(m.preview).toBeDefined();
      expect(m.action).toBeNull();
      expect(m.jevUnsure).toBe(false);
      expect(m.replyState).toBeNull();
    }
  });

  it('ranks with Jev and omits previews', async () => {
    const { output } = await triageInbox({
      ...base,
      mailbox: createDemoMailbox(NOW),
      jev: createMockJev(),
    });
    expect(TriageInboxOutputSchema.parse(output)).toEqual(output);
    expect(output.rankedBy).toBe('jev');
    expect(output.rulesReason).toBeNull();
    expect(output.model).toBe('jev-mock');
    const order = ['P1', 'P2', 'P3', 'P4'];
    let last = 0;
    for (const m of output.messages) {
      expect(m.rankedBy).toBe('jev');
      expect('preview' in m).toBe(false);
      expect(m.action).not.toBeNull();
      expect(m.replyState).not.toBeNull();
      expect(m.labels.every((l) => l.startsWith('Jev'))).toBe(true);
      const idx = order.indexOf(m.priority);
      expect(idx).toBeGreaterThanOrEqual(last);
      last = idx;
    }
  });

  it('falls back to rules for every message when the key is rejected', async () => {
    const { output, keyRejected } = await triageInbox({
      ...base,
      mailbox: createDemoMailbox(NOW),
      jev: {
        evaluate: async () => {
          throw unauthorized;
        },
      },
    });
    expect(TriageInboxOutputSchema.parse(output)).toEqual(output);
    expect(keyRejected).toBe(true);
    expect(output.rankedBy).toBe('rules');
    expect(output.rulesReason).toBe('key_rejected');
    expect(output.model).toBeNull();
    expect(output.messages.every((m) => m.rankedBy === 'rules' && m.preview !== undefined)).toBe(
      true,
    );
  });

  it('discards partial Jev results when one message rejects the key', async () => {
    const mailbox = createDemoMailbox(NOW);
    const subject = (await mailbox.listInbox(10))[0]?.subject;
    const mock = createMockJev();
    const { output, keyRejected } = await triageInbox({
      ...base,
      mailbox,
      jev: {
        evaluate: async (state) => {
          if (state.email.subject === subject) throw unauthorized;
          return mock.evaluate(state);
        },
      },
    });
    expect(keyRejected).toBe(true);
    expect(output.rankedBy).toBe('rules');
    expect(output.messages.every((m) => m.rankedBy === 'rules')).toBe(true);
  });

  it('falls back per message when Jev fails for one message', async () => {
    const mailbox = createDemoMailbox(NOW);
    const inbox = await mailbox.listInbox(10);
    const target = inbox.find((m) => m.id === 'demo-msg-03');
    expect(target).toBeDefined();
    const mock = createMockJev();
    const { output, keyRejected } = await triageInbox({
      ...base,
      mailbox,
      jev: {
        evaluate: async (state) => {
          if (state.email.subject === target?.subject) throw overloaded;
          return mock.evaluate(state);
        },
      },
    });
    expect(TriageInboxOutputSchema.parse(output)).toEqual(output);
    expect(keyRejected).toBe(false);
    expect(output.rankedBy).toBe('jev');
    expect(output.model).toBe('jev-mock');
    for (const m of output.messages) {
      if (m.messageId === 'demo-msg-03') {
        expect(m.rankedBy).toBe('rules');
        expect(m.preview).toBeDefined();
        expect(m.action).toBeNull();
        expect(m.replyState).toBeNull();
      } else {
        expect(m.rankedBy).toBe('jev');
        expect('preview' in m).toBe(false);
      }
    }
  });

  it('reports rules when Jev answers no message and no key was rejected', async () => {
    const { output, keyRejected } = await triageInbox({
      ...base,
      mailbox: createDemoMailbox(NOW),
      jev: {
        evaluate: async () => {
          throw overloaded;
        },
      },
    });
    expect(TriageInboxOutputSchema.parse(output)).toEqual(output);
    expect(keyRejected).toBe(false);
    expect(output.rankedBy).toBe('rules');
    expect(output.rulesReason).toBe('jev_unavailable');
    expect(output.model).toBeNull();
    expect(output.messages.length).toBeGreaterThan(0);
    for (const m of output.messages) {
      expect(m.rankedBy).toBe('rules');
      expect(m.preview).toBeDefined();
      expect(m.action).toBeNull();
      expect(m.jevUnsure).toBe(false);
      expect(m.replyState).toBeNull();
    }
  });

  it('asks whether the account is personal only after the mailbox answered', async () => {
    const demo = createDemoMailbox(NOW);
    const order: string[] = [];
    await triageInbox({
      ...base,
      mailbox: {
        ...demo,
        getProfile: async () => {
          order.push('profile');
          return demo.getProfile();
        },
      },
      jev: null,
      personalAccount: async () => {
        order.push('account');
        return false;
      },
    });
    expect(order).toEqual(['profile', 'account']);
  });

  it('never marks anyone internal on a personal account', async () => {
    for (const jev of [null, createMockJev()]) {
      const { output } = await triageInbox({
        ...base,
        personalAccount: async () => true,
        mailbox: createDemoMailbox(NOW),
        jev,
      });
      expect(output.messages.some((m) => m.senderRelationship === 'internal')).toBe(false);
    }
  });
});
