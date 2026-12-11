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
    await openSystemBrowser(URL_OK, spawnFn, 'win32', { SystemRoot: 'C:\\Windows' });
    expect(fn).toHaveBeenCalledWith(
      'C:\\Windows\\System32\\rundll32.exe',
      ['url.dll,FileProtocolHandler', URL_OK],
      expect.objectContaining({ detached: true, stdio: 'ignore', shell: false }),
    );
  });

  it('uses open on darwin and xdg-open elsewhere', async () => {
    const a = fakeSpawn();
    await openSystemBrowser(URL_OK, a.spawnFn, 'darwin');
    expect(a.fn.mock.calls[0]?.[0]).toBe('open');
    const b = fakeSpawn();
    await openSystemBrowser(URL_OK, b.spawnFn, 'linux', { DISPLAY: ':0' });
    expect(b.fn.mock.calls[0]?.[0]).toBe('xdg-open');
  });

  it('spawns the browser without the TypeSafe key in its environment', async () => {
    const a = fakeSpawn();
    await openSystemBrowser(URL_OK, a.spawnFn, 'linux', {
      DISPLAY: ':0',
      PATH: '/usr/bin',
      TYPESAFE_API_KEY: 'ts-secret',
    });
    expect(a.fn.mock.calls[0]?.[2]).toMatchObject({ env: { DISPLAY: ':0', PATH: '/usr/bin' } });
    expect(JSON.stringify(a.fn.mock.calls[0]?.[2])).not.toContain('ts-secret');

    // Windows environment names ignore case.
    const b = fakeSpawn();
    await openSystemBrowser(URL_OK, b.spawnFn, 'win32', {
      SystemRoot: 'C:\\Windows',
      TypeSafe_Api_Key: 'ts-secret',
    });
    expect(b.fn.mock.calls[0]?.[2]).toMatchObject({ env: { SystemRoot: 'C:\\Windows' } });
    expect(JSON.stringify(b.fn.mock.calls[0]?.[2])).not.toContain('ts-secret');
  });

  it('rejects when the process cannot start', async () => {
    const child = new EventEmitter();
    const spawnFn = (() => {
      queueMicrotask(() => child.emit('error', new Error('ENOENT')));
      return child;
    }) as unknown as typeof spawn;
    await expect(openSystemBrowser(URL_OK, spawnFn, 'linux', { DISPLAY: ':0' })).rejects.toThrow(
      'ENOENT',
    );
  });

  it('rejects on linux without a display, without spawning', async () => {
    const { fn, spawnFn } = fakeSpawn();
    await expect(openSystemBrowser(URL_OK, spawnFn, 'linux', {})).rejects.toThrow();
    await expect(openSystemBrowser(URL_OK, spawnFn, 'linux', { DISPLAY: ' ' })).rejects.toThrow();
    expect(fn).not.toHaveBeenCalled();
    await openSystemBrowser(URL_OK, spawnFn, 'linux', { WAYLAND_DISPLAY: 'wayland-0' });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
