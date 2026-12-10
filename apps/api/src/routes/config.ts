// GET /api/config: public client configuration (mode, add-in client ID, authority,
// API scope). Contains no secrets.

import type { FastifyInstance } from 'fastify';
import type { PublicConfig } from '#contracts';
import type { Config } from '../config.ts';

export const AUTHORITY = 'https://login.microsoftonline.com/organizations';

export function publicConfig(config: Config): PublicConfig {
  if (config.demoMode || !config.entra) {
    return { mode: 'demo', jevMode: config.jevMode, auth: null };
  }
  return {
    mode: 'live',
    jevMode: config.jevMode,
    auth: {
      clientId: config.entra.addinClientId,
      authority: AUTHORITY,
      apiScope: config.entra.apiScope,
    },
  };
}

export function registerConfigRoute(app: FastifyInstance, config: Config): void {
  const body = publicConfig(config);
  app.get('/api/config', async () => body);
}
