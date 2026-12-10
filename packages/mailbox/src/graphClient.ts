// Thin fetch wrapper for https://graph.microsoft.com/v1.0: Prefer IdType="ImmutableId",
// a timeout per attempt, Retry-After handling for 429/503/504, and at most 4 concurrent
// requests per client. Graph error text never reaches responses or logs.

import { createLimiter } from '#common';
import { MailboxError } from './errors.ts';

export const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
export const GRAPH_TIMEOUT_MS = 15_000;
export const GRAPH_MAX_RETRIES = 2;
export const GRAPH_MAX_RETRY_WAIT_MS = 30_000;
const RETRY_STATUSES = new Set([429, 503, 504]);
/** Used when a retryable response has no usable Retry-After header. */
const DEFAULT_RETRY_MS = 1000;

export interface GraphClient {
  /** Parsed JSON body, or null on 404. Accepts a relative path or an @odata.nextLink. */
  get<T>(path: string, options?: { bodyAsText?: boolean }): Promise<T | null>;
  /** False on 404. */
  patch(path: string, body: unknown): Promise<boolean>;
  /** 'conflict' on 409 (for example a name that already exists), 'not_found' on 404. */
  post(path: string, body: unknown): Promise<'created' | 'conflict' | 'not_found'>;
  /** Parsed JSON body of a successful POST, or null on 404. */
  postJson<T>(path: string, body: unknown): Promise<T | null>;
}

export interface GraphClientOptions {
  getToken: () => Promise<string>;
  fetch?: typeof fetch;
  maxConcurrent?: number;
  /** Injected in tests so retries don't wait. */
  sleep?: (ms: number) => Promise<void>;
}

const graphError = () => new MailboxError('graph_error', 'Microsoft Graph request failed');

const BASE = new URL(GRAPH_BASE);

/** Resolves a relative path or a nextLink, refusing anything outside GRAPH_BASE. */
export function resolveGraphUrl(path: string): string {
  const absolute = path.startsWith('https://');
  if (!absolute && (!path.startsWith('/') || path.startsWith('//'))) throw graphError();
  const url = new URL(absolute ? path : `${GRAPH_BASE}${path}`);
  if (url.origin !== BASE.origin || !url.pathname.startsWith(`${BASE.pathname}/`)) {
    throw graphError();
  }
  return url.href;
}

/** Retry-After in milliseconds (seconds or an HTTP date), or null when absent or invalid. */
function retryAfterMs(header: string | null, now: number): number | null {
  if (!header) return null;
  if (/^\d+$/.test(header.trim())) return Number(header.trim()) * 1000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function parseJson<T>(response: Response | null): Promise<T | null> {
  if (!response) return null;
  try {
    return (await response.json()) as T;
  } catch {
    throw graphError();
  }
}

async function isMalformedId(response: Response): Promise<boolean> {
  try {
    const body = (await response.json()) as { error?: { code?: unknown } };
    return body?.error?.code === 'ErrorInvalidIdMalformed';
  } catch {
    return false;
  }
}

export function createGraphClient(options: GraphClientOptions): GraphClient {
  const { getToken, maxConcurrent = 4, sleep = defaultSleep } = options;
  const fetchFn = options.fetch ?? fetch;
  const limit = createLimiter(maxConcurrent);

  async function send(
    method: 'GET' | 'PATCH' | 'POST',
    path: string,
    body?: unknown,
    bodyAsText = false,
  ): Promise<Response | null> {
    const url = resolveGraphUrl(path);
    const token = await getToken();
    const headers: Record<string, string> = {
      authorization: `Bearer ${token}`,
      accept: 'application/json',
      prefer: bodyAsText
        ? 'IdType="ImmutableId", outlook.body-content-type="text"'
        : 'IdType="ImmutableId"',
    };
    if (body !== undefined) headers['content-type'] = 'application/json';

    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await limit(() =>
          fetchFn(url, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
          }),
        );
      } catch {
        throw graphError();
      }
      if (response.ok) return response;
      if (response.status === 404) return null;
      // A garbled message ID gets a 400 with this code; to callers it is just not found.
      if (response.status === 400 && (await isMalformedId(response))) return null;
      // A POST retried after a 503/504 may find its own earlier attempt already applied.
      if (method === 'POST' && response.status === 409) return response;
      if (!RETRY_STATUSES.has(response.status) || attempt >= GRAPH_MAX_RETRIES) throw graphError();
      const wait =
        retryAfterMs(response.headers.get('retry-after'), Date.now()) ?? DEFAULT_RETRY_MS;
      // Waiting less than Graph asked for would only fail again.
      if (wait > GRAPH_MAX_RETRY_WAIT_MS) throw graphError();
      await response.body?.cancel();
      await sleep(wait);
    }
  }

  return {
    async get<T>(path: string, options?: { bodyAsText?: boolean }) {
      return parseJson<T>(await send('GET', path, undefined, options?.bodyAsText));
    },
    async patch(path, body) {
      const response = await send('PATCH', path, body);
      await response?.body?.cancel();
      return response !== null;
    },
    async postJson<T>(path: string, body: unknown) {
      const response = await send('POST', path, body);
      // A 409 is not a result here: there is nothing to parse.
      if (response?.status === 409) throw graphError();
      return parseJson<T>(response);
    },
    async post(path, body) {
      const response = await send('POST', path, body);
      await response?.body?.cancel();
      if (!response) return 'not_found';
      return response.status === 409 ? 'conflict' : 'created';
    },
  };
}
