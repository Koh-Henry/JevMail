// POST /api/apply: applies the managed "Jev ·" categories (and the optional P1 follow-up
// flag) to one message. Accepts the user's priority override.

import type { FastifyInstance } from 'fastify';
import { ApplyRequestSchema, type ApplyResponse } from '#contracts';
import { categoriesFor } from '#triage';
import type { AppDeps } from '../app.ts';
import { AppError } from '../lib/errors.ts';
import { requireIdentity } from '../plugins/auth.ts';

const notFound = () => new AppError('not_found', 404, 'Message not found');

export function registerApplyRoute(api: FastifyInstance, deps: AppDeps): void {
  api.post('/api/apply', async (request): Promise<ApplyResponse> => {
    const body = ApplyRequestSchema.parse(request.body ?? {});
    const mailbox = deps.mailboxFor(requireIdentity(request));

    const current = await mailbox.getCategories(body.messageId);
    if (current === null) throw notFound();
    const categories = categoriesFor(body.priority, body.replyState, current);
    const flag = body.flag && body.priority === 'P1';
    if (!(await mailbox.setCategories(body.messageId, categories, flag))) throw notFound();

    return { categories, flagged: flag };
  });
}
