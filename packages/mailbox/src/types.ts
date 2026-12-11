// MailboxProvider interface (listInbox, listSentSince, getProfile, getCategories,
// setCategories, ensureMasterCategories), shared by the demo and Graph providers.

import type { ProvisionCategoriesResponse } from '#contracts';
import type { ManagedCategory, MessageSummary, SentItem } from '#triage';

export interface MailboxProfile {
  /** The signed-in user's own address. */
  address: string;
}

export interface Person {
  name: string;
  address: string;
}

export type AttachmentKind = 'file' | 'item' | 'reference';

export interface AttachmentInfo {
  id: string;
  name: string;
  contentType: string;
  size: number;
  isInline: boolean;
  kind: AttachmentKind;
}

export interface FullMessage {
  id: string;
  subject: string;
  from: Person;
  to: Person[];
  cc: Person[];
  receivedAt: string;
  /** Plain text: Graph uniqueBody when it is non-empty, otherwise body. */
  body: string;
  attachments: AttachmentInfo[];
}

export type AttachmentResult =
  | { status: 'ok'; name: string; contentType: string; size: number; contentBase64: string }
  | { status: 'too_large' | 'unsupported'; name: string; contentType: string; size: number };

export interface ReplyDraft {
  id: string;
  webLink: string | null;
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
  /** The full message with plain-text body and attachment list, or null when missing. */
  getMessage(messageId: string): Promise<FullMessage | null>;
  /**
   * One attachment's content. Non-file kinds are 'unsupported' and anything over
   * `maxBytes` is 'too_large'; neither downloads the content. Null when missing.
   */
  getAttachment(
    messageId: string,
    attachmentId: string,
    maxBytes: number,
  ): Promise<AttachmentResult | null>;
  /** Saves a reply to the sender only in Drafts. Never sends. Null when the message is missing. */
  createReplyDraft(messageId: string, comment: string): Promise<ReplyDraft | null>;
  /** Creates any missing master categories with their colors. */
  ensureMasterCategories(
    categories: readonly ManagedCategory[],
  ): Promise<ProvisionCategoriesResponse>;
}
