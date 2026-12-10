// Reads process.env once and validates it with Zod. Enforces mode rules: DEMO_MODE is
// refused when NODE_ENV=production, and live mode requires the Entra and TypeSafe settings.

import { z } from 'zod';
import { JEV_MODES, type JevMode, MAX_SCAN_LIMIT } from '#contracts';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface EntraConfig {
  addinClientId: string;
  apiClientId: string;
  apiClientSecret: string;
  /** ENTRA_API_SCOPE, or api://<ENTRA_API_CLIENT_ID>/access_as_user. */
  apiScope: string;
  /** Empty means any tenant. */
  allowedTenants: string[];
}

export interface Config {
  nodeEnv: 'development' | 'production';
  isProduction: boolean;
  demoMode: boolean;
  /** Effective Jev mode: always 'mock' in demo mode. */
  jevMode: JevMode;
  logLevel: LogLevel;
  host: string;
  port: number;
  publicOrigin: string;
  /** Null in demo mode. */
  entra: EntraConfig | null;
  typesafe: { apiKey: string | null; defaultModel: string };
  jevConcurrency: number;
  scan: { defaultLimit: number; maxLimit: number; cooldownSeconds: number };
}

export class ConfigError extends Error {
  readonly variables: string[];

  constructor(problems: { variable: string; message: string }[]) {
    super(
      `Invalid configuration:\n${problems.map((p) => `- ${p.variable}: ${p.message}`).join('\n')}`,
    );
    this.name = 'ConfigError';
    this.variables = problems.map((p) => p.variable);
  }
}

const booleanString = z
  .string()
  .transform((value) => value.toLowerCase())
  .pipe(z.enum(['true', 'false', '1', '0'], { error: 'Expected true or false' }))
  .transform((value) => value === 'true' || value === '1');

const int = (min: number, max: number) =>
  z.coerce
    .number({ error: 'Expected an integer' })
    .int({ error: 'Expected an integer' })
    .min(min, { error: `Must be at least ${min}` })
    .max(max, { error: `Must be at most ${max}` });

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production'], { error: 'Expected development or production' })
    .default('development'),
  DEMO_MODE: booleanString.optional(),
  JEV_MODE: z.enum(JEV_MODES, { error: 'Expected live or mock' }).default('live'),
  LOG_LEVEL: z
    .enum(LOG_LEVELS, { error: `Expected one of ${LOG_LEVELS.join(', ')}` })
    .default('info'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: int(1, 65535).default(3001),
  PUBLIC_ORIGIN: z.url({ error: 'Expected a URL' }).default('https://localhost:3000'),
  ENTRA_ADDIN_CLIENT_ID: z.guid({ error: 'Expected a GUID' }).optional(),
  ENTRA_API_CLIENT_ID: z.guid({ error: 'Expected a GUID' }).optional(),
  ENTRA_API_CLIENT_SECRET: z.string().optional(),
  ENTRA_API_SCOPE: z.string().optional(),
  ENTRA_ALLOWED_TENANTS: z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((tenant) => tenant.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.guid({ error: 'Expected comma-separated tenant GUIDs' })))
    .optional(),
  TYPESAFE_API_KEY: z.string().optional(),
  TYPESAFE_DEFAULT_MODEL: z.string().default('jev-1.13.0'),
  JEV_CONCURRENCY: int(1, 16).default(4),
  SCAN_DEFAULT_LIMIT: int(1, MAX_SCAN_LIMIT).default(10),
  SCAN_MAX_LIMIT: int(1, MAX_SCAN_LIMIT).default(MAX_SCAN_LIMIT),
  SCAN_COOLDOWN_SECONDS: int(0, 3600).default(15),
});

type EnvInput = Record<string, string | undefined>;

/** Empty values (KEY= in .env) count as unset. */
function withoutBlanks(env: EnvInput): EnvInput {
  const result: EnvInput = {};
  for (const key of Object.keys(EnvSchema.shape)) {
    const value = env[key]?.trim();
    if (value) result[key] = value;
  }
  return result;
}

export function loadConfig(env: EnvInput = process.env): Config {
  const parsed = EnvSchema.safeParse(withoutBlanks(env), { reportInput: false });
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => ({
        variable: String(issue.path[0] ?? 'environment'),
        message: issue.message,
      })),
    );
  }
  const e = parsed.data;
  const isProduction = e.NODE_ENV === 'production';
  const demoMode = e.DEMO_MODE ?? !isProduction;
  const problems: { variable: string; message: string }[] = [];

  if (demoMode && isProduction) {
    problems.push({ variable: 'DEMO_MODE', message: 'Must not be true when NODE_ENV=production' });
  }
  if (e.SCAN_DEFAULT_LIMIT > e.SCAN_MAX_LIMIT) {
    problems.push({ variable: 'SCAN_DEFAULT_LIMIT', message: 'Must not exceed SCAN_MAX_LIMIT' });
  }
  if (!demoMode) {
    const required = ['ENTRA_ADDIN_CLIENT_ID', 'ENTRA_API_CLIENT_ID', 'ENTRA_API_CLIENT_SECRET'];
    if (e.JEV_MODE === 'live') required.push('TYPESAFE_API_KEY');
    for (const variable of required) {
      if (e[variable as keyof typeof e] === undefined) {
        problems.push({ variable, message: 'Required in live mode' });
      }
    }
  }
  if (problems.length > 0) throw new ConfigError(problems);

  const entra =
    !demoMode && e.ENTRA_ADDIN_CLIENT_ID && e.ENTRA_API_CLIENT_ID && e.ENTRA_API_CLIENT_SECRET
      ? {
          addinClientId: e.ENTRA_ADDIN_CLIENT_ID,
          apiClientId: e.ENTRA_API_CLIENT_ID,
          apiClientSecret: e.ENTRA_API_CLIENT_SECRET,
          apiScope: e.ENTRA_API_SCOPE ?? `api://${e.ENTRA_API_CLIENT_ID}/access_as_user`,
          allowedTenants: e.ENTRA_ALLOWED_TENANTS ?? [],
        }
      : null;

  return {
    nodeEnv: e.NODE_ENV,
    isProduction,
    demoMode,
    jevMode: demoMode ? 'mock' : e.JEV_MODE,
    logLevel: e.LOG_LEVEL,
    host: e.API_HOST,
    port: e.API_PORT,
    publicOrigin: e.PUBLIC_ORIGIN,
    entra,
    typesafe: { apiKey: e.TYPESAFE_API_KEY ?? null, defaultModel: e.TYPESAFE_DEFAULT_MODEL },
    jevConcurrency: e.JEV_CONCURRENCY,
    scan: {
      defaultLimit: e.SCAN_DEFAULT_LIMIT,
      maxLimit: e.SCAN_MAX_LIMIT,
      cooldownSeconds: e.SCAN_COOLDOWN_SECONDS,
    },
  };
}
