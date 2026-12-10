// Mailbox providers (Microsoft Graph and demo) shared by the API and the MCP server.

export { createDemoMailbox, type DemoMailbox } from './demo.ts';
export { MailboxError, type MailboxErrorCode } from './errors.ts';
export { createFixtures, DEMO_USER_ADDRESS } from './fixtures.ts';
export { createGraphMailbox, type GraphMessage } from './graph.ts';
export {
  createGraphClient,
  GRAPH_BASE,
  type GraphClient,
  type GraphClientOptions,
  resolveGraphUrl,
} from './graphClient.ts';
export type {
  AttachmentInfo,
  AttachmentKind,
  AttachmentResult,
  FullMessage,
  MailboxProfile,
  MailboxProvider,
  Person,
  ReplyDraft,
} from './types.ts';
