// POST /api/categories/provision: creates the colored "Jev ·" master categories once.
// Needs MailboxSettings.ReadWrite consent; without it On-Behalf-Of fails and the route
// answers 403 consent_required.

import type { FastifyInstance } from 'fastify';
import type { ProvisionCategoriesResponse } from '#contracts';
import { MANAGED_CATEGORIES } from '#triage';
import type { AppDeps } from '../app.ts';
import { requireIdentity } from '../plugins/auth.ts';

export function registerCategoriesRoute(api: FastifyInstance, deps: AppDeps): void {
  api.post(
    '/api/categories/provision',
    async (request): Promise<ProvisionCategoriesResponse> =>
      deps.mailboxFor(requireIdentity(request)).ensureMasterCategories(MANAGED_CATEGORIES),
  );
}
