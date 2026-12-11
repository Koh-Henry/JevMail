// Domain types: MessageSummary (input), JevAnswers, Decision, Priority (P1-P4), ReplyState.

export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const REPLY_STATES = ['needs_reply', 'waiting_on_others', 'none'] as const;
export type ReplyState = (typeof REPLY_STATES)[number];
export const EMAIL_TYPES = [
  'request',
  'task',
  'fyi',
  'notification',
  'marketing',
  'other',
] as const;
export type EmailType = (typeof EMAIL_TYPES)[number];
export const SENDER_RELATIONSHIPS = ['vip', 'internal', 'external'] as const;
export type SenderRelationship = (typeof SENDER_RELATIONSHIPS)[number];

export const SUGGESTED_ACTIONS = ['review', 'reply', 'task', 'read', 'none'] as const;
export type SuggestedAction = (typeof SUGGESTED_ACTIONS)[number];
export const RANKED_BY = ['jev', 'rules'] as const;
export type RankedBy = (typeof RANKED_BY)[number];

export type SenderImportance = 'low' | 'normal' | 'high';
export type RecipientRole = 'to' | 'cc' | 'other';

export interface EmailAddress {
  name: string;
  address: string;
}

/** The normalized message the API builds from a Graph message. */
export interface MessageSummary {
  id: string;
  conversationId: string;
  subject: string;
  bodyPreview: string;
  from: EmailAddress;
  /** Recipient addresses only. */
  toRecipients: readonly string[];
  ccRecipients: readonly string[];
  /** ISO 8601. */
  receivedAt: string;
  senderImportance: SenderImportance;
  hasAttachments: boolean;
  categories: readonly string[];
}

/** A message from the user's Sent Items, used for reply detection. */
export interface SentItem {
  conversationId: string;
  /** ISO 8601. */
  sentAt: string;
}

export interface TriageContext {
  /** The signed-in user's own address. */
  userAddress: string;
  /** Full addresses ("ceo@contoso.com") or whole domains ("@contoso.com"). */
  vipSenders: readonly string[];
  /** ISO 8601 evaluation time; the triage logic never reads the clock. */
  now: string;
  /** Consumer mailbox (e.g. outlook.com): everyone shares a domain, so nobody is internal. */
  personalAccount?: boolean;
}

export interface JevScoreAnswer {
  score: number;
  confidence: number;
}

export interface JevAnswers {
  urgency: JevScoreAnswer;
  importance: JevScoreAnswer;
  needs_reply: { noul: number };
  review_requested: { noul: number };
  email_type: { choice: string; confidence: number };
}

/** Each input to the composite score, normalized to 0–1. */
export interface ScoreComponents {
  urgency: number;
  importance: number;
  needsReply: number;
  sender: number;
}

export interface Decision {
  messageId: string;
  /** ISO 8601, carried over from the message so decisions can be ranked on their own. */
  receivedAt: string;
  priority: Priority;
  /** 0–100. */
  score: number;
  replyState: ReplyState;
  emailType: EmailType;
  senderRelationship: SenderRelationship;
  /** "Review suggested": Jev was unsure about this message. */
  review: boolean;
  /** 0–1, the lower of the urgency and importance confidences. */
  confidence: number;
  /** 0–1, Jev's needs_reply answer. */
  replyProbability: number;
  /** 0–1, Jev's review_requested answer. */
  reviewProbability: number;
  components: ScoreComponents;
}

/** The deterministic, rules-only counterpart of Decision, used when no Jev key is set. */
export interface RulesDecision {
  messageId: string;
  receivedAt: string;
  priority: Priority;
  /** 0–100, same bands as Jev scores. */
  score: number;
  senderRelationship: SenderRelationship;
  recipientRole: RecipientRole;
  automated: boolean;
  /** The user sent something in this conversation after the message arrived. */
  replied: boolean;
}
