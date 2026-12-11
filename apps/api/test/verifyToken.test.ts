import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, UnsecuredJWT } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  bearerToken,
  CONSUMER_TENANT_ID,
  createTokenVerifier,
  type TokenVerifier,
} from '../src/auth/verifyToken.ts';
import { AppError } from '../src/lib/errors.ts';

const API = '22222222-2222-4222-8222-222222222222';
const ADDIN = '11111111-1111-4111-8111-111111111111';
const TID = '33333333-3333-4333-8333-333333333333';
const OTHER_TID = '44444444-4444-4444-8444-444444444444';
const OID = '55555555-5555-4555-8555-555555555555';
const KID = 'test-key';

type Claims = Record<string, unknown>;

let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = await exportJWK(pair.publicKey);
  jwks = createLocalJWKSet({ keys: [{ ...jwk, kid: KID, alg: 'RS256', use: 'sig' }] });
});

const validClaims = (): Claims => ({
  aud: API,
  iss: `https://login.microsoftonline.com/${TID}/v2.0`,
  tid: TID,
  oid: OID,
  azp: ADDIN,
  scp: 'access_as_user',
  ver: '2.0',
});

async function sign(overrides: Claims = {}, expiresIn: string | number = '1h'): Promise<string> {
  const claims = { ...validClaims(), ...overrides };
  for (const [key, value] of Object.entries(claims)) if (value === undefined) delete claims[key];
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: KID, typ: 'JWT' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(privateKey);
}

function verifier(allowedTenants: string[] = []): TokenVerifier {
  return createTokenVerifier({ apiClientId: API, addinClientId: ADDIN, allowedTenants, jwks });
}

async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return `${error.statusCode} ${error.code}`;
    throw error;
  }
  return 'ok';
}

describe('createTokenVerifier', () => {
  it('accepts a valid token', async () => {
    expect(await verifier()(await sign())).toEqual({ tenantId: TID, userId: OID });
  });

  it('accepts scp lists that include access_as_user', async () => {
    const token = await sign({ scp: 'User.Read access_as_user' });
    expect(await errorCode(verifier()(token))).toBe('ok');
  });

  it.each<[string, Claims]>([
    ['wrong audience', { aud: 'api://something-else' }],
    ['a v1 issuer', { iss: `https://sts.windows.net/${TID}/` }],
    [
      'an issuer for another tenant',
      { iss: `https://login.microsoftonline.com/${OTHER_TID}/v2.0` },
    ],
    ['a v1 token', { ver: '1.0' }],
    ['missing scp', { scp: undefined }],
    ['wrong scp', { scp: 'User.Read' }],
    ['a scope that only contains the name', { scp: 'access_as_user_admin' }],
    ['wrong azp', { azp: '66666666-6666-4666-8666-666666666666' }],
    ['missing azp', { azp: undefined }],
    ['missing oid', { oid: undefined }],
    ['a non-GUID tid', { tid: 'common', iss: 'https://login.microsoftonline.com/common/v2.0' }],
    [
      'a personal-account tenant',
      {
        tid: CONSUMER_TENANT_ID,
        iss: `https://login.microsoftonline.com/${CONSUMER_TENANT_ID}/v2.0`,
      },
    ],
  ])('rejects %s with 401 invalid_token', async (_name, overrides) => {
    expect(await errorCode(verifier()(await sign(overrides)))).toBe('401 invalid_token');
  });

  it('rejects an expired token, beyond the 60-second tolerance', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect(await errorCode(verifier()(await sign({}, now - 120)))).toBe('401 invalid_token');
    expect(await errorCode(verifier()(await sign({}, now - 30)))).toBe('ok');
  });

  it('rejects an HS256 token', async () => {
    const token = await new SignJWT(validClaims())
      .setProtectedHeader({ alg: 'HS256', kid: KID })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('a-shared-secret-that-is-long-enough!'));
    expect(await errorCode(verifier()(token))).toBe('401 invalid_token');
  });

  it('rejects an unsigned token', async () => {
    const token = new UnsecuredJWT(validClaims()).setExpirationTime('1h').encode();
    expect(await errorCode(verifier()(token))).toBe('401 invalid_token');
  });

  it('rejects a token signed by another key', async () => {
    const other = await generateKeyPair('RS256');
    const token = await new SignJWT(validClaims())
      .setProtectedHeader({ alg: 'RS256', kid: KID })
      .setExpirationTime('1h')
      .sign(other.privateKey);
    expect(await errorCode(verifier()(token))).toBe('401 invalid_token');
  });

  it('rejects garbage', async () => {
    expect(await errorCode(verifier()('not.a.jwt'))).toBe('401 invalid_token');
  });

  it('applies a non-empty tenant allow-list, ignoring case', async () => {
    const token = await sign();
    expect(await errorCode(verifier([TID.toUpperCase()])(token))).toBe('ok');
    expect(await errorCode(verifier([OTHER_TID])(token))).toBe('403 tenant_not_allowed');
  });

  it('checks the signature before the allow-list', async () => {
    const forged = new UnsecuredJWT(validClaims()).setExpirationTime('1h').encode();
    expect(await errorCode(verifier([OTHER_TID])(forged))).toBe('401 invalid_token');
  });
});

describe('bearerToken', () => {
  it('extracts the token', () => {
    expect(bearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(bearerToken('bearer abc.def.ghi')).toBe('abc.def.ghi');
  });

  it.each([undefined, '', 'Bearer', 'Bearer ', 'Basic abc', 'bearer', 'Bearer a b'])(
    'rejects %j with 401 auth_required',
    (header) => {
      expect(() => bearerToken(header)).toThrow(
        expect.objectContaining({ code: 'auth_required', statusCode: 401 }),
      );
    },
  );
});
