import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { MailboxError } from '#mailbox';
import { SignInError } from '../auth/microsoft.ts';
import { type Logger, safeLabel } from '../log.ts';

function messageFor(error: unknown): string {
  if (error instanceof SignInError) return error.message;
  if (error instanceof MailboxError) {
    return error.code === 'not_configured'
      ? "Category setup isn't available here."
      : 'Microsoft Graph request failed. Try again in a moment.';
  }
  return 'JevMail hit an unexpected error.';
}

/** User-facing tool error. Never includes mail text, addresses or tokens. */
export function toolFailure(error: unknown, log: Logger): CallToolResult {
  const name = error instanceof Error ? error.name : 'unknown';
  log.event('error', 'tool.error', { errName: safeLabel(name) });
  return { isError: true, content: [{ type: 'text', text: messageFor(error) }] };
}
