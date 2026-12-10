// Builds the mailbox provider for one request's identity.

import type { MailboxProvider } from '#mailbox';
import type { Identity } from './plugins/auth.ts';

export type MailboxFactory = (identity: Identity) => MailboxProvider;
