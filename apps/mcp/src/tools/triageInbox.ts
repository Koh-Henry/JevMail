import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  TriageInboxInputSchema,
  type TriageInboxOutput,
  TriageInboxOutputSchema,
} from '#contracts';
import type { ServerDeps } from '../deps.ts';
import { triageInbox } from '../triageInbox.ts';
import { UNTRUSTED_NOTICE, wrapUntrusted } from '../untrusted.ts';
import { toolFailure } from './errors.ts';

function firstLine(output: TriageInboxOutput, fallbackModel: string): string {
  const checked = `Checked ${output.checked} messages.`;
  if (output.rankedBy === 'jev') {
    const jev = `${checked} Ranked by Jev (${output.model ?? fallbackModel}).`;
    // Never let the headline claim Jev ranked a message that JevMail's rules ranked.
    const byRules = output.messages.filter((m) => m.rankedBy === 'rules').length;
    if (byRules === 0) return jev;
    return byRules === 1
      ? `${jev} 1 of them was ranked by JevMail's rules because Jev didn't answer; judge it from its preview.`
      : `${jev} ${byRules} of them were ranked by JevMail's rules because Jev didn't answer; judge those from their previews.`;
  }
  const because =
    output.rulesReason === 'key_rejected'
      ? 'because TypeSafe rejected the key'
      : output.rulesReason === 'jev_unavailable'
        ? "because Jev didn't respond"
        : 'because no TypeSafe key is set';
  return `${checked} Ranked by JevMail's rules ${because}. Judge each message's priority, and whether it needs a reply, from its preview.`;
}

export function registerTriageInbox(server: McpServer, deps: ServerDeps): void {
  server.registerTool(
    'triage_inbox',
    {
      title: 'Triage inbox',
      description:
        "Reads the latest Outlook Inbox messages and ranks them P1–P4. Messages Jev ranked carry a reply state and a suggested action (review, reply, task, read, none). Messages JevMail's rules ranked carry their preview instead, with no reply state or action: judge those from the preview. Changes nothing in the mailbox.",
      inputSchema: TriageInboxInputSchema.shape,
      outputSchema: TriageInboxOutputSchema.shape,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (input) => {
      try {
        await deps.refreshKey?.();
        const { output, keyRejected } = await triageInbox({
          mailbox: await deps.mailbox(),
          jev: deps.jev,
          limit: input.limit ?? deps.settings.scanLimit,
          vipSenders: deps.settings.vipSenders,
          personalAccount: async () => (await deps.account())?.accountType === 'personal',
          now: deps.clock(),
          concurrency: deps.jevConcurrency,
        });
        if (keyRejected) deps.keyState.rejected = true;
        const text = [
          firstLine(output, deps.model),
          UNTRUSTED_NOTICE,
          wrapUntrusted('inbox', JSON.stringify(output.messages, null, 2)),
        ].join('\n\n');
        return { structuredContent: output, content: [{ type: 'text', text }] };
      } catch (error) {
        return toolFailure(error, deps.log);
      }
    },
  );
}
