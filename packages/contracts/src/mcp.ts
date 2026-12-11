// Zod schemas for the MCP server's tool inputs and outputs. Every schema is a plain
// object at the top level so the MCP SDK can take its `.shape`.

import { z } from 'zod';
import { RANKED_BY, SUGGESTED_ACTIONS } from '#triage';
import {
  MessageIdSchema,
  PrioritySchema,
  ReplyStateSchema,
  SenderRelationshipSchema,
} from './scan.ts';
import { MAX_SCAN_LIMIT, ScanLimitSchema } from './settings.ts';

export const MAX_MESSAGE_TEXT = 20_000;
export const MAX_REPLY_LENGTH = 20_000;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const SuggestedActionSchema = z.enum(SUGGESTED_ACTIONS);
export const RankedBySchema = z.enum(RANKED_BY);
export const RulesReasonSchema = z.enum(['no_key', 'key_rejected', 'jev_unavailable']);
export type RulesReason = z.infer<typeof RulesReasonSchema>;

export const TriageInboxInputSchema = z.object({ limit: ScanLimitSchema.optional() });

export const TriagedMessageSchema = z.object({
  messageId: MessageIdSchema,
  subject: z.string(),
  senderName: z.string(),
  senderAddress: z.string(),
  senderRelationship: SenderRelationshipSchema,
  receivedAt: z.iso.datetime({ offset: true }),
  priority: PrioritySchema,
  // Null when JevMail's rules ranked the message: the rules don't judge whether it needs a reply.
  replyState: ReplyStateSchema.nullable(),
  alreadyReplied: z.boolean(),
  action: SuggestedActionSchema.nullable(),
  jevUnsure: z.boolean(),
  rankedBy: RankedBySchema,
  labels: z.array(z.string()),
  preview: z.string().optional(),
});
export type TriagedMessage = z.infer<typeof TriagedMessageSchema>;

export const TriageInboxOutputSchema = z.object({
  rankedBy: RankedBySchema,
  rulesReason: RulesReasonSchema.nullable(),
  model: z.string().nullable(),
  questionSetVersion: z.string(),
  scoringVersion: z.string(),
  rulesVersion: z.string(),
  checked: z.int().nonnegative(),
  messages: z.array(TriagedMessageSchema),
});
export type TriageInboxOutput = z.infer<typeof TriageInboxOutputSchema>;

export const MessageRefSchema = z.object({ messageId: MessageIdSchema });

export const PersonSchema = z.object({ name: z.string(), address: z.string() });

export const AttachmentInfoSchema = z.object({
  attachmentId: z.string(),
  name: z.string(),
  contentType: z.string(),
  size: z.int().nonnegative(),
  kind: z.enum(['file', 'item', 'reference']),
});

export const ReadMessageOutputSchema = z.object({
  messageId: MessageIdSchema,
  subject: z.string(),
  from: PersonSchema,
  to: z.array(PersonSchema),
  cc: z.array(PersonSchema),
  receivedAt: z.iso.datetime({ offset: true }),
  untrustedBody: z.string(),
  truncated: z.boolean(),
  attachments: z.array(AttachmentInfoSchema),
});
export type ReadMessageOutput = z.infer<typeof ReadMessageOutputSchema>;

export const ReadAttachmentInputSchema = z.object({
  messageId: MessageIdSchema,
  attachmentId: z.string().min(1).max(1000),
});

export const ApplyLabelsInputSchema = z.object({
  labels: z
    .array(
      z.object({
        messageId: MessageIdSchema,
        priority: PrioritySchema,
        replyState: ReplyStateSchema,
      }),
    )
    .min(1)
    .max(MAX_SCAN_LIMIT),
});
export type ApplyLabelsInput = z.infer<typeof ApplyLabelsInputSchema>;

export const ApplyLabelsOutputSchema = z.object({
  results: z.array(
    z.object({
      messageId: MessageIdSchema,
      status: z.enum(['applied', 'not_found']),
      categories: z.array(z.string()).optional(),
      flagged: z.boolean().optional(),
    }),
  ),
});
export type ApplyLabelsOutput = z.infer<typeof ApplyLabelsOutputSchema>;

// Strict on purpose: recipients are never settable, so extra keys such as `to` or
// `replyAll` must be rejected rather than silently dropped.
export const CreateReplyDraftInputSchema = z.strictObject({
  messageId: MessageIdSchema,
  body: z.string().trim().min(1).max(MAX_REPLY_LENGTH),
});
export type CreateReplyDraftInput = z.infer<typeof CreateReplyDraftInputSchema>;

export const CreateReplyDraftOutputSchema = z.object({
  draftId: z.string(),
  webLink: z.string().nullable(),
});

export const StatusOutputSchema = z.object({
  version: z.string(),
  demo: z.boolean(),
  signedIn: z.boolean(),
  account: z
    .object({ username: z.string(), accountType: z.enum(['work_or_school', 'personal']) })
    .nullable(),
  ranking: z.object({
    mode: RankedBySchema,
    reason: RulesReasonSchema.nullable(),
    keySource: z.enum(['env', 'stored', 'none', 'demo']),
    model: z.string(),
  }),
  settings: z.object({
    vipSenders: z.array(z.string()),
    flagP1: z.boolean(),
    scanLimit: z.int(),
  }),
  ignoredSettings: z.array(z.string()),
});
export type StatusOutput = z.infer<typeof StatusOutputSchema>;
