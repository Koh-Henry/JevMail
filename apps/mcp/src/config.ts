import { MAX_SCAN_LIMIT, VipSenderSchema } from '#contracts';
import type { LogLevel } from './log.ts';

export interface McpConfig {
  demo: boolean;
  typesafeApiKey: string | null;
  model: string;
  vipSenders: string[];
  flagP1: boolean;
  scanLimit: number;
  dataDir: string;
  clientId: string;
  logLevel: LogLevel;
  /** Human-readable notes about settings that were ignored; never echoes values. */
  ignoredSettings: string[];
}

export function isUnset(value: string | undefined): boolean {
  return value === undefined || value.trim() === '' || /^\$\{[^}]*\}$/.test(value.trim());
}

const LOG_LEVELS: readonly string[] = ['error', 'warn', 'info', 'silent'];
const DEFAULT_SCAN_LIMIT = 10;

export function loadMcpConfig(
  env: Record<string, string | undefined>,
  defaults: { dataDir: string; clientId: string },
): McpConfig {
  const ignoredSettings: string[] = [];
  const get = (name: string): string | undefined => {
    const value = env[name];
    return isUnset(value) ? undefined : (value as string).trim();
  };

  const vipSenders: string[] = [];
  const vipRaw = get('JEVMAIL_VIP_SENDERS');
  if (vipRaw !== undefined) {
    let dropped = 0;
    for (const entry of vipRaw.split(/[,;\s]+/).filter((e) => e !== '')) {
      const parsed = VipSenderSchema.safeParse(entry);
      if (parsed.success) vipSenders.push(parsed.data);
      else dropped += 1;
    }
    if (dropped > 0) {
      ignoredSettings.push(
        `JEVMAIL_VIP_SENDERS: ${dropped} ${dropped === 1 ? 'entry' : 'entries'} ignored`,
      );
    }
  }

  let scanLimit = DEFAULT_SCAN_LIMIT;
  const limitRaw = get('JEVMAIL_SCAN_LIMIT');
  if (limitRaw !== undefined) {
    const n = /^\d+$/.test(limitRaw) ? Number(limitRaw) : Number.NaN;
    if (Number.isInteger(n) && n >= 1 && n <= MAX_SCAN_LIMIT) scanLimit = n;
    else ignoredSettings.push('JEVMAIL_SCAN_LIMIT: expected a whole number from 1 to 25');
  }

  let logLevel: LogLevel = 'warn';
  const levelRaw = get('JEVMAIL_LOG_LEVEL');
  if (levelRaw !== undefined) {
    if (LOG_LEVELS.includes(levelRaw)) logLevel = levelRaw as LogLevel;
    else ignoredSettings.push('JEVMAIL_LOG_LEVEL: expected error, warn, info or silent');
  }

  return {
    demo: get('JEVMAIL_DEMO') === 'true',
    typesafeApiKey: get('TYPESAFE_API_KEY') ?? null,
    model: get('TYPESAFE_DEFAULT_MODEL') ?? 'jev-1.13.0',
    vipSenders,
    flagP1: get('JEVMAIL_FLAG_P1') === 'true',
    scanLimit,
    dataDir: get('JEVMAIL_DATA_DIR') ?? defaults.dataDir,
    clientId: get('JEVMAIL_CLIENT_ID') ?? defaults.clientId,
    logLevel,
    ignoredSettings,
  };
}
