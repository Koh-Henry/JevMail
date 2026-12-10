import type { JevClient } from '#jev';
import type { MailboxProvider } from '#mailbox';
import type { AccountSummary } from './auth/microsoft.ts';
import type { Logger } from './log.ts';

export interface ServerDeps {
  demo: boolean;
  /** Memoized; the first Graph call may open Microsoft sign-in. */
  mailbox(): Promise<MailboxProvider>;
  /** Reads cached sign-in state only; never opens sign-in. */
  account(): Promise<AccountSummary | null>;
  jev: JevClient | null;
  keySource: 'env' | 'stored' | 'none' | 'demo';
  keyState: { rejected: boolean };
  model: string;
  settings: { vipSenders: readonly string[]; flagP1: boolean; scanLimit: number };
  ignoredSettings: readonly string[];
  clock: () => Date;
  log: Logger;
  jevConcurrency: number;
}
