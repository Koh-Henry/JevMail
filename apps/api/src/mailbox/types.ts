// MailboxProvider interface (listInbox, listSentSince, getProfile, getCategories,
// setCategories, ensureMasterCategories), shared by the demo and Graph providers.

import type { ProvisionCategoriesResponse } from '#contracts';
import type { ManagedCategory, MessageSummary, SentItem } from '#triage';
import type { Identity } from '../plugins/auth.ts';

export interface MailboxProfile {
  /** The signed-in user's own address. */
  address: string;
}

export interface MailboxProvider {
  getProfile(): Promise<MailboxProfile>;
  /** The latest Inbox messages, newest first. */
  listInbox(limit: number): Promise<MessageSummary[]>;
  /** Sent Items with sentAt at or after `isoTime`, newest first, at most `cap`. */
  listSentSince(isoTime: string, cap: number): Promise<SentItem[]>;
  /** The message's current categories, or null when it doesn't exist. */
  getCategories(messageId: string): Promise<string[] | null>;
  /**
   * Replaces the message's categories. Sets the follow-up flag when `flag` is true and
   * never clears one. Returns false when the message doesn't exist.
   */
  setCategories(messageId: string, categories: readonly string[], flag: boolean): Promise<boolean>;
  /** Creates any missing master categories with their colors. */
  ensureMasterCategories(
    categories: readonly ManagedCategory[],
  ): Promise<ProvisionCategoriesResponse>;
}

/** Builds the mailbox provider for one request's identity. */
export type MailboxFactory = (identity: Identity) => MailboxProvider;
