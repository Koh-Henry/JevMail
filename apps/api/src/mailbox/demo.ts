// In-memory MailboxProvider for DEMO_MODE, backed by fixtures.ts. Applied categories
// live only in process memory.

import type { MessageSummary } from '#triage';
import { createFixtures, DEMO_USER_ADDRESS } from './fixtures.ts';
import type { MailboxProvider } from './types.ts';

export interface DemoMailbox extends MailboxProvider {
  isFlagged(messageId: string): boolean;
  masterCategories(): string[];
}

const newestFirst = (a: string, b: string) => Date.parse(b) - Date.parse(a);

export function createDemoMailbox(now: Date): DemoMailbox {
  const { messages, sentItems } = createFixtures(now);
  const byId = new Map<string, MessageSummary>(messages.map((m) => [m.id, m]));
  const flagged = new Set<string>();
  // Lower-cased name -> display name.
  const masters = new Map<string, string>();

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

    masterCategories() {
      return [...masters.values()];
    },
  };
}
