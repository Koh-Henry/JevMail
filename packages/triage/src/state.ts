// Builds the minimized Jev state for one message: truncated subject and preview, sender
// name and relationship, recipient role, received and evaluation times. Never includes
// email addresses or message IDs.

import { isAutomatedSender, recipientRole, senderRelationship } from './signals.ts';
import type {
  MessageSummary,
  RecipientRole,
  SenderImportance,
  SenderRelationship,
  TriageContext,
} from './types.ts';

export const MAX_SUBJECT_LENGTH = 250;
export const MAX_PREVIEW_LENGTH = 255;
export const MAX_SENDER_NAME_LENGTH = 120;
/** Replaces any email address quoted in the subject or preview. */
export const REDACTED_ADDRESS = '[email]';

export interface JevState {
  email: {
    subject: string;
    preview: string;
    sender: {
      /** Null when the display name is missing or contains an email address. */
      name: string | null;
      relationship: SenderRelationship;
      automated: boolean;
    };
    recipientRole: RecipientRole;
    senderImportance: SenderImportance;
    hasAttachments: boolean;
    receivedAt: string;
  };
  evaluatedAt: string;
}

// C0 and C1 control characters, including tabs and line breaks.
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point.
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
const EMAIL_ADDRESS = /[^\s<>()[\]@,;:"]+@[^\s<>()[\]@,;:"]+\.[^\s<>()[\]@,;:"]+/g;

/** Truncates to `max` UTF-16 code units without splitting a surrogate pair. */
export function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** Replaces control characters, redacts email addresses, then truncates. */
function sanitize(text: string, max: number): string {
  const cleaned = text.replace(CONTROL_CHARS, ' ').replace(EMAIL_ADDRESS, REDACTED_ADDRESS);
  return truncateText(cleaned, max);
}

function displayName(name: string): string | null {
  const cleaned = name.replace(CONTROL_CHARS, ' ').trim();
  if (!cleaned || cleaned.includes('@')) return null;
  return truncateText(cleaned, MAX_SENDER_NAME_LENGTH);
}

export function buildJevState(message: MessageSummary, ctx: TriageContext): JevState {
  return {
    email: {
      subject: sanitize(message.subject, MAX_SUBJECT_LENGTH),
      preview: sanitize(message.bodyPreview, MAX_PREVIEW_LENGTH),
      sender: {
        name: displayName(message.from.name),
        relationship: senderRelationship(message, ctx),
        automated: isAutomatedSender(message.from.address),
      },
      recipientRole: recipientRole(message, ctx),
      senderImportance: message.senderImportance,
      hasAttachments: message.hasAttachments,
      receivedAt: message.receivedAt,
    },
    evaluatedAt: ctx.now,
  };
}
