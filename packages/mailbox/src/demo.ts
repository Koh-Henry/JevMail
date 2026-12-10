// In-memory MailboxProvider for DEMO_MODE, backed by fixtures.ts. Applied categories
// live only in process memory.

import type { MessageSummary } from '#triage';
import { createFixtures, DEMO_USER_ADDRESS } from './fixtures.ts';
import type { AttachmentInfo, MailboxProvider, Person } from './types.ts';

export interface DemoMailbox extends MailboxProvider {
  isFlagged(messageId: string): boolean;
  masterCategories(): string[];
  /** Reply drafts saved so far, oldest first. */
  drafts(): { messageId: string; comment: string }[];
}

const BUDGET_ATTACHMENT_TEXT =
  'Pilot budget revision (demo data)\nTravel: 4,000\nTooling: 6,500\nContingency: 1,500\n';

/** Demo attachments by message: the Pilot budget thread carries one text file. */
const DEMO_ATTACHMENTS: Record<string, { info: AttachmentInfo; text: string }[]> = {
  'demo-msg-07': [
    {
      info: {
        id: 'demo-att-07-1',
        name: 'budget-revision.txt',
        contentType: 'text/plain',
        size: Buffer.byteLength(BUDGET_ATTACHMENT_TEXT),
        isInline: false,
        kind: 'file',
      },
      text: BUDGET_ATTACHMENT_TEXT,
    },
  ],
};

const person = (name: string, address: string): Person => ({ name, address });

const newestFirst = (a: string, b: string) => Date.parse(b) - Date.parse(a);

export function createDemoMailbox(now: Date): DemoMailbox {
  const { messages, sentItems } = createFixtures(now);
  const byId = new Map<string, MessageSummary>(messages.map((m) => [m.id, m]));
  const flagged = new Set<string>();
  // Lower-cased name -> display name.
  const masters = new Map<string, string>();
  const drafts: { messageId: string; comment: string }[] = [];

  return {
    async getProfile() {
      return { address: DEMO_USER_ADDRESS };
    },

    async listInbox(limit) {
      return [...byId.values()]
        .sort((a, b) => newestFirst(a.receivedAt, b.receivedAt))
        .slice(0, limit)
        .map((m) => ({ ...m, categories: [...m.categories] }));
    },

    async listSentSince(isoTime, cap) {
      const since = Date.parse(isoTime);
      return sentItems
        .filter((item) => Date.parse(item.sentAt) >= since)
        .sort((a, b) => newestFirst(a.sentAt, b.sentAt))
        .slice(0, cap)
        .map((item) => ({ ...item }));
    },

    async getCategories(messageId) {
      const message = byId.get(messageId);
      return message ? [...message.categories] : null;
    },

    async setCategories(messageId, categories, flag) {
      const message = byId.get(messageId);
      if (!message) return false;
      byId.set(messageId, { ...message, categories: [...categories] });
      if (flag) flagged.add(messageId);
      return true;
    },

    async getMessage(messageId) {
      const m = byId.get(messageId);
      if (!m) return null;
      return {
        id: m.id,
        subject: m.subject,
        from: { ...m.from },
        to: m.toRecipients.map((a) => person('', a)),
        cc: m.ccRecipients.map((a) => person('', a)),
        receivedAt: m.receivedAt,
        body: `${m.bodyPreview} This is the rest of the synthetic demo message.`,
        attachments: (DEMO_ATTACHMENTS[m.id] ?? []).map((a) => ({ ...a.info })),
      };
    },

    async getAttachment(messageId, attachmentId, maxBytes) {
      const entry = (DEMO_ATTACHMENTS[messageId] ?? []).find((a) => a.info.id === attachmentId);
      if (!byId.has(messageId) || !entry) return null;
      const { name, contentType, size } = entry.info;
      if (size > maxBytes) return { status: 'too_large', name, contentType, size };
      return {
        status: 'ok',
        name,
        contentType,
        size,
        contentBase64: Buffer.from(entry.text, 'utf8').toString('base64'),
      };
    },

    async createReplyDraft(messageId, comment) {
      if (!byId.has(messageId)) return null;
      drafts.push({ messageId, comment });
      return { id: `demo-draft-${drafts.length}`, webLink: null };
    },

    async ensureMasterCategories(categories) {
      const created: string[] = [];
      const existing: string[] = [];
      // Same rules as Graph: names match case-insensitively and existing ones are untouched.
      for (const { displayName } of categories) {
        const key = displayName.toLowerCase();
        if (masters.has(key)) existing.push(displayName);
        else {
          masters.set(key, displayName);
          created.push(displayName);
        }
      }
      return { created, existing };
    },

    isFlagged(messageId) {
      return flagged.has(messageId);
    },

    drafts() {
      return drafts.map((d) => ({ ...d }));
    },

    masterCategories() {
      return [...masters.values()];
    },
  };
}
