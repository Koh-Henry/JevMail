import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  ApplyRequestSchema,
  ApplyResponseSchema,
  DEFAULT_USER_SETTINGS,
  MAX_SCAN_LIMIT,
  ProvisionCategoriesResponseSchema,
  PublicConfigSchema,
  ScanRequestSchema,
  ScanResponseSchema,
  type TriageResult,
  TriageResultSchema,
  UserSettingsSchema,
} from '../src/index.ts';

const triageResult: TriageResult = {
  messageId: 'AAMkAGI2THVSAAA=',
  subject: 'Contract renewal',
  senderName: 'Dana Lee',
  senderAddress: 'dana@contoso.com',
  receivedAt: '2026-10-13T09:30:00Z',
  preview: 'Can you approve the renewal by Friday?',
  categories: ['Jev · P1 Critical', 'Jev · Needs Reply'],
  priority: 'P1',
  score: 88,
  replyState: 'needs_reply',
  emailType: 'request',
  senderRelationship: 'external',
  review: false,
  confidence: 0.82,
  replyProbability: 0.91,
};

describe('valid payloads', () => {
  it('parses a scan response', () => {
    const response = {
      results: [triageResult],
      errors: [{ messageId: 'AAMkAGI2THVTAAA=', code: 'jev_unavailable' }],
      checked: 2,
      model: 'jev-1.13.0',
      questionSetVersion: 'v1',
      scannedAt: '2026-10-13T09:31:00.123+02:00',
    };
    expect(ScanResponseSchema.parse(response)).toEqual(response);
  });

  it('parses public config for demo and live mode', () => {
    expect(PublicConfigSchema.parse({ mode: 'demo', jevMode: 'mock', auth: null }).auth).toBeNull();
    const live = {
      mode: 'live',
      jevMode: 'live',
      auth: {
        clientId: '7f3c2a1e-4b5d-4c6e-8f90-1a2b3c4d5e6f',
        authority: 'https://login.microsoftonline.com/common',
        apiScope: 'api://7f3c2a1e-4b5d-4c6e-8f90-1a2b3c4d5e6f/access_as_user',
      },
    };
    expect(PublicConfigSchema.parse(live)).toEqual(live);
    expect(PublicConfigSchema.safeParse({ ...live, auth: null }).success).toBe(false);
    expect(
      PublicConfigSchema.safeParse({ mode: 'demo', jevMode: 'mock', auth: live.auth }).success,
    ).toBe(false);
  });

  it('parses apply and provision responses', () => {
    const applied = { categories: ['Jev · P2 High'], flagged: false };
    expect(ApplyResponseSchema.parse(applied)).toEqual(applied);
    const provisioned = { created: ['Jev · P1 Critical'], existing: [] };
    expect(ProvisionCategoriesResponseSchema.parse(provisioned)).toEqual(provisioned);
  });

  it('rejects out-of-range scores and probabilities', () => {
    expect(TriageResultSchema.safeParse({ ...triageResult, score: 101 }).success).toBe(false);
    expect(TriageResultSchema.safeParse({ ...triageResult, score: 50.5 }).success).toBe(false);
    expect(TriageResultSchema.safeParse({ ...triageResult, confidence: 1.1 }).success).toBe(false);
    expect(TriageResultSchema.safeParse({ ...triageResult, replyProbability: -0.1 }).success).toBe(
      false,
    );
  });
});

describe('defaults', () => {
  it('fills user settings defaults', () => {
    expect(UserSettingsSchema.parse({})).toEqual({ vipSenders: [], scanLimit: 10, flagP1: false });
    expect(DEFAULT_USER_SETTINGS).toEqual({ vipSenders: [], scanLimit: 10, flagP1: false });
  });

  it('defaults the apply flag to false', () => {
    const parsed = ApplyRequestSchema.parse({
      messageId: 'abc',
      priority: 'P3',
      replyState: 'none',
    });
    expect(parsed.flag).toBe(false);
  });

  it('leaves optional scan request fields unset', () => {
    expect(ScanRequestSchema.parse({})).toEqual({});
  });
});

describe('scan limit bounds', () => {
  it.each([
    [0, false],
    [1, true],
    [25, true],
    [26, false],
    [2.5, false],
  ])('limit %d is valid: %s', (limit, valid) => {
    expect(ScanRequestSchema.safeParse({ limit }).success).toBe(valid);
    expect(UserSettingsSchema.safeParse({ scanLimit: limit }).success).toBe(valid);
  });

  it('caps the limit at 25', () => {
    expect(MAX_SCAN_LIMIT).toBe(25);
  });
});

describe('VIP senders', () => {
  it('trims and lowercases entries', () => {
    const parsed = UserSettingsSchema.parse({
      vipSenders: ['  CEO@Contoso.com ', '@Fabrikam.COM'],
    });
    expect(parsed.vipSenders).toEqual(['ceo@contoso.com', '@fabrikam.com']);
    expect(ScanRequestSchema.parse({ vipSenders: [' Boss@Example.org'] }).vipSenders).toEqual([
      'boss@example.org',
    ]);
  });

  it.each([
    '',
    '   ',
    'not-an-email',
    'contoso.com',
    '@',
    '@contoso',
    '@-contoso.com',
    'a@b@contoso.com',
    '@@contoso.com',
  ])('rejects %j', (entry) => {
    expect(UserSettingsSchema.safeParse({ vipSenders: [entry] }).success).toBe(false);
    expect(ScanRequestSchema.safeParse({ vipSenders: [entry] }).success).toBe(false);
  });

  it('accepts 200 entries and rejects 201', () => {
    const entries = (n: number) => Array.from({ length: n }, (_, i) => `user${i}@contoso.com`);
    expect(UserSettingsSchema.safeParse({ vipSenders: entries(200) }).success).toBe(true);
    expect(UserSettingsSchema.safeParse({ vipSenders: entries(201) }).success).toBe(false);
    expect(ScanRequestSchema.safeParse({ vipSenders: entries(201) }).success).toBe(false);
  });
});

describe('enums', () => {
  const apply = { messageId: 'abc', priority: 'P1', replyState: 'needs_reply' };

  it('rejects an unknown priority', () => {
    expect(ApplyRequestSchema.safeParse({ ...apply, priority: 'P0' }).success).toBe(false);
    expect(TriageResultSchema.safeParse({ ...triageResult, priority: 'P5' }).success).toBe(false);
  });

  it('rejects an unknown reply state', () => {
    expect(ApplyRequestSchema.safeParse({ ...apply, replyState: 'maybe' }).success).toBe(false);
    expect(TriageResultSchema.safeParse({ ...triageResult, replyState: 'replied' }).success).toBe(
      false,
    );
  });

  it('rejects an unknown error code', () => {
    expect(ApiErrorSchema.safeParse({ error: { code: 'teapot', message: 'no' } }).success).toBe(
      false,
    );
    const scan = {
      results: [],
      errors: [{ messageId: 'abc', code: 'teapot' }],
      checked: 1,
      model: 'jev-1.13.0',
      questionSetVersion: 'v1',
      scannedAt: '2026-10-13T09:31:00Z',
    };
    expect(ScanResponseSchema.safeParse(scan).success).toBe(false);
  });
});

describe('messageId length', () => {
  it.each([
    [0, false],
    [1, true],
    [1000, true],
    [1001, false],
  ])('length %d is valid: %s', (length, valid) => {
    const messageId = 'a'.repeat(length);
    expect(
      ApplyRequestSchema.safeParse({ messageId, priority: 'P2', replyState: 'none' }).success,
    ).toBe(valid);
  });
});

describe('ApiError', () => {
  it('parses with and without retryAfterSeconds', () => {
    const limited = {
      error: { code: 'scan_cooldown', message: 'Try again shortly.', retryAfterSeconds: 30 },
    };
    expect(ApiErrorSchema.parse(limited)).toEqual(limited);
    const plain = { error: { code: 'auth_required', message: 'Sign in first.' } };
    expect(ApiErrorSchema.parse(plain)).toEqual(plain);
  });

  it('rejects a malformed shape', () => {
    expect(ApiErrorSchema.safeParse({ code: 'not_found', message: 'Missing' }).success).toBe(false);
    expect(ApiErrorSchema.safeParse({ error: { code: 'not_found' } }).success).toBe(false);
    const negative = {
      error: { code: 'rate_limited', message: 'Slow down', retryAfterSeconds: -1 },
    };
    expect(ApiErrorSchema.safeParse(negative).success).toBe(false);
  });
});
