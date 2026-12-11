import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ProvisionCategoriesResponseSchema } from '#contracts';
import { MANAGED_CATEGORIES } from '#triage';
import type { ServerDeps } from '../deps.ts';
import { toolFailure } from './errors.ts';

export function registerSetUpCategories(server: McpServer, deps: ServerDeps): void {
  server.registerTool(
    'set_up_categories',
    {
      title: 'Set up category colors',
      description:
        "Creates JevMail's six colored priority and reply-state categories in Outlook. Safe to run again.",
      outputSchema: ProvisionCategoriesResponseSchema.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      try {
        const mailbox = await deps.mailbox();
        const { created, existing } = await mailbox.ensureMasterCategories(MANAGED_CATEGORIES);
        return {
          structuredContent: { created, existing },
          content: [
            {
              type: 'text',
              text: `Created ${created.length} categories; ${existing.length} already existed.`,
            },
          ],
        };
      } catch (error) {
        return toolFailure(error, deps.log);
      }
    },
  );
}
