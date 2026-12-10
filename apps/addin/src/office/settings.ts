// Per-user preferences in Office roaming settings (stored in the user's own mailbox,
// 32 KB limit): VIP senders, scan size, flag-P1 toggle. Validated with the
// UserSettings schema from #contracts.

import { DEFAULT_USER_SETTINGS, type UserSettings, UserSettingsSchema } from '#contracts';

export const SETTINGS_KEY = 'jevmail.settings';
/** Roaming settings allow 32 KB in total; leave headroom. */
export const MAX_SETTINGS_BYTES = 30 * 1024;

export type SettingsErrorReason = 'invalid' | 'too_large' | 'storage_failed';

export class SettingsError extends Error {
  readonly reason: SettingsErrorReason;

  constructor(reason: SettingsErrorReason) {
    super(`Settings not saved: ${reason}`);
    this.name = 'SettingsError';
    this.reason = reason;
  }
}

export type SettingsStore = {
  kind: 'roaming' | 'local' | 'memory';
  load(): UserSettings;
  /** Validates, normalizes and persists; resolves with what was stored. */
  save(settings: UserSettings): Promise<UserSettings>;
};

/** Anything stored under SETTINGS_KEY, as an object or JSON text; defaults when invalid. */
export function parseStoredSettings(value: unknown): UserSettings {
  let candidate = value;
  if (typeof value === 'string') {
    try {
      candidate = JSON.parse(value);
    } catch {
      return DEFAULT_USER_SETTINGS;
    }
  }
  const parsed = UserSettingsSchema.safeParse(candidate);
  return parsed.success ? parsed.data : DEFAULT_USER_SETTINGS;
}

/** Validates settings and returns them with their serialized form, within the size limit. */
export function serializeSettings(settings: UserSettings): { value: UserSettings; json: string } {
  const parsed = UserSettingsSchema.safeParse(settings);
  if (!parsed.success) throw new SettingsError('invalid');
  const json = JSON.stringify(parsed.data);
  if (new TextEncoder().encode(json).byteLength > MAX_SETTINGS_BYTES) {
    throw new SettingsError('too_large');
  }
  return { value: parsed.data, json };
}

export type RoamingSettingsLike = {
  get(name: string): unknown;
  set(name: string, value: unknown): void;
  saveAsync(callback?: (result: { status: unknown }) => void): void;
};

export function createRoamingStore(roaming: RoamingSettingsLike): SettingsStore {
  return {
    kind: 'roaming',
    load: () => parseStoredSettings(roaming.get(SETTINGS_KEY)),
    async save(settings) {
      const { value } = serializeSettings(settings);
      const previous = roaming.get(SETTINGS_KEY);
      roaming.set(SETTINGS_KEY, value);
      const saved = await new Promise<boolean>((resolve) => {
        try {
          // Office.AsyncResultStatus.Succeeded is the string "succeeded".
          roaming.saveAsync((result) => resolve(String(result.status) === 'succeeded'));
        } catch {
          resolve(false);
        }
      });
      if (!saved) {
        // Keep the in-memory copy in line with what the mailbox actually holds.
        roaming.set(SETTINGS_KEY, previous);
        throw new SettingsError('storage_failed');
      }
      return value;
    },
  };
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function createLocalStore(storage: StorageLike): SettingsStore {
  return {
    kind: 'local',
    load() {
      try {
        return parseStoredSettings(storage.getItem(SETTINGS_KEY));
      } catch {
        return DEFAULT_USER_SETTINGS;
      }
    },
    async save(settings) {
      const { value, json } = serializeSettings(settings);
      try {
        storage.setItem(SETTINGS_KEY, json);
      } catch {
        throw new SettingsError('storage_failed');
      }
      return value;
    },
  };
}

/** Used when neither Office nor localStorage is available: settings last until reload. */
export function createMemoryStore(): SettingsStore {
  let current = DEFAULT_USER_SETTINGS;
  return {
    kind: 'memory',
    load: () => current,
    async save(settings) {
      current = serializeSettings(settings).value;
      return current;
    },
  };
}

/** Roaming settings inside Outlook; localStorage in a plain browser. */
export function getSettingsStore(): SettingsStore {
  try {
    if (typeof Office !== 'undefined' && Office.context?.roamingSettings) {
      return createRoamingStore(Office.context.roamingSettings);
    }
  } catch {
    // Office.context throws outside a host in some browsers.
  }
  try {
    if (typeof localStorage !== 'undefined') return createLocalStore(localStorage);
  } catch {
    // Accessing localStorage throws when site data is blocked.
  }
  return createMemoryStore();
}

export function settingsErrorMessage(error: unknown): string {
  const reason = error instanceof SettingsError ? error.reason : 'storage_failed';
  switch (reason) {
    case 'invalid':
      return 'These settings aren’t valid. Check the highlighted fields.';
    case 'too_large':
      return 'Too many settings to save. Remove some VIP senders and try again.';
    case 'storage_failed':
      return 'Your settings couldn’t be saved. Try again.';
  }
}
