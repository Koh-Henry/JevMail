import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { StatusOutputSchema } from '#contracts';
import { type MicrosoftAuth, SignInError } from '../src/auth/microsoft.ts';
import type { SecureStore } from '../src/auth/secureStore.ts';
import { runCli } from '../src/cli.ts';
import type { ServerDeps } from '../src/deps.ts';
import type { createRuntime } from '../src/runtime.ts';
import { makeDeps } from './helpers.ts';

function harness(env: Record<string, string | undefined> = {}, answer = '') {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      stdout: (t: string) => void out.push(t),
      stderr: (t: string) => void err.push(t),
      readLine: async () => answer,
      env,
    },
  };
}

function runtime(
  parts: {
    auth?: Partial<MicrosoftAuth>;
    store?: SecureStore | null;
    deps?: Partial<ServerDeps>;
  } = {},
): typeof createRuntime {
  return (async () => ({
    deps: makeDeps(parts.deps),
    auth: parts.auth as MicrosoftAuth,
    store: parts.store ?? null,
  })) as typeof createRuntime;
}

function memoryStore() {
  const state = { key: null as string | null, cleared: false };
  const store: SecureStore = {
    cachePlugin: { beforeCacheAccess: async () => {}, afterCacheAccess: async () => {} },
    readKey: async () => state.key,
    writeKey: async (k) => {
      state.key = k;
    },
    clearKey: async () => {
      state.key = null;
      state.cleared = true;
    },
  };
  return { state, store };
}

describe('runCli', () => {
  it('prints the version', async () => {
    const h = harness();
    expect(await runCli(['--version'], h.io)).toBe(0);
    expect(h.out.join('')).toContain('0.1.0');
  });

  it('prints usage for --help', async () => {
    const h = harness();
    expect(await runCli(['--help'], h.io)).toBe(0);
    expect(h.out.join('')).toContain('sign-in');
  });

  it('rejects unknown commands with 2', async () => {
    const h = harness();
    expect(await runCli(['frobnicate'], h.io)).toBe(2);
    expect(h.err.join('')).toContain('Usage');
  });

  it('serves by default and for serve', async () => {
    for (const argv of [[], ['serve']]) {
      const h = harness();
      let served = 0;
      const code = await runCli(argv, h.io, {
        createRuntime: runtime(),
        serve: async () => {
          served += 1;
        },
      });
      expect(code).toBe(0);
      expect(served).toBe(1);
    }
  });

  it('set-key stores the trimmed key and never prints it', async () => {
    const h = harness({}, '  ts-secret  ');
    const { state, store } = memoryStore();
    expect(await runCli(['set-key'], h.io, { createRuntime: runtime({ store }) })).toBe(0);
    expect(state.key).toBe('ts-secret');
    expect(h.out.join('')).toContain('Saved. JevMail will rank with Jev from the next request.');
    expect(h.out.join('') + h.err.join('')).not.toContain('ts-secret');
  });

  it('set-key with a blank answer exits 1', async () => {
    const h = harness({}, '   ');
    const { store } = memoryStore();
    expect(await runCli(['set-key'], h.io, { createRuntime: runtime({ store }) })).toBe(1);
    expect(h.err.join('') + h.out.join('')).toContain('No key entered.');
  });

  it('set-key with no secure store exits 1', async () => {
    const h = harness({}, 'ts-secret');
    expect(await runCli(['set-key'], h.io, { createRuntime: runtime({ store: null }) })).toBe(1);
    expect(h.err.join('')).toContain(
      "Secure storage isn't available on this computer. Set the TYPESAFE_API_KEY environment variable instead.",
    );
    expect(h.out.join('') + h.err.join('')).not.toContain('ts-secret');
  });

  it('clear-key clears the store', async () => {
    const h = harness();
    const { state, store } = memoryStore();
    expect(await runCli(['clear-key'], h.io, { createRuntime: runtime({ store }) })).toBe(0);
    expect(state.cleared).toBe(true);
    expect(h.out.join('')).toContain('Removed the stored TypeSafe key.');
  });

  it('clear-key with no store still succeeds', async () => {
    const h = harness();
    expect(await runCli(['clear-key'], h.io, { createRuntime: runtime({ store: null }) })).toBe(0);
    expect(h.out.join('')).toContain('Removed the stored TypeSafe key.');
  });

  it('sign-in prints the account', async () => {
    const h = harness();
    const auth = {
      signIn: async () => ({ username: 'you@example.org', accountType: 'work_or_school' as const }),
    };
    const { store } = memoryStore();
    expect(await runCli(['sign-in'], h.io, { createRuntime: runtime({ auth, store }) })).toBe(0);
    expect(h.out.join('')).toContain('Signed in as you@example.org.');
  });

  it('sign-in without secure storage says the sign-in ends with the command', async () => {
    for (const argv of [['sign-in'], ['sign-in', '--device-code']]) {
      const h = harness();
      const auth = {
        signIn: async () => ({ username: 'you@example.org', accountType: 'personal' as const }),
      };
      expect(await runCli(argv, h.io, { createRuntime: runtime({ auth, store: null }) })).toBe(1);
      expect(h.err.join('')).toBe(
        'Signed in as you@example.org, but this computer has no secure storage, so the sign-in ends when this command does. Ask your AI app to use JevMail instead; it will show you a sign-in code.\n',
      );
      expect(h.out.join('')).not.toContain('Signed in as');
    }
  });

  it('sign-in points to --device-code when no browser can open', async () => {
    const h = harness();
    const auth = {
      signIn: async () => {
        throw new SignInError(
          'device_code',
          'Microsoft sign-in is needed. Open the page and enter ABC. Then ask again.',
        );
      },
    };
    const { store } = memoryStore();
    expect(await runCli(['sign-in'], h.io, { createRuntime: runtime({ auth, store }) })).toBe(1);
    expect(h.err.join('')).toBe(
      'JevMail couldn\'t open a browser. Run "npx jevmail sign-in --device-code" to sign in with a code.\n',
    );
  });

  it('sign-in --device-code relays the message to stdout', async () => {
    const h = harness();
    const auth = {
      signIn: async (o?: { deviceCode?: (m: string) => void }) => {
        o?.deviceCode?.('Go to the page and enter ABC.');
        return { username: 'you@example.org', accountType: 'work_or_school' as const };
      },
    };
    const { store } = memoryStore();
    expect(
      await runCli(['sign-in', '--device-code'], h.io, { createRuntime: runtime({ auth, store }) }),
    ).toBe(0);
    expect(h.out.join('')).toContain('Go to the page and enter ABC.');
  });

  it('sign-in reports SignInError and other errors', async () => {
    const h1 = harness();
    const a1 = {
      signIn: async () => {
        throw new SignInError('cancelled');
      },
    };
    expect(await runCli(['sign-in'], h1.io, { createRuntime: runtime({ auth: a1 }) })).toBe(1);
    expect(h1.err.join('')).toContain('Microsoft sign-in was cancelled.');
    const h2 = harness();
    const a2 = {
      signIn: async () => {
        throw new Error('x');
      },
    };
    expect(await runCli(['sign-in'], h2.io, { createRuntime: runtime({ auth: a2 }) })).toBe(1);
    expect(h2.err.join('')).toContain('Sign-in failed.');
  });

  it('sign-out prints Signed out.', async () => {
    const h = harness();
    const auth = { signOut: async () => {} };
    expect(await runCli(['sign-out'], h.io, { createRuntime: runtime({ auth }) })).toBe(0);
    expect(h.out.join('')).toContain('Signed out.');
  });

  it('status prints valid JSON', async () => {
    const h = harness();
    expect(await runCli(['status'], h.io, { createRuntime: runtime() })).toBe(0);
    expect(StatusOutputSchema.safeParse(JSON.parse(h.out.join(''))).success).toBe(true);
  });

  it('builds the runtime from io.env by default', async () => {
    const h = harness({
      JEVMAIL_DEMO: 'true',
      JEVMAIL_DATA_DIR: path.join(os.tmpdir(), 'jevmail-cli-test'),
    });
    expect(await runCli(['status'], h.io)).toBe(0);
    const status = JSON.parse(h.out.join(''));
    expect(status.demo).toBe(true);
  });
});
