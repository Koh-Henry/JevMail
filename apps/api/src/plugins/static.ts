// Production only: serves the built add-in (dist/addin) from the same origin as /api,
// with cache headers per file type. Missing files fall through to the API 404 handler.

import { existsSync } from 'node:fs';
import { basename, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/** <repo>/dist/addin, resolved from this file (apps/api/src/plugins). */
export const DEFAULT_STATIC_ROOT = fileURLToPath(
  new URL('../../../../dist/addin/', import.meta.url),
);
export const ENTRY_PAGE = 'taskpane.html';

export const CACHE_NO_CACHE = 'no-cache';
export const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable';
export const CACHE_ICON = 'public, max-age=86400';

const ICON = /^icon-\d+\.png$/;
// Vite appends an 8-character base64url content hash: taskpane-0eZqgz_D.js.
const HASHED = /-[A-Za-z0-9_-]{8}\.(?:js|mjs|css|map|woff2?|svg|png|jpe?g|webp|gif)$/;

/** The Cache-Control value for a file under the static root. */
export function cacheControlFor(root: string, filePath: string): string {
  const name = basename(filePath);
  const inAssets = filePath.startsWith(join(root, 'assets') + sep);
  if (inAssets && ICON.test(name)) return CACHE_ICON;
  if (inAssets && HASHED.test(name)) return CACHE_IMMUTABLE;
  return CACHE_NO_CACHE;
}

export class MissingBuildError extends Error {
  constructor(root: string) {
    super(
      `${join(root, ENTRY_PAGE)} not found. Run "npm run build" before starting in production.`,
    );
    this.name = 'MissingBuildError';
  }
}

export async function registerStatic(
  app: FastifyInstance,
  root = DEFAULT_STATIC_ROOT,
): Promise<void> {
  if (!existsSync(join(root, ENTRY_PAGE))) throw new MissingBuildError(root);

  await app.register(fastifyStatic, {
    root,
    prefix: '/',
    index: false,
    list: false,
    redirect: false,
    dotfiles: 'ignore',
    // Directories and dotfiles fall through to the API 404 rather than send's 403.
    allowedPath: (pathName) =>
      !pathName.endsWith('/') && !pathName.split('/').some((part) => part.startsWith('.')),
    cacheControl: false,
    setHeaders: (reply, filePath) => {
      reply.header('cache-control', cacheControlFor(root, filePath));
    },
  });
  app.get('/', async (_request, reply) => reply.redirect(`/${ENTRY_PAGE}`, 302));
}
