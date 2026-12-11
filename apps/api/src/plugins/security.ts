// Security baseline: @fastify/helmet with a production Content-Security-Policy (Office.js
// CDN, Microsoft login, Outlook frame ancestors), @fastify/rate-limit, the JSON body
// limit, and Cache-Control: no-store on /api.

import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.ts';
import { AppError } from '../lib/errors.ts';

/** 64 KB: a scan request with 200 maximum-length VIP entries is about 52 KB. */
export const BODY_LIMIT_BYTES = 64 * 1024;
export const RATE_LIMIT = { max: 120, timeWindow: 60_000 } as const;

/**
 * Hosts allowed to frame the task pane: Outlook on the web on its current domains, plus
 * the *.cloud.microsoft domain all Microsoft 365 web hosts are moving to (including
 * outlook.cloud.microsoft). Source: "Requirements for building tabs", Microsoft Learn,
 * https://learn.microsoft.com/en-us/microsoftteams/platform/tabs/how-to/tab-requirements
 * (frame-ancestor table for Outlook and "All hosts (New)", updated 2026-05-29). Desktop
 * Outlook hosts the pane in a WebView with no web ancestor, so it needs no entry.
 */
export const FRAME_ANCESTORS = [
  "'self'",
  'https://outlook.office.com',
  'https://outlook.office365.com',
  'https://*.cloud.microsoft',
] as const;

export const CSP_DIRECTIVES: Record<string, readonly string[]> = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'", 'https://appsforoffice.microsoft.com'],
  scriptSrcAttr: ["'none'"],
  // Fluent UI's Griffel injects <style> elements at runtime.
  styleSrc: ["'self'", "'unsafe-inline'"],
  imgSrc: ["'self'", 'data:'],
  connectSrc: ["'self'", 'https://login.microsoftonline.com'],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: FRAME_ANCESTORS,
  upgradeInsecureRequests: [],
};

export async function registerSecurity(
  app: FastifyInstance,
  config: Pick<Config, 'isProduction'>,
): Promise<void> {
  await app.register(helmet, {
    // The API serves no HTML in development; Vite serves the add-in there.
    contentSecurityPolicy: config.isProduction
      ? {
          useDefaults: false,
          directives: Object.fromEntries(
            Object.entries(CSP_DIRECTIVES).map(([k, v]) => [k, [...v]]),
          ),
        }
      : false,
    // X-Frame-Options can't list several origins and would block Outlook on the web;
    // frame-ancestors replaces it.
    frameguard: false,
  });
  await app.register(rateLimit, {
    ...RATE_LIMIT,
    errorResponseBuilder: (_request, context) =>
      new AppError('rate_limited', 429, 'Too many requests', {
        retryAfterSeconds: Math.max(1, Math.ceil(context.ttl / 1000)),
      }),
  });
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/api')) reply.header('cache-control', 'no-store');
    return payload;
  });
}
