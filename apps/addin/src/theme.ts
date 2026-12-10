// Maps the Office theme (light/dark via Office.context.officeTheme) onto Fluent UI v9 themes.

import { type Theme, webDarkTheme, webLightTheme } from '@fluentui/react-components';

const DARK_QUERY = '(prefers-color-scheme: dark)';

// Outlook doesn't support officeTheme.isDarkTheme, so judge the body background color.
function isDarkHex(hex: string): boolean | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return null;
  const value = Number.parseInt(match[1], 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

function officeIsDark(): boolean | null {
  if (typeof Office === 'undefined') return null;
  try {
    const background = Office.context?.officeTheme?.bodyBackgroundColor;
    return background ? isDarkHex(background) : null;
  } catch {
    return null;
  }
}

function systemIsDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia(DARK_QUERY).matches;
}

/** Fluent theme matching Office when it reports one, otherwise the system color scheme. */
export function getTheme(): Theme {
  return (officeIsDark() ?? systemIsDark()) ? webDarkTheme : webLightTheme;
}

/** Calls onChange when the Office or system theme may have changed. Returns an unsubscribe. */
export function subscribeToThemeChanges(onChange: () => void): () => void {
  const cleanups: Array<() => void> = [];

  if (typeof matchMedia === 'function') {
    const query = matchMedia(DARK_QUERY);
    query.addEventListener('change', onChange);
    cleanups.push(() => query.removeEventListener('change', onChange));
  }

  if (typeof Office !== 'undefined') {
    try {
      const mailbox = Office.context?.mailbox;
      if (mailbox && officeIsDark() !== null) {
        mailbox.addHandlerAsync(Office.EventType.OfficeThemeChanged, onChange);
        cleanups.push(() => {
          mailbox.removeHandlerAsync(Office.EventType.OfficeThemeChanged);
        });
      }
    } catch {
      // Older Outlook clients don't raise OfficeThemeChanged; the system query still applies.
    }
  }

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
