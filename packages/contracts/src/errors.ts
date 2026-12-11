// ApiError shape and stable error codes returned by every /api route.

import { z } from 'zod';

export const ERROR_CODES = [
  'bad_request',
  'auth_required',
  'invalid_token',
  'consent_required',
  'tenant_not_allowed',
  'rate_limited',
  'scan_cooldown',
  'not_found',
  'graph_error',
  'jev_unavailable',
  'internal_error',
] as const;
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    retryAfterSeconds: z.int().nonnegative().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
