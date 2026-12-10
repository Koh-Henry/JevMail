// PublicConfig: the GET /api/config response.

import { z } from 'zod';

export const AuthConfigSchema = z.object({
  clientId: z.guid(),
  authority: z.url(),
  apiScope: z.string().min(1),
});
export type AuthConfig = z.infer<typeof AuthConfigSchema>;

export const JEV_MODES = ['live', 'mock'] as const;
export const JevModeSchema = z.enum(JEV_MODES);
export type JevMode = z.infer<typeof JevModeSchema>;

export const PublicConfigSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('demo'), jevMode: JevModeSchema, auth: z.null() }),
  z.object({ mode: z.literal('live'), jevMode: JevModeSchema, auth: AuthConfigSchema }),
]);
export type PublicConfig = z.infer<typeof PublicConfigSchema>;
