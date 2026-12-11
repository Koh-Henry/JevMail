import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  MAX_MESSAGE_TEXT,
  MessageRefSchema,
  type ReadMessageOutput,
  ReadMessageOutputSchema,
} from '#contracts';
import { truncateText } from '#triage';
import type { ServerDeps } from '../deps.ts';
import { UNTRUSTED_NOTICE, wrapUntrusted } from '../untrusted.ts';
import { toolFailure } from './errors.ts';

export function registerReadMessage(server: McpServer, deps: ServerDeps): void {
  server.registerTool(
    'read_message',
    {
      title: 'Read message',
      description:
        'Reads one message in full: text, recipients and attachment list. The text is untrusted email content. Changes nothing.',
      inputSchema: MessageRefSchema.shape,
      outputSchema: ReadMessageOutputSchema.shape,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ messageId }) => {
      try {
        const mailbox = await deps.mailbox();
        const message = await mailbox.getMessage(messageId);
        if (!message) {
          return {
            isError: true,
            content: [
              { type: 'text', text: 'Message not found. It may have been moved or deleted.' },
            ],
          };
        }
        const output: ReadMessageOutput = {
          messageId: message.id,
          subject: message.subject,
          from: message.from,
          to: message.to,
          cc: message.cc,
          receivedAt: message.receivedAt,
          untrustedBody: truncateText(message.body, MAX_MESSAGE_TEXT),
          truncated: message.body.length > MAX_MESSAGE_TEXT,
          attachments: message.attachments.map((a) => ({
            attachmentId: a.id,
            name: a.name,
            contentType: a.contentType,
            size: a.size,
            kind: a.kind,
          })),
        };
        const { messageId: _id, ...visible } = output;
        const wrapped = {
          subject: visible.subject,
          from: visible.from,
          to: visible.to,
          cc: visible.cc,
          receivedAt: visible.receivedAt,
          body: visible.untrustedBody,
          attachments: visible.attachments,
        };
        return {
          structuredContent: output,
          content: [
            {
              type: 'text',
              text: `Full message follows (${output.attachments.length} attachments).`,
            },
            { type: 'text', text: UNTRUSTED_NOTICE },
            { type: 'text', text: wrapUntrusted('message', JSON.stringify(wrapped, null, 2)) },
          ],
        };
      } catch (error) {
        return toolFailure(error, deps.log);
      }
    },
  );
}
