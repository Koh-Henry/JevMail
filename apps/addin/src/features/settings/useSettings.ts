// Loads and saves UserSettings through office/settings.ts, falling back to
// localStorage when running outside Outlook.

import { useCallback, useRef, useState } from 'react';
import { MAX_SCAN_LIMIT, MAX_VIP_SENDERS, type UserSettings, VipSenderSchema } from '#contracts';
import { ApiClientError, describeError } from '../../api/client.ts';
import { type SettingsStore, settingsErrorMessage } from '../../office/settings.ts';

export type EditResult = { list: string[]; error: string | null };

/** Adds a normalized VIP entry, or explains why it can't be added. */
export function addVipSender(list: readonly string[], input: string): EditResult {
  if (!input.trim()) {
    return { list: [...list], error: 'Enter an email address or a domain such as @contoso.com.' };
  }
  const parsed = VipSenderSchema.safeParse(input);
  if (!parsed.success) {
    return {
      list: [...list],
      error: 'Enter an email address (name@contoso.com) or a domain (@contoso.com).',
    };
  }
  if (list.includes(parsed.data)) {
    return { list: [...list], error: `${parsed.data} is already a VIP sender.` };
  }
  if (list.length >= MAX_VIP_SENDERS) {
    return { list: [...list], error: `You can add up to ${MAX_VIP_SENDERS} VIP senders.` };
  }
  return { list: [...list, parsed.data], error: null };
}

export function removeVipSender(list: readonly string[], entry: string): string[] {
  return list.filter((item) => item !== entry);
}

/** A whole number from 1 to MAX_SCAN_LIMIT, or null. */
export function parseScanLimit(value: number | string | null | undefined): number | null {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_SCAN_LIMIT ? parsed : null;
}

/**
 * What to tell the user when "Set up category colors" fails. The generic not_found text
 * talks about a missing message, which would be wrong here.
 */
export function provisionError(error: unknown): {
  kind: 'consent' | 'unavailable' | 'error';
  message: string;
} {
  const code = error instanceof ApiClientError ? error.code : null;
  if (code === 'consent_required') {
    return {
      kind: 'consent',
      message:
        'An administrator must approve the MailboxSettings permission for JevMail before it can set category colors. Labels still work without colors.',
    };
  }
  if (code === 'not_found') {
    return { kind: 'unavailable', message: 'Category setup isn’t available on this server yet.' };
  }
  return { kind: 'error', message: describeError(error) };
}

export type SettingsStatus = 'idle' | 'saving' | 'saved' | 'error';

export function useSettings(store: SettingsStore) {
  const [settings, setSettings] = useState<UserSettings>(() => store.load());
  const [status, setStatus] = useState<SettingsStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  // The latest requested settings and the last ones that were stored.
  const latest = useRef(settings);
  const persisted = useRef(settings);

  const save = useCallback(
    async (next: UserSettings): Promise<boolean> => {
      // Show the change at once so quick successive edits build on each other.
      latest.current = next;
      setSettings(next);
      setStatus('saving');
      setError(null);
      try {
        const stored = await store.save(next);
        persisted.current = stored;
        if (latest.current === next) {
          latest.current = stored;
          setSettings(stored);
          setStatus('saved');
        }
        return true;
      } catch (failure) {
        if (latest.current === next) {
          latest.current = persisted.current;
          setSettings(persisted.current);
          setStatus('error');
          setError(settingsErrorMessage(failure));
        }
        return false;
      }
    },
    [store],
  );

  return { settings, status, error, save };
}

export type Settings = ReturnType<typeof useSettings>;
