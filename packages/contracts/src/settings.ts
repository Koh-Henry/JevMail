// UserSettings: VIP senders, scan size, flag-P1 toggle. Stored in Office roaming settings.

import { z } from 'zod';

export const MAX_SCAN_LIMIT = 25;
export const MAX_VIP_SENDERS = 200;

const DOMAIN_ENTRY = /^@(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const EMAIL = z.email();

// An email address ("ceo@contoso.com") or a whole domain ("@contoso.com"), trimmed and
// lowercased so matching is a plain string comparison.
export const VipSenderSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((value) => DOMAIN_ENTRY.test(value) || EMAIL.safeParse(value).success, {
    message: 'Expected an email address or an @domain entry',
  });
export type VipSender = z.infer<typeof VipSenderSchema>;

export const VipSendersSchema = z.array(VipSenderSchema).max(MAX_VIP_SENDERS);

export const ScanLimitSchema = z.int().min(1).max(MAX_SCAN_LIMIT);

export const UserSettingsSchema = z.object({
  vipSenders: VipSendersSchema.default([]),
  scanLimit: ScanLimitSchema.default(10),
  flagP1: z.boolean().default(false),
});
export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const DEFAULT_USER_SETTINGS: UserSettings = UserSettingsSchema.parse({});
