// Typed client for the JevMail API (/api/*). Attaches the NAA access token, validates
// responses with #contracts schemas, and maps ApiError codes to user-facing messages.

import type { z } from 'zod';
import {
  ApiErrorSchema,
  type ApplyRequest,
  type ApplyResponse,
  ApplyResponseSchema,
  type ErrorCode,
  type ProvisionCategoriesResponse,
  ProvisionCategoriesResponseSchema,
  type PublicConfig,
  PublicConfigSchema,
  type ScanRequest,
  type ScanResponse,
  ScanResponseSchema,
} from '#contracts';

/** API error codes plus the two failures only the client can see. */
export type ClientErrorCode = ErrorCode | 'network_error' | 'invalid_response';

export class ApiClientError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number | null;
  readonly retryAfterSeconds: number | undefined;

  constructor(
    code: ClientErrorCode,
    message: string,
    options: { status?: number | null; retryAfterSeconds?: number; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'ApiClientError';
    this.code = code;
    this.status = options.status ?? null;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export type ApiClientOptions = {
  /**
   * Access token for api://<api-client-id>/access_as_user, or null in demo mode.
   * forceRefresh skips cached tokens; it is used once after an invalid_token response.
   */
  getToken: (options?: { forceRefresh?: boolean }) => Promise<string | null>;
  /** Injected for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
};

export type ApiClient = {
  getConfig(): Promise<PublicConfig>;
  scan(request: ScanRequest): Promise<ScanResponse>;
  apply(request: ApplyRequest): Promise<ApplyResponse>;
  provisionCategories(): Promise<ProvisionCategoriesResponse>;
};

export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function token(forceRefresh: boolean): Promise<string | null> {
    try {
      return await options.getToken(forceRefresh ? { forceRefresh } : undefined);
    } catch (error) {
      if (error instanceof ApiClientError) throw error;
      throw new ApiClientError('auth_required', 'Sign-in failed');
    }
  }

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method: 'GET' | 'POST'; body?: unknown; auth: boolean },
  ): Promise<T> {
    try {
      return await attempt(path, schema, init, false);
    } catch (error) {
      // An expired or revoked token: get a fresh one and retry exactly once.
      if (init.auth && error instanceof ApiClientError && error.code === 'invalid_token') {
        return attempt(path, schema, init, true);
      }
      throw error;
    }
  }

  async function attempt<T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method: 'GET' | 'POST'; body?: unknown; auth: boolean },
    forceRefresh: boolean,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.auth) {
      const bearer = await token(forceRefresh);
      if (bearer) headers.Authorization = `Bearer ${bearer}`;
    }

    let response: Response;
    try {
      response = await doFetch(path, {
        method: init.method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        cache: 'no-store',
        credentials: 'same-origin',
      });
    } catch (cause) {
      throw new ApiClientError('network_error', 'Network request failed', { cause });
    }

    const payload: unknown = await response.json().catch(() => undefined);

    if (!response.ok) {
      const parsed = ApiErrorSchema.safeParse(payload);
      if (parsed.success) {
        const { code, message, retryAfterSeconds } = parsed.data.error;
        throw new ApiClientError(code, message, { status: response.status, retryAfterSeconds });
      }
      throw new ApiClientError(fallbackCode(response.status), `HTTP ${response.status}`, {
        status: response.status,
        retryAfterSeconds: retryAfterHeader(response),
      });
    }

    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiClientError('invalid_response', `Unexpected response from ${path}`, {
        status: response.status,
        cause: parsed.error,
      });
    }
    return parsed.data;
  }

  return {
    getConfig: () => request('/api/config', PublicConfigSchema, { method: 'GET', auth: false }),
    scan: (body) => request('/api/scan', ScanResponseSchema, { method: 'POST', body, auth: true }),
    apply: (body) =>
      request('/api/apply', ApplyResponseSchema, { method: 'POST', body, auth: true }),
    provisionCategories: () =>
      request('/api/categories/provision', ProvisionCategoriesResponseSchema, {
        method: 'POST',
        auth: true,
      }),
  };
}

// Error bodies that aren't ApiErrors usually come from a proxy or a stopped API.
function fallbackCode(status: number): ClientErrorCode {
  if (status === 401) return 'auth_required';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'network_error';
  return 'invalid_response';
}

function retryAfterHeader(response: Response): number | undefined {
  const seconds = Number(response.headers.get('Retry-After'));
  return Number.isInteger(seconds) && seconds > 0 ? seconds : undefined;
}

/** Short, user-facing text for an error code. */
export function errorMessage(code: ClientErrorCode, retryAfterSeconds?: number): string {
  switch (code) {
    case 'bad_request':
      return 'JevMail sent a request the server couldn’t accept. Try again.';
    case 'auth_required':
      return 'Sign in to continue.';
    case 'invalid_token':
      return 'Your sign-in has expired. Sign in again.';
    case 'consent_required':
      return 'JevMail needs permission to read your mail. Ask your admin to approve it.';
    case 'tenant_not_allowed':
      return 'Your organization isn’t enabled for JevMail yet.';
    case 'rate_limited':
      return retryAfterSeconds
        ? `Too many requests. Try again in ${formatSeconds(retryAfterSeconds)}.`
        : 'Too many requests. Try again shortly.';
    case 'scan_cooldown':
      return retryAfterSeconds
        ? `You just scanned. Try again in ${formatSeconds(retryAfterSeconds)}.`
        : 'You just scanned. Try again shortly.';
    case 'not_found':
      return 'That message is no longer in your mailbox.';
    case 'graph_error':
      return 'Outlook didn’t respond as expected. Try again.';
    case 'jev_unavailable':
      return 'Jev is unavailable right now. Try again in a few minutes.';
    case 'internal_error':
      return 'Something went wrong on our side. Try again.';
    case 'network_error':
      return 'Can’t reach JevMail. Check your connection and try again.';
    case 'invalid_response':
      return 'JevMail returned an unexpected response. Try again.';
  }
}

/** User-facing text for any thrown value. */
export function describeError(error: unknown): string {
  if (error instanceof ApiClientError) return errorMessage(error.code, error.retryAfterSeconds);
  return errorMessage('internal_error');
}

function formatSeconds(seconds: number): string {
  const whole = Math.ceil(seconds);
  if (whole < 60) return whole === 1 ? '1 second' : `${whole} seconds`;
  const minutes = Math.ceil(whole / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}
