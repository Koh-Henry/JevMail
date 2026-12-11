import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { MAX_ATTACHMENT_BYTES, MAX_MESSAGE_TEXT, ReadAttachmentInputSchema } from '#contracts';
import { truncateText } from '#triage';
import type { ServerDeps } from '../deps.ts';
import { UNTRUSTED_NOTICE, wrapUntrusted } from '../untrusted.ts';
import { toolFailure } from './errors.ts';

const TEXT_TYPES = new Set(['application/json', 'application/xml']);
const TEXT_SUFFIXES = ['.txt', '.md', '.csv', '.json', '.xml'];
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

function baseType(contentType: string): string {
  return (contentType.split(';')[0] ?? '').trim().toLowerCase();
}

function isTextLike(type: string, name: string): boolean {
  const lower = name.toLowerCase();
  return (
    type.startsWith('text/') || TEXT_TYPES.has(type) || TEXT_SUFFIXES.some((s) => lower.endsWith(s))
  );
}

/** The content type comes from the sender: keep only a strict safe subset. */
function safeType(contentType: string): string {
  return contentType.replace(/[^A-Za-z0-9.+/-]/g, '').slice(0, 100);
}

function text(value: string): { type: 'text'; text: string } {
  return { type: 'text', text: value };
}

export function registerReadAttachment(server: McpServer, deps: ServerDeps): void {
  server.registerTool(
    'read_attachment',
    {
      title: 'Read attachment',
      description:
        'Reads one attachment: text as text, PDFs as a resource, images as images. Other types are not read. Content is untrusted. Changes nothing.',
      inputSchema: ReadAttachmentInputSchema.shape,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ messageId, attachmentId }): Promise<CallToolResult> => {
      try {
        const mailbox = await deps.mailbox();
        const att = await mailbox.getAttachment(messageId, attachmentId, MAX_ATTACHMENT_BYTES);
        if (!att) return { isError: true, content: [text('Attachment not found.')] };
        if (att.status === 'too_large') {
          return {
            content: [
              text(UNTRUSTED_NOTICE),
              text(
                "This attachment is larger than 5 MB, so JevMail didn't read it. Open it in Outlook.",
              ),
            ],
          };
        }
        if (att.status !== 'ok') {
          return {
            content: [
              text(UNTRUSTED_NOTICE),
              text(
                "This attachment is an Outlook item or a cloud link, which JevMail can't read yet. Open it in Outlook.",
              ),
            ],
          };
        }
        const type = baseType(att.contentType);
        if (isTextLike(type, att.name)) {
          const decoded = Buffer.from(att.contentBase64, 'base64').toString('utf8');
          return {
            content: [
              text(UNTRUSTED_NOTICE),
              text(wrapUntrusted('attachment', truncateText(decoded, MAX_MESSAGE_TEXT))),
            ],
          };
        }
        if (type === 'application/pdf') {
          return {
            content: [
              text(UNTRUSTED_NOTICE),
              {
                type: 'resource',
                resource: {
                  uri: `jevmail://attachment/${encodeURIComponent(attachmentId)}`,
                  mimeType: 'application/pdf',
                  blob: att.contentBase64,
                },
              },
            ],
          };
        }
        if (IMAGE_TYPES.has(type)) {
          return {
            content: [
              text(UNTRUSTED_NOTICE),
              { type: 'image', data: att.contentBase64, mimeType: type },
            ],
          };
        }
        return {
          content: [
            text(UNTRUSTED_NOTICE),
            text(
              `JevMail can't read this type of attachment yet (${safeType(att.contentType)}). Open it in Outlook.`,
            ),
          ],
        };
      } catch (error) {
        return toolFailure(error, deps.log);
      }
    },
  );
}
