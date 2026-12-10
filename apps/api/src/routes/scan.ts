// POST /api/scan: validates ScanRequest, enforces the per-user cooldown, runs
// services/triage, and returns ScanResponse.

import type { FastifyInstance } from 'fastify';
import { ScanRequestSchema, type ScanResponse } from '#contracts';
import type { AppDeps } from '../app.ts';
import { AppError } from '../lib/errors.ts';
import { type Identity, requireIdentity } from '../plugins/auth.ts';
import { scan } from '../services/triage.ts';

/** Above this many tracked users, expired cooldown entries are pruned. */
const COOLDOWN_PRUNE_SIZE = 10_000;

function createCooldown(seconds: number, clock: () => Date) {
  const lastScan = new Map<string, number>();
  const windowMs = seconds * 1000;
  return (identity: Identity): void => {
    if (windowMs <= 0) return;
    const key = `${identity.tenantId}:${identity.userId}`;
    const now = clock().getTime();
    const last = lastScan.get(key);
    if (last !== undefined && now - last < windowMs) {
      throw new AppError('scan_cooldown', 429, 'Please wait before scanning again', {
        retryAfterSeconds: Math.ceil((windowMs - (now - last)) / 1000),
      });
    }
    if (lastScan.size >= COOLDOWN_PRUNE_SIZE) {
      for (const [k, t] of lastScan) if (now - t >= windowMs) lastScan.delete(k);
    }
    lastScan.set(key, now);
  };
}

export function registerScanRoute(api: FastifyInstance, deps: AppDeps): void {
  const { config, mailboxFor, jev, clock } = deps;
  const checkCooldown = createCooldown(config.scan.cooldownSeconds, clock);

  api.post('/api/scan', async (request): Promise<ScanResponse> => {
    const body = ScanRequestSchema.parse(request.body ?? {});
    const identity = requireIdentity(request);
    checkCooldown(identity);
    return scan({
      mailbox: mailboxFor(identity),
      jev,
      limit: Math.min(body.limit ?? config.scan.defaultLimit, config.scan.maxLimit),
      vipSenders: body.vipSenders ?? [],
      now: clock(),
      concurrency: config.jevConcurrency,
    });
  });
}
