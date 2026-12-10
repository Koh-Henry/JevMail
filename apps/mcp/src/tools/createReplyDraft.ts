import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CreateReplyDraftInputSchema, CreateReplyDraftOutputSchema } from '#contracts';
import type { ServerDeps } from '../deps.ts';
import { toolFailure } from './errors.ts';

export function registerCreateReplyDraft(server: McpServer, deps: ServerDeps): void {
  server.registerTool(
    'create_reply_draft',
    {
      title: 'Save reply as draft',
      description:
        "Saves a reply to the sender in the user's Outlook Drafts folder. No recipients can be set and nothing is sent; the user reviews and sends it themselves.",
      inputSchema: CreateReplyDraftInputSchema,
      outputSchema: CreateReplyDraftOutputSchema.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ messageId, body }) => {
      try {
        const mailbox = await deps.mailbox();
        const draft = await mailbox.createReplyDraft(messageId, body);
        if (!draft) {
          return {
            isError: true,
            content: [
              { type: 'text', text: 'Message not found. It may have been moved or deleted.' },
            ],
          };
        }
        const text = `Saved a reply draft in your Outlook Drafts folder. Open it to review and send it yourself.${draft.webLink ? ` ${draft.webLink}` : ''}`;
        return {
          structuredContent: { draftId: draft.id, webLink: draft.webLink },
          content: [{ type: 'text', text }],
        };
      } catch (error) {
        return toolFailure(error, deps.log);
      }
    },
  );
}
