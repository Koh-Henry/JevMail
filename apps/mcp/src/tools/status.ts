import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type StatusOutput, StatusOutputSchema } from '#contracts';
import type { ServerDeps } from '../deps.ts';
import { JEVMAIL_MCP_VERSION } from '../version.ts';
import { toolFailure } from './errors.ts';

/** Never calls deps.mailbox(), so it cannot open sign-in. */
export async function buildStatus(deps: ServerDeps): Promise<StatusOutput> {
  const account = await deps.account();
  const jev = deps.jev !== null && !deps.keyState.rejected;
  return {
    version: JEVMAIL_MCP_VERSION,
    demo: deps.demo,
    signedIn: account !== null,
    account: account ? { username: account.username, accountType: account.accountType } : null,
    ranking: {
      mode: jev ? 'jev' : 'rules',
      reason: deps.jev === null ? 'no_key' : deps.keyState.rejected ? 'key_rejected' : null,
      keySource: deps.keySource,
      model: deps.model,
    },
    settings: {
      vipSenders: [...deps.settings.vipSenders],
      flagP1: deps.settings.flagP1,
      scanLimit: deps.settings.scanLimit,
    },
    ignoredSettings: [...deps.ignoredSettings],
  };
}

export function registerStatus(server: McpServer, deps: ServerDeps): void {
  server.registerTool(
    'jevmail_status',
    {
      title: 'JevMail status',
      description:
        'Shows the signed-in account, whether Jev or the rules rank mail, and the active settings. Changes nothing.',
      outputSchema: StatusOutputSchema.shape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        await deps.refreshKey?.();
        const status = await buildStatus(deps);
        return {
          structuredContent: status,
          content: [{ type: 'text', text: JSON.stringify(status, null, 2) }],
        };
      } catch (error) {
        return toolFailure(error, deps.log);
      }
    },
  );
}
