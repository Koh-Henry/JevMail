import { describe, expect, it } from 'vitest';
import { ERROR_CODES, type ScanResponse } from '#contracts';
import { ApiClientError, createApiClient, describeError, errorMessage } from '../src/api/client.ts';

type Call = { url: string; init: RequestInit | undefined };

function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return respond();
  };
  return { fetch, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const scanResponse: ScanResponse = {
  results: [
    {
      messageId: 'AAMk1',
      subject: 'Budget sign-off',
      senderName: 'Dana Lee',
      senderAddress: 'dana@contoso.com',
      receivedAt: '2026-10-13T09:30:00Z',
      preview: 'Can you approve this today?',
      categories: [],
      priority: 'P1',
      score: 88,
      replyState: 'needs_reply',
      emailType: 'request',
      senderRelationship: 'vip',
      review: false,
      confidence: 0.82,
      replyProbability: 0.91,
    },
  ],
  errors: [],
  checked: 1,
  model: 'jev-1.13.0',
  questionSetVersion: 'v1',
  scannedAt: '2026-10-13T09:31:00Z',
};

async function rejection(promise: Promise<unknown>): Promise<ApiClientError> {
  const error = await promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiClientError);
  return error as ApiClientError;
}

describe('createApiClient', () => {
  it('parses a valid scan response and sends the request body', async () => {
    const { fetch, calls } = fakeFetch(() => json(scanResponse));
    const client = createApiClient({ getToken: async () => null, fetch });
    await expect(client.scan({ limit: 5 })).resolves.toEqual(scanResponse);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('/api/scan');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ limit: 5 }));
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('attaches a bearer token when one is available', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json({ categories: ['Jev · P1 Critical'], flagged: true }),
    );
    const client = createApiClient({ getToken: async () => 'token-123', fetch });
    await expect(
      client.apply({ messageId: 'AAMk1', priority: 'P1', replyState: 'none', flag: true }),
    ).resolves.toEqual({ categories: ['Jev · P1 Critical'], flagged: true });
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer token-123');
  });

  it('loads public config with GET', async () => {
    const { fetch, calls } = fakeFetch(() => json({ mode: 'demo', jevMode: 'mock', auth: null }));
    const client = createApiClient({ getToken: async () => 'unused', fetch });
    await expect(client.getConfig()).resolves.toEqual({
      mode: 'demo',
      jevMode: 'mock',
      auth: null,
    });
    expect(calls[0]?.url).toBe('/api/config');
    expect(calls[0]?.init?.method).toBe('GET');
  });

  it('turns an ApiError into an ApiClientError', async () => {
    const body = { error: { code: 'scan_cooldown', message: 'Slow down', retryAfterSeconds: 42 } };
    const { fetch } = fakeFetch(() => json(body, 429));
    const client = createApiClient({ getToken: async () => null, fetch });
    const error = await rejection(client.scan({}));
    expect(error.code).toBe('scan_cooldown');
    expect(error.message).toBe('Slow down');
    expect(error.retryAfterSeconds).toBe(42);
    expect(error.status).toBe(429);
  });

  it('rejects a malformed success response', async () => {
    const { fetch } = fakeFetch(() => json({ ...scanResponse, checked: 'one' }));
    const client = createApiClient({ getToken: async () => null, fetch });
    const error = await rejection(client.scan({}));
    expect(error.code).toBe('invalid_response');
  });

  it('handles non-JSON error bodies and network failures', async () => {
    const proxy = fakeFetch(() => new Response('<html>Bad gateway</html>', { status: 502 }));
    const proxyError = await rejection(
      createApiClient({ getToken: async () => null, fetch: proxy.fetch }).getConfig(),
    );
    expect(proxyError.code).toBe('network_error');
    expect(proxyError.status).toBe(502);

    const offline = fakeFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    const offlineError = await rejection(
      createApiClient({ getToken: async () => null, fetch: offline.fetch }).getConfig(),
    );
    expect(offlineError.code).toBe('network_error');
    expect(offlineError.status).toBeNull();
  });
});

describe('errorMessage', () => {
  it('has a message for every API error code', () => {
    for (const code of ERROR_CODES) {
      expect(errorMessage(code).length).toBeGreaterThan(0);
    }
    expect(errorMessage('network_error')).toMatch(/connection/);
    expect(errorMessage('invalid_response')).toMatch(/unexpected/);
  });

  it('includes the wait time for scan_cooldown', () => {
    expect(errorMessage('scan_cooldown', 30)).toContain('30 seconds');
    expect(errorMessage('scan_cooldown', 1)).toContain('1 second');
    expect(errorMessage('scan_cooldown', 90)).toContain('2 minutes');
    expect(errorMessage('scan_cooldown')).toContain('shortly');
  });

  it('describes unknown errors generically', () => {
    expect(describeError(new Error('boom'))).toBe(errorMessage('internal_error'));
    expect(describeError(new ApiClientError('consent_required', 'x'))).toBe(
      errorMessage('consent_required'),
    );
  });
});

describe('token refresh', () => {
  const invalidToken = () => json({ error: { code: 'invalid_token', message: 'Expired' } }, 401);

  function sequence(...responses: Array<() => Response>) {
    let index = 0;
    return fakeFetch(() => {
      const next = responses[Math.min(index, responses.length - 1)];
      index += 1;
      return (next as () => Response)();
    });
  }

  function tokens() {
    const requests: Array<{ forceRefresh?: boolean } | undefined> = [];
    const getToken = async (options?: { forceRefresh?: boolean }) => {
      requests.push(options);
      return options?.forceRefresh ? 'fresh-token' : 'cached-token';
    };
    return { getToken, requests };
  }

  const bearer = (call: Call | undefined) =>
    (call?.init?.headers as Record<string, string> | undefined)?.Authorization;

  it('retries invalid_token once with a forced refresh', async () => {
    const { fetch, calls } = sequence(invalidToken, () => json(scanResponse));
    const { getToken, requests } = tokens();
    const client = createApiClient({ getToken, fetch });
    await expect(client.scan({})).resolves.toEqual(scanResponse);
    expect(calls).toHaveLength(2);
    expect(requests).toEqual([undefined, { forceRefresh: true }]);
    expect(bearer(calls[0])).toBe('Bearer cached-token');
    expect(bearer(calls[1])).toBe('Bearer fresh-token');
  });

  it('gives up after the single retry', async () => {
    const { fetch, calls } = sequence(invalidToken);
    const client = createApiClient({ getToken: tokens().getToken, fetch });
    const error = await rejection(client.scan({}));
    expect(error.code).toBe('invalid_token');
    expect(calls).toHaveLength(2);
  });

  it.each(['auth_required', 'consent_required', 'rate_limited', 'internal_error'])(
    'does not retry %s',
    async (code) => {
      const { fetch, calls } = sequence(() => json({ error: { code, message: 'No' } }, 401));
      const { getToken, requests } = tokens();
      const client = createApiClient({ getToken, fetch });
      expect((await rejection(client.scan({}))).code).toBe(code);
      expect(calls).toHaveLength(1);
      expect(requests).toEqual([undefined]);
    },
  );

  it('never retries or asks for a token on unauthenticated requests', async () => {
    const { fetch, calls } = sequence(invalidToken);
    const { getToken, requests } = tokens();
    const client = createApiClient({ getToken, fetch });
    expect((await rejection(client.getConfig())).code).toBe('invalid_token');
    expect(calls).toHaveLength(1);
    expect(requests).toEqual([]);
  });

  it('turns a non-API token failure into auth_required', async () => {
    const { fetch, calls } = sequence(() => json(scanResponse));
    const client = createApiClient({
      getToken: async () => {
        throw new Error('MSAL internals');
      },
      fetch,
    });
    const error = await rejection(client.scan({}));
    expect(error.code).toBe('auth_required');
    expect(error.message).toBe('Sign-in failed');
    expect(calls).toHaveLength(0);
  });
});

describe('provisionCategories', () => {
  it('posts with a token and parses the response', async () => {
    const body = { created: ['Jev · P1 Critical'], existing: ['Jev · Needs Reply'] };
    const { fetch, calls } = fakeFetch(() => json(body));
    const client = createApiClient({ getToken: async () => 'token-1', fetch });
    await expect(client.provisionCategories()).resolves.toEqual(body);
    expect(calls[0]?.url).toBe('/api/categories/provision');
    expect(calls[0]?.init?.method).toBe('POST');
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer token-1');
  });

  it('rejects a malformed response', async () => {
    const { fetch } = fakeFetch(() => json({ created: 'all' }));
    const client = createApiClient({ getToken: async () => null, fetch });
    expect((await rejection(client.provisionCategories())).code).toBe('invalid_response');
  });

  it('surfaces consent_required', async () => {
    const { fetch } = fakeFetch(() =>
      json({ error: { code: 'consent_required', message: 'Needs MailboxSettings' } }, 403),
    );
    const client = createApiClient({ getToken: async () => 't', fetch });
    expect((await rejection(client.provisionCategories())).code).toBe('consent_required');
  });
});
