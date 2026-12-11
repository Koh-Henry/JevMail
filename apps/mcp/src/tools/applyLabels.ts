import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ApplyLabelsInputSchema,
  type ApplyLabelsOutput,
  ApplyLabelsOutputSchema,
} from '#contracts';
import { categoriesFor } from '#triage';
import type { ServerDeps } from '../deps.ts';
import { toolFailure } from './errors.ts';

export function registerApplyLabels(server: McpServer, deps: ServerDeps): void {
  server.registerTool(
    'apply_labels',
    {
      title: 'Apply labels',
      description:
        "Sets JevMail's priority and reply-state categories on messages, keeping the user's own categories. Flags P1 messages when that setting is on; never clears a flag.",
      inputSchema: ApplyLabelsInputSchema.shape,
      outputSchema: ApplyLabelsOutputSchema.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ labels }) => {
      const results: ApplyLabelsOutput['results'] = [];
      try {
        const mailbox = await deps.mailbox();
        for (const { messageId, priority, replyState } of labels) {
          const current = await mailbox.getCategories(messageId);
          if (current === null) {
            results.push({ messageId, status: 'not_found' });
            continue;
          }
          const categories = categoriesFor(priority, replyState, current);
          const flagged = deps.settings.flagP1 && priority === 'P1';
          const ok = await mailbox.setCategories(messageId, categories, flagged);
          results.push(
            ok
              ? { messageId, status: 'applied', categories, flagged }
              : { messageId, status: 'not_found' },
          );
        }
        const applied = results.filter((r) => r.status === 'applied').length;
        const missing = results.length - applied;
        const text =
          `Labeled ${applied} of ${results.length} messages.` +
          (missing > 0 ? ` ${missing} were not found; they may have been moved or deleted.` : '');
        return { structuredContent: { results }, content: [{ type: 'text', text }] };
      } catch (error) {
        const failure = toolFailure(error, deps.log);
        const done = results.filter((r) => r.status === 'applied').length;
        if (done > 0) {
          failure.content.push({
            type: 'text',
            text: `Labeled ${done} of ${labels.length} messages before the error.`,
          });
        }
        return failure;
      }
    },
  );
}
