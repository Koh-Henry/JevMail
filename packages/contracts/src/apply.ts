// ApplyRequest (messageId, priority, replyState, flag) and ApplyResponse (resulting
// categories).

import { z } from 'zod';
import { MessageIdSchema, PrioritySchema, ReplyStateSchema } from './scan.ts';

export const ApplyRequestSchema = z.object({
  messageId: MessageIdSchema,
  priority: PrioritySchema,
  replyState: ReplyStateSchema,
  flag: z.boolean().default(false),
});
export type ApplyRequest = z.infer<typeof ApplyRequestSchema>;

export const ApplyResponseSchema = z.object({
  categories: z.array(z.string()),
  flagged: z.boolean(),
});
export type ApplyResponse = z.infer<typeof ApplyResponseSchema>;
