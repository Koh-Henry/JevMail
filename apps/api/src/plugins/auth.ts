// Attaches request.identity on the authenticated /api routes. DEMO_MODE uses a fixed
// demo identity; live mode requires a verified Entra bearer token.

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { bearerToken, type TokenVerifier } from '../auth/verifyToken.ts';
import type { Config } from '../config.ts';
import { AppError } from '../lib/errors.ts';

export interface Identity {
  tenantId: string;
  userId: string;
  /** The incoming bearer token, kept for On-Behalf-Of. Never log or return it. */
  accessToken: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    identity: Identity | null;
  }
}

export const DEMO_IDENTITY: Readonly<Identity> = {
  tenantId: 'demo',
  userId: 'demo-user',
  accessToken: '',
};

/**
 * Adds the auth hook to `scope`; only routes registered in that scope require sign-in.
 * `verifyToken` is required unless the app runs in demo mode.
 */
export function registerAuth(
  scope: FastifyInstance,
  config: Pick<Config, 'demoMode'>,
  verifyToken: TokenVerifier | undefined,
): void {
  if (!config.demoMode && !verifyToken) throw new Error('Live mode needs a token verifier');
  scope.decorateRequest('identity', null);
  scope.addHook('onRequest', async (request) => {
    if (config.demoMode || !verifyToken) {
      request.identity = DEMO_IDENTITY;
      return;
    }
    const accessToken = bearerToken(request.headers.authorization);
    const { tenantId, userId } = await verifyToken(accessToken);
    request.identity = { tenantId, userId, accessToken };
  });
}

export function requireIdentity(request: FastifyRequest): Identity {
  if (!request.identity) throw new AppError('auth_required', 401, 'Sign-in required');
  return request.identity;
}
