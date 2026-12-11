// pino options: JSON in production, pino-pretty in development, and redaction of auth
// headers and all mail fields (subjects, previews, addresses).

import type { FastifyServerOptions } from 'fastify';
import type { Config } from '../config.ts';

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  // Defense in depth: route code never logs mail, but if an object slips through, these
  // fields are censored at the top level and one level down.
  ...[
    'subject',
    'preview',
    'bodyPreview',
    'senderName',
    'senderAddress',
    'address',
    'token',
  ].flatMap((field) => [field, `*.${field}`]),
];

export function loggerOptions(
  config: Pick<Config, 'logLevel' | 'isProduction'>,
): FastifyServerOptions['logger'] {
  const options = { level: config.logLevel, redact: { paths: REDACT_PATHS, censor: '[redacted]' } };
  if (config.isProduction || config.logLevel === 'silent') return options;
  return {
    ...options,
    transport: {
      target: 'pino-pretty',
      options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
    },
  };
}
