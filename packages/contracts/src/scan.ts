// ScanRequest (limit, VIP senders) and ScanResponse (TriageResult[], per-message errors,
// answering model version, question-set version).

import { z } from 'zod';
import { EMAIL_TYPES, PRIORITIES, REPLY_STATES, SENDER_RELATIONSHIPS } from '#triage';
import { ErrorCodeSchema } from './errors.ts';
import { ScanLimitSchema, VipSendersSchema } from './settings.ts';

// Graph message IDs are opaque base64-ish strings, typically around 150 characters.
export const MessageIdSchema = z.string().min(1).max(1000);

export const PrioritySchema = z.enum(PRIORITIES);
export const ReplyStateSchema = z.enum(REPLY_STATES);
export const EmailTypeSchema = z.enum(EMAIL_TYPES);
export const SenderRelationshipSchema = z.enum(SENDER_RELATIONSHIPS);

export const ScanRequestSchema = z.object({
  limit: ScanLimitSchema.optional(),
  vipSenders: VipSendersSchema.optional(),
});
export type ScanRequest = z.infer<typeof ScanRequestSchema>;

// senderAddress only goes back to the user's own task pane. Data minimization applies to
// what is sent to Jev, which never receives email addresses.
export const TriageResultSchema = z.object({
  messageId: MessageIdSchema,
  subject: z.string(),
  senderName: z.string(),
  senderAddress: z.string(),
  receivedAt: z.iso.datetime({ offset: true }),
  preview: z.string(),
  categories: z.array(z.string()),
  priority: PrioritySchema,
  score: z.int().min(0).max(100),
  replyState: ReplyStateSchema,
  emailType: EmailTypeSchema,
  senderRelationship: SenderRelationshipSchema,
  review: z.boolean(),
  confidence: z.number().min(0).max(1),
  replyProbability: z.number().min(0).max(1),
});
export type TriageResult = z.infer<typeof TriageResultSchema>;

export const ScanMessageErrorSchema = z.object({
  messageId: MessageIdSchema,
  code: ErrorCodeSchema,
});
export type ScanMessageError = z.infer<typeof ScanMessageErrorSchema>;

export const ScanResponseSchema = z.object({
  results: z.array(TriageResultSchema),
  errors: z.array(ScanMessageErrorSchema),
  checked: z.int().nonnegative(),
  model: z.string(),
  questionSetVersion: z.string(),
  scannedAt: z.iso.datetime({ offset: true }),
});
export type ScanResponse = z.infer<typeof ScanResponseSchema>;
