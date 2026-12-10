// Errors raised by mailbox providers. Hosts (the API, the MCP server) map them to their own
// transport-level failures; messages never carry mail content.

export type MailboxErrorCode = 'graph_error' | 'not_configured';

export class MailboxError extends Error {
  readonly code: MailboxErrorCode;

  constructor(code: MailboxErrorCode, message: string) {
    super(message);
    this.name = 'MailboxError';
    this.code = code;
  }
}
