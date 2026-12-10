import os from 'node:os';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { JEVMAIL_PUBLIC_CLIENT_ID } from './auth/clientId.ts';
import { SignInError } from './auth/microsoft.ts';
import { loadMcpConfig } from './config.ts';
import type { ServerDeps } from './deps.ts';
import { defaultDataDir } from './paths.ts';
import { createRuntime } from './runtime.ts';
import { createJevMailServer } from './server.ts';
import { buildStatus } from './tools/status.ts';
import { JEVMAIL_MCP_VERSION } from './version.ts';

export interface CliIo {
  stdout(text: string): void;
  stderr(text: string): void;
  readLine(prompt: string): Promise<string>;
  env: Record<string, string | undefined>;
}

const USAGE = `Usage: jevmail [command]

Commands:
  serve               Run the MCP server on stdio (default)
  sign-in             Sign in to Microsoft 365 (--device-code for a code instead of a browser)
  sign-out            Sign out and forget the cached Microsoft account
  set-key             Store your TypeSafe API key in encrypted storage
  clear-key           Remove the stored TypeSafe API key
  status              Show the sign-in, ranking and settings state as JSON
  --version           Print the version
  --help              Print this help
`;

/** Resolves when the server closes or stdin ends. */
async function serveStdio(deps: ServerDeps): Promise<void> {
  const server = createJevMailServer(deps);
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    server.server.onclose = finish;
    const onStdinEnd = () => {
      void server.close().then(finish, finish);
    };
    process.stdin.once('end', onStdinEnd);
    process.stdin.once('close', onStdinEnd);
    server.connect(new StdioServerTransport()).catch(finish);
  });
}

export async function runCli(
  argv: readonly string[],
  io: CliIo,
  overrides: {
    createRuntime?: typeof createRuntime;
    serve?: (deps: ServerDeps) => Promise<void>;
  } = {},
): Promise<number> {
  const [command, ...rest] = argv;
  if (command === '--version') {
    io.stdout(`${JEVMAIL_MCP_VERSION}\n`);
    return 0;
  }
  if (command === '--help') {
    io.stdout(USAGE);
    return 0;
  }
  const known = ['serve', 'sign-in', 'sign-out', 'set-key', 'clear-key', 'status'];
  if (command !== undefined && !known.includes(command)) {
    io.stderr(USAGE);
    return 2;
  }

  const config = loadMcpConfig(io.env, {
    dataDir: defaultDataDir(process.platform, io.env, os.homedir()),
    clientId: JEVMAIL_PUBLIC_CLIENT_ID,
  });
  const { deps, auth, store } = await (overrides.createRuntime ?? createRuntime)({ config });

  switch (command) {
    case undefined:
    case 'serve':
      await (overrides.serve ?? serveStdio)(deps);
      return 0;
    case 'sign-in': {
      try {
        const account = await auth.signIn(
          rest.includes('--device-code')
            ? { deviceCode: (message) => io.stdout(`${message}\n`) }
            : undefined,
        );
        io.stdout(`Signed in as ${account.username}.\n`);
        return 0;
      } catch (error) {
        io.stderr(`${error instanceof SignInError ? error.message : 'Sign-in failed.'}\n`);
        return 1;
      }
    }
    case 'sign-out': {
      try {
        await auth.signOut();
        io.stdout('Signed out.\n');
        return 0;
      } catch (error) {
        io.stderr(`${error instanceof SignInError ? error.message : 'Sign-out failed.'}\n`);
        return 1;
      }
    }
    case 'set-key': {
      if (!store) {
        io.stderr(
          "Secure storage isn't available on this computer. Set the TYPESAFE_API_KEY environment variable instead.\n",
        );
        return 1;
      }
      const key = (await io.readLine('Paste your TypeSafe API key: ')).trim();
      if (key === '') {
        io.stderr('No key entered.\n');
        return 1;
      }
      try {
        await store.writeKey(key);
      } catch {
        io.stderr('Could not save the key.\n');
        return 1;
      }
      io.stdout('Saved. JevMail will rank with Jev from the next request.\n');
      return 0;
    }
    case 'clear-key': {
      try {
        await store?.clearKey();
        io.stdout('Removed the stored TypeSafe key.\n');
        return 0;
      } catch {
        io.stderr('Could not remove the stored key.\n');
        return 1;
      }
    }
    default:
      io.stdout(`${JSON.stringify(await buildStatus(deps), null, 2)}\n`);
      return 0;
  }
}
