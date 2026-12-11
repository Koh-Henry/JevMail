import { spawn } from 'node:child_process';
import path from 'node:path';

/** The browser gets the server's environment minus the TypeSafe key (any case, for Windows). */
function browserEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => name.toUpperCase() !== 'TYPESAFE_API_KEY'),
  );
}

/** Opens a Microsoft sign-in URL in the system browser. Never uses a shell. */
export function openSystemBrowser(
  url: string,
  spawnFn: typeof spawn = spawn,
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error('Refusing to open an invalid URL.'));
      return;
    }
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'login.microsoftonline.com') {
      reject(new Error('Refusing to open a URL outside login.microsoftonline.com.'));
      return;
    }
    const target = parsed.href;
    if (platform !== 'win32' && platform !== 'darwin') {
      const hasDisplay = Boolean(env.DISPLAY?.trim() || env.WAYLAND_DISPLAY?.trim());
      if (!hasDisplay) {
        reject(new Error('No display is available to open a browser.'));
        return;
      }
    }
    // rundll32 is spawned by absolute path so a planted copy in the working directory never runs.
    const [command, args] =
      platform === 'win32'
        ? [
            path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'),
            ['url.dll,FileProtocolHandler', target],
          ]
        : platform === 'darwin'
          ? ['open', [target]]
          : ['xdg-open', [target]];
    try {
      const child = spawnFn(command as string, args as string[], {
        detached: true,
        stdio: 'ignore',
        shell: false,
        env: browserEnv(env),
      });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    } catch (error) {
      reject(error);
    }
  });
}
