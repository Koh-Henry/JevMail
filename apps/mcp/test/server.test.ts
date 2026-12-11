import { describe, expect, it, vi } from 'vitest';
import { StatusOutputSchema, TriageInboxOutputSchema } from '#contracts';
import { createMockJev, type JevClient } from '#jev';
import { createDemoMailbox, type MailboxProvider } from '#mailbox';
import { SignInError } from '../src/auth/microsoft.ts';
import { TRIAGE_ROUTINE } from '../src/routine.ts';
import { UNTRUSTED_NOTICE } from '../src/untrusted.ts';
import { connect, makeDeps, NOW } from './helpers.ts';

function textOf(result: unknown): string {
  const content = (result as { content: { type: string; text: string }[] }).content;
  return content.map((c) => c.text).join('\n');
}

describe('MCP server', () => {
  it('lists triage_inbox and jevmail_status', async () => {
    const client = await connect(makeDeps());
    const { tools } = await client.listTools();
    const triage = tools.find((t) => t.name === 'triage_inbox');
    expect(triage?.title).toBe('Triage inbox');
    expect(triage?.annotations?.readOnlyHint).toBe(true);
    expect(tools.some((t) => t.name === 'jevmail_status')).toBe(true);
  });

  it('triage_inbox returns structured output and wrapped text', async () => {
    const client = await connect(makeDeps());
    const result = await client.callTool({ name: 'triage_inbox', arguments: {} });
    const output = TriageInboxOutputSchema.parse(result.structuredContent);
    const text = textOf(result);
    expect(text).toContain(UNTRUSTED_NOTICE);
    expect(text).toContain('<untrusted-email-content kind="inbox">');
    expect(text.startsWith(`Checked ${output.checked} messages. Ranked by Jev (jev-mock).`)).toBe(
      true,
    );
  });

  describe('first line', () => {
    const unauthorized = Object.assign(new Error('unauthorized'), { status: 401 });
    const overloaded = Object.assign(new Error('overloaded'), { status: 529 });
    const mock = createMockJev();

    async function firstLineWith(jev: JevClient): Promise<string> {
      const client = await connect(makeDeps({ jev, keySource: 'env' }));
      const result = await client.callTool({ name: 'triage_inbox', arguments: {} });
      return textOf(result).split('\n\n')[0] as string;
    }

    /** Jev fails for the messages with these ids and answers the rest. */
    function failingFor(ids: readonly string[], error: Error): JevClient {
      return {
        evaluate: async (state) => {
          const inbox = await createDemoMailbox(NOW).listInbox(25);
          const ranked = inbox.find((m) => m.subject === state.email.subject);
          if (ranked && ids.includes(ranked.id)) throw error;
          return mock.evaluate(state);
        },
      };
    }

    it('says TypeSafe rejected the key', async () => {
      expect(await firstLineWith(failingFor(['demo-msg-01'], unauthorized))).toBe(
        "Checked 10 messages. Ranked by JevMail's rules because TypeSafe rejected the key. Judge each message's priority, and whether it needs a reply, from its preview.",
      );
    });

    it("says Jev didn't respond", async () => {
      const all = (await createDemoMailbox(NOW).listInbox(25)).map((m) => m.id);
      expect(await firstLineWith(failingFor(all, overloaded))).toBe(
        "Checked 10 messages. Ranked by JevMail's rules because Jev didn't respond. Judge each message's priority, and whether it needs a reply, from its preview.",
      );
    });

    it("says which messages JevMail's rules ranked in a Jev result", async () => {
      expect(await firstLineWith(failingFor(['demo-msg-03'], overloaded))).toBe(
        "Checked 10 messages. Ranked by Jev (jev-mock). 1 of them was ranked by JevMail's rules because Jev didn't answer; judge it from its preview.",
      );
      expect(await firstLineWith(failingFor(['demo-msg-03', 'demo-msg-05'], overloaded))).toBe(
        "Checked 10 messages. Ranked by Jev (jev-mock). 2 of them were ranked by JevMail's rules because Jev didn't answer; judge those from their previews.",
      );
    });

    it('stays plain when Jev ranked every message', async () => {
      expect(await firstLineWith(mock)).toBe('Checked 10 messages. Ranked by Jev (jev-mock).');
    });
  });

  it('decides a personal account after the first sign-in reaches the mailbox', async () => {
    // First use: nothing is cached until the mailbox call signs in, then the account is personal.
    const demo = createDemoMailbox(NOW);
    let signedIn = false;
    const mailbox: MailboxProvider = {
      ...demo,
      getProfile: async () => {
        await new Promise((r) => setTimeout(r, 5));
        signedIn = true;
        return demo.getProfile();
      },
    };
    const client = await connect(
      makeDeps({
        mailbox: async () => mailbox,
        account: async () =>
          signedIn ? { username: 'you@example.org', accountType: 'personal' } : null,
        jev: null,
        keySource: 'none',
      }),
    );
    const result = await client.callTool({ name: 'triage_inbox', arguments: {} });
    const output = TriageInboxOutputSchema.parse(result.structuredContent);
    expect(output.messages.length).toBeGreaterThan(0);
    expect(output.messages.some((m) => m.senderRelationship === 'internal')).toBe(false);
  });

  it('says rules ranked it when there is no key', async () => {
    const client = await connect(makeDeps({ jev: null, keySource: 'none' }));
    const result = await client.callTool({ name: 'triage_inbox', arguments: {} });
    expect(textOf(result).split('\n\n')[0]).toBe(
      "Checked 10 messages. Ranked by JevMail's rules because no TypeSafe key is set. Judge each message's priority, and whether it needs a reply, from its preview.",
    );
  });

  it('maps a sign-in failure to its message', async () => {
    const client = await connect(
      makeDeps({
        mailbox: async () => {
          throw new SignInError('no_browser');
        },
      }),
    );
    const result = await client.callTool({ name: 'triage_inbox', arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(new SignInError('no_browser').message);
  });

  it('passes a sign-in code message through unchanged', async () => {
    const message =
      'Microsoft sign-in is needed. To sign in, open https://microsoft.com/devicelogin and enter the code ABC123. Then ask again.';
    const client = await connect(
      makeDeps({
        mailbox: async () => {
          throw new SignInError('device_code', message);
        },
      }),
    );
    const result = await client.callTool({ name: 'triage_inbox', arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(message);
  });

  it('hides unexpected error details', async () => {
    const client = await connect(
      makeDeps({
        mailbox: async () => {
          throw new Error('secret@example.org token');
        },
      }),
    );
    const result = await client.callTool({ name: 'triage_inbox', arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('JevMail hit an unexpected error.');
  });

  it('status reports no_key without Jev', async () => {
    const client = await connect(makeDeps({ jev: null, keySource: 'none' }));
    const result = await client.callTool({ name: 'jevmail_status', arguments: {} });
    const status = StatusOutputSchema.parse(result.structuredContent);
    expect(status.ranking).toMatchObject({ mode: 'rules', reason: 'no_key', keySource: 'none' });
    expect(status.signedIn).toBe(true);
  });

  it('status reports key_rejected after a 401', async () => {
    const rejecting = {
      evaluate: async () => {
        throw Object.assign(new Error('unauthorized'), { status: 401 });
      },
    };
    const client = await connect(makeDeps({ jev: rejecting, keySource: 'env' }));
    await client.callTool({ name: 'triage_inbox', arguments: {} });
    const result = await client.callTool({ name: 'jevmail_status', arguments: {} });
    const status = StatusOutputSchema.parse(result.structuredContent);
    expect(status.ranking).toMatchObject({ mode: 'rules', reason: 'key_rejected' });
  });

  it('status and triage pick up a key stored while the server runs', async () => {
    const deps = makeDeps({ jev: null, keySource: 'none' });
    deps.refreshKey = vi.fn(async () => {
      deps.jev = createMockJev();
      deps.keySource = 'stored';
    });
    const client = await connect(deps);
    const statusResult = await client.callTool({ name: 'jevmail_status', arguments: {} });
    const status = StatusOutputSchema.parse(statusResult.structuredContent);
    expect(status.ranking).toMatchObject({ mode: 'jev', reason: null, keySource: 'stored' });
    const triage = await client.callTool({ name: 'triage_inbox', arguments: {} });
    expect(TriageInboxOutputSchema.parse(triage.structuredContent).rankedBy).toBe('jev');
    expect(deps.refreshKey).toHaveBeenCalledTimes(2);
  });

  it('status never calls mailbox()', async () => {
    const mailbox = vi.fn();
    const client = await connect(makeDeps({ mailbox }));
    await client.callTool({ name: 'jevmail_status', arguments: {} });
    expect(mailbox).not.toHaveBeenCalled();
  });

  it('has the assistant judge reply need for messages the rules ranked', () => {
    expect(TRIAGE_ROUTINE).toContain(
      "\n2. If JevMail's rules ranked a message, judge its priority, and whether it needs a reply, from its preview, and say that you did.\n",
    );
    expect(TRIAGE_ROUTINE).toContain(
      '\n5. For messages whose action is "reply", and messages ranked by JevMail\'s rules that you judged need a reply, P1 and P2 first: read the message, write a reply, show it to me, and save it with create_reply_draft once I agree. Remind me it is a draft that I send myself.\n',
    );
  });

  it('serves the routine prompt', async () => {
    const client = await connect(makeDeps());
    const prompt = await client.getPrompt({ name: 'triage_inbox_routine' });
    const content = prompt.messages[0]?.content;
    expect(content?.type === 'text' ? content.text : null).toBe(TRIAGE_ROUTINE);
  });
});
