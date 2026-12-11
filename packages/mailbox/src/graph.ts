// Microsoft Graph MailboxProvider: latest Inbox page, Sent Items since the oldest scanned
// message (paged, capped), category PATCH on the message, and master-category
// provisioning with a separate MailboxSettings.ReadWrite token.

import type { MessageSummary, SenderImportance, SentItem } from '#triage';
import { MailboxError } from './errors.ts';
import type { GraphClient } from './graphClient.ts';
import type { AttachmentInfo, AttachmentKind, MailboxProvider, Person } from './types.ts';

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

const toPeople = (list: GraphEmailAddress[] | null | undefined): Person[] =>
  (list ?? []).flatMap((r) =>
    r.emailAddress?.address
      ? [{ name: r.emailAddress.name ?? '', address: r.emailAddress.address }]
      : [],
  );

interface GraphAttachment {
  '@odata.type'?: string;
  id: string;
  name?: string | null;
  contentType?: string | null;
  size?: number | null;
  isInline?: boolean | null;
  contentBytes?: string | null;
}

const ATTACHMENT_KINDS: Record<string, AttachmentKind> = {
  '#microsoft.graph.fileAttachment': 'file',
  '#microsoft.graph.itemAttachment': 'item',
  '#microsoft.graph.referenceAttachment': 'reference',
};

const attachmentKind = (a: GraphAttachment): AttachmentKind | null =>
  ATTACHMENT_KINDS[a['@odata.type'] ?? ''] ?? null;

/** Guards against a nextLink loop when listing a message's attachments. */
const MAX_ATTACHMENT_PAGES = 5;

const graphError = () => new MailboxError('graph_error', 'Microsoft Graph request failed');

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

    async getMessage(messageId) {
      const m = await client.get<{
        id: string;
        subject?: string | null;
        from?: GraphEmailAddress | null;
        toRecipients?: GraphEmailAddress[] | null;
        ccRecipients?: GraphEmailAddress[] | null;
        receivedDateTime: string;
        body?: { content?: string | null } | null;
        uniqueBody?: { content?: string | null } | null;
        hasAttachments?: boolean | null;
      }>(
        `${messagePath(messageId)}?${odataQuery({
          $select:
            'id,subject,from,toRecipients,ccRecipients,receivedDateTime,body,uniqueBody,hasAttachments',
        })}`,
        { bodyAsText: true },
      );
      if (!m) return null;

      const attachments: AttachmentInfo[] = [];
      if (m.hasAttachments) {
        let next: string | undefined = `${messagePath(messageId)}/attachments?${odataQuery({
          $select: 'id,name,contentType,size,isInline',
        })}`;
        for (let page = 0; next; page++) {
          if (page >= MAX_ATTACHMENT_PAGES) throw graphError();
          const result: GraphPage<GraphAttachment> | null = await client.get(next);
          // The message vanished between the calls.
          if (!result) return null;
          for (const a of result.value) {
            attachments.push({
              id: a.id,
              name: a.name ?? '',
              contentType: a.contentType ?? '',
              size: a.size ?? 0,
              isInline: a.isInline ?? false,
              kind: attachmentKind(a) ?? 'file',
            });
          }
          next = result['@odata.nextLink'];
        }
      }

      const unique = m.uniqueBody?.content ?? '';
      return {
        id: m.id,
        subject: m.subject ?? '',
        from: {
          name: m.from?.emailAddress?.name ?? '',
          address: m.from?.emailAddress?.address ?? '',
        },
        to: toPeople(m.toRecipients),
        cc: toPeople(m.ccRecipients),
        receivedAt: m.receivedDateTime,
        body: unique.trim() ? unique : (m.body?.content ?? ''),
        attachments,
      };
    },

    async getAttachment(messageId, attachmentId, maxBytes) {
      const path = `${messagePath(messageId)}/attachments/${encodeURIComponent(attachmentId)}`;
      const meta = await client.get<GraphAttachment>(
        `${path}?${odataQuery({ $select: 'id,name,contentType,size' })}`,
      );
      if (!meta) return null;
      const info = {
        name: meta.name ?? '',
        contentType: meta.contentType ?? '',
        size: meta.size ?? 0,
      };
      if (attachmentKind(meta) !== 'file') return { status: 'unsupported', ...info };
      if (info.size > maxBytes) return { status: 'too_large', ...info };
      const full = await client.get<GraphAttachment>(path);
      if (!full) return null;
      if (!full.contentBytes) throw graphError();
      return { status: 'ok', ...info, contentBase64: full.contentBytes };
    },

    async createReplyDraft(messageId, comment) {
      const draft = await client.postJson<{ id: string; webLink?: string | null }>(
        `${messagePath(messageId)}/createReply`,
        { comment },
      );
      return draft ? { id: draft.id, webLink: draft.webLink ?? null } : null;
    },

    async ensureMasterCategories(categories) {
      if (!settingsClient) {
        throw new MailboxError('not_configured', 'Category provisioning is not configured');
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
