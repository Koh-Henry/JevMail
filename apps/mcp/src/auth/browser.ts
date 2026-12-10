import { spawn } from 'node:child_process';

/** Opens a Microsoft sign-in URL in the system browser. Never uses a shell. */
export function openSystemBrowser(
  url: string,
  spawnFn: typeof spawn = spawn,
  platform: NodeJS.Platform = process.platform,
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
    const [command, args] =
      platform === 'win32'
        ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
        : platform === 'darwin'
          ? ['open', [url]]
          : ['xdg-open', [url]];
    try {
      const child = spawnFn(command as string, args as string[], {
        detached: true,
        stdio: 'ignore',
        shell: false,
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
