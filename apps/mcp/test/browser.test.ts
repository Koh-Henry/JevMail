import type { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { openSystemBrowser } from '../src/auth/browser.ts';

const URL_OK = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?x=1';

function fakeSpawn() {
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  const fn = vi.fn((..._args: unknown[]) => {
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  return { fn, spawnFn: fn as unknown as typeof spawn };
}

describe('openSystemBrowser', () => {
  it('rejects other hosts without spawning', async () => {
    const { fn, spawnFn } = fakeSpawn();
    await expect(openSystemBrowser('https://evil.example/x', spawnFn)).rejects.toThrow();
    await expect(
      openSystemBrowser('http://login.microsoftonline.com/x', spawnFn),
    ).rejects.toThrow();
    await expect(openSystemBrowser('not a url', spawnFn)).rejects.toThrow();
    expect(fn).not.toHaveBeenCalled();
  });

  it('spawns rundll32 with the URL as one argument on win32', async () => {
    const { fn, spawnFn } = fakeSpawn();
    await openSystemBrowser(URL_OK, spawnFn, 'win32');
    expect(fn).toHaveBeenCalledWith(
      'rundll32',
      ['url.dll,FileProtocolHandler', URL_OK],
      expect.objectContaining({ detached: true, stdio: 'ignore', shell: false }),
    );
  });

  it('uses open on darwin and xdg-open elsewhere', async () => {
    const a = fakeSpawn();
    await openSystemBrowser(URL_OK, a.spawnFn, 'darwin');
    expect(a.fn.mock.calls[0]?.[0]).toBe('open');
    const b = fakeSpawn();
    await openSystemBrowser(URL_OK, b.spawnFn, 'linux');
    expect(b.fn.mock.calls[0]?.[0]).toBe('xdg-open');
  });

  it('rejects when the process cannot start', async () => {
    const child = new EventEmitter();
    const spawnFn = (() => {
      queueMicrotask(() => child.emit('error', new Error('ENOENT')));
      return child;
    }) as unknown as typeof spawn;
    await expect(openSystemBrowser(URL_OK, spawnFn, 'linux')).rejects.toThrow('ENOENT');
  });
});
