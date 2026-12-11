// GET /api/health: liveness plus mode (demo or live, Jev live or mock). No auth.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { JevModeSchema } from '#contracts';
import type { Config } from '../config.ts';

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  mode: z.enum(['demo', 'live']),
  jevMode: JevModeSchema,
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export function registerHealthRoute(app: FastifyInstance, config: Config): void {
  app.get(
    '/api/health',
    async (): Promise<HealthResponse> => ({
      status: 'ok',
      mode: config.demoMode ? 'demo' : 'live',
      jevMode: config.jevMode,
    }),
  );
}
