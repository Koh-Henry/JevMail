// Microsoft Graph MailboxProvider: latest Inbox page, Sent Items since the oldest scanned
// message (paged, capped), category PATCH on the message, and master-category
// provisioning with a separate MailboxSettings.ReadWrite token.

import type { MessageSummary, SenderImportance, SentItem } from '#triage';
import { AppError } from '../lib/errors.ts';
import type { GraphClient } from './graphClient.ts';
import type { MailboxProvider } from './types.ts';

interface GraphEmailAddress {
  emailAddress?: { name?: string | null; address?: string | null } | null;
}

export interface GraphMessage {
  id: string;
  conversationId?: string | null;
  subject?: string | null;
  bodyPreview?: string | null;
  from?: GraphEmailAddress | null;
  toRecipients?: GraphEmailAddress[] | null;
  ccRecipients?: GraphEmailAddress[] | null;
  receivedDateTime: string;
  importance?: string | null;
  hasAttachments?: boolean | null;
  categories?: string[] | null;
}

interface GraphPage<T> {
  value: T[];
  '@odata.nextLink'?: string;
}

export const INBOX_SELECT = [
  'id',
  'conversationId',
  'subject',
  'bodyPreview',
  'from',
  'toRecipients',
  'ccRecipients',
  'receivedDateTime',
  'importance',
  'hasAttachments',
  'categories',
].join(',');

/** Page size for Sent Items. */
export const SENT_PAGE_SIZE = 50;

/** Builds an OData query string, keeping the `$` in parameter names literal. */
export function odataQuery(params: Record<string, string | number>): string {
  return Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&');
}

const messagePath = (id: string) => `/me/messages/${encodeURIComponent(id)}`;

const addresses = (list: GraphEmailAddress[] | null | undefined): string[] =>
  (list ?? []).map((r) => r.emailAddress?.address ?? '').filter(Boolean);

function importanceOf(value: string | null | undefined): SenderImportance {
  const lower = value?.toLowerCase();
  return lower === 'low' || lower === 'high' ? lower : 'normal';
}

export function toMessageSummary(m: GraphMessage): MessageSummary {
  return {
    id: m.id,
    conversationId: m.conversationId ?? '',
    subject: m.subject ?? '',
    bodyPreview: m.bodyPreview ?? '',
    from: {
      name: m.from?.emailAddress?.name ?? '',
      address: m.from?.emailAddress?.address ?? '',
    },
    toRecipients: addresses(m.toRecipients),
    ccRecipients: addresses(m.ccRecipients),
    receivedAt: m.receivedDateTime,
    senderImportance: importanceOf(m.importance),
    hasAttachments: m.hasAttachments ?? false,
    categories: m.categories ?? [],
  };
}

const graphError = () => new AppError('graph_error', 502, 'Microsoft Graph request failed');

async function required<T>(result: Promise<T | null>): Promise<T> {
  const value = await result;
  if (value === null) throw graphError();
  return value;
}

export const MASTER_CATEGORIES_PATH = '/me/outlook/masterCategories';
/** Guards against a nextLink loop; a mailbox has far fewer categories than this allows. */
const MAX_CATEGORY_PAGES = 20;

/**
 * `client` carries the Mail.ReadWrite + User.Read token. `settingsClient` carries the
 * MailboxSettings.ReadWrite token and is only used by ensureMasterCategories; its token
 * is requested on first use.
 */
export function createGraphMailbox(
  client: GraphClient,
  settingsClient?: GraphClient,
): MailboxProvider {
  return {
    async getProfile() {
      const me = await required(
        client.get<{ mail?: string | null; userPrincipalName?: string | null }>(
          `/me?${odataQuery({ $select: 'mail,userPrincipalName' })}`,
        ),
      );
      return { address: me.mail || me.userPrincipalName || '' };
    },

    async listInbox(limit) {
      const page = await required(
        client.get<GraphPage<GraphMessage>>(
          `/me/mailFolders/inbox/messages?${odataQuery({
            $select: INBOX_SELECT,
            $orderby: 'receivedDateTime desc',
            $top: limit,
          })}`,
        ),
      );
      return page.value.slice(0, limit).map(toMessageSummary);
    },

    async listSentSince(isoTime, cap) {
      // Re-serialize so only a well-formed timestamp reaches the $filter expression.
      const since = new Date(isoTime);
      if (Number.isNaN(since.getTime())) throw graphError();
      const items: SentItem[] = [];
      let next: string | undefined = `/me/mailFolders/sentitems/messages?${odataQuery({
        $select: 'conversationId,sentDateTime',
        $filter: `sentDateTime ge ${since.toISOString()}`,
        $orderby: 'sentDateTime desc',
        $top: Math.min(cap, SENT_PAGE_SIZE),
      })}`;
      while (next && items.length < cap) {
        const page: GraphPage<{ conversationId?: string | null; sentDateTime?: string | null }> =
          await required(client.get(next));
        for (const m of page.value) {
          if (m.conversationId && m.sentDateTime) {
            items.push({ conversationId: m.conversationId, sentAt: m.sentDateTime });
          }
        }
        next = page['@odata.nextLink'];
      }
      return items.slice(0, cap);
    },

    async getCategories(messageId) {
      const message = await client.get<{ categories?: string[] | null }>(
        `${messagePath(messageId)}?${odataQuery({ $select: 'categories' })}`,
      );
      return message ? [...(message.categories ?? [])] : null;
    },

    async setCategories(messageId, categories, flag) {
      const body: Record<string, unknown> = { categories: [...categories] };
      if (flag) body.flag = { flagStatus: 'flagged' };
      return client.patch(messagePath(messageId), body);
    },

    async ensureMasterCategories(categories) {
      if (!settingsClient) {
        throw new AppError('internal_error', 501, 'Category provisioning is not configured');
      }
      const present = new Set<string>();
      let next: string | undefined = MASTER_CATEGORIES_PATH;
      for (let page = 0; next; page++) {
        if (page >= MAX_CATEGORY_PAGES) throw graphError();
        const result: GraphPage<{ displayName?: string | null }> = await required(
          settingsClient.get(next),
        );
        for (const c of result.value) if (c.displayName) present.add(c.displayName.toLowerCase());
        next = result['@odata.nextLink'];
      }

      const created: string[] = [];
      const existing: string[] = [];
      // One at a time; existing categories keep whatever color the user gave them.
      for (const { displayName, color } of categories) {
        const key = displayName.toLowerCase();
        if (present.has(key)) {
          existing.push(displayName);
          continue;
        }
        const outcome = await settingsClient.post(MASTER_CATEGORIES_PATH, { displayName, color });
        if (outcome === 'not_found') throw graphError();
        (outcome === 'conflict' ? existing : created).push(displayName);
        present.add(key);
      }
      return { created, existing };
    },
  };
}
