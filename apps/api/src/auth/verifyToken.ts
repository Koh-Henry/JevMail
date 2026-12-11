// Validates Entra v2 access tokens with jose: RS256 signature against the Entra JWKS,
// aud = API client ID, iss = https://login.microsoftonline.com/{tid}/v2.0, ver 2.0,
// scp contains access_as_user, azp = the JevMail add-in, and the optional tenant
// allow-list.

import { createRemoteJWKSet, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from 'jose';
import { AppError } from '../lib/errors.ts';

export const ENTRA_JWKS_URL = 'https://login.microsoftonline.com/common/discovery/v2.0/keys';
export const REQUIRED_SCOPE = 'access_as_user';
export const CLOCK_TOLERANCE_SECONDS = 60;
/** The tenant of personal Microsoft accounts; JevMail is for work and school accounts. */
export const CONSUMER_TENANT_ID = '9188040d-6c67-4c5b-b112-36a304b66dad';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VerifiedToken {
  tenantId: string;
  /** The user's object ID (oid). */
  userId: string;
}

export type TokenVerifier = (token: string) => Promise<VerifiedToken>;

export interface TokenVerifierOptions {
  apiClientId: string;
  addinClientId: string;
  /** Empty means any tenant. */
  allowedTenants: readonly string[];
  /** Defaults to Entra's published signing keys. */
  jwks?: JWTVerifyGetKey;
}

const invalidToken = () => new AppError('invalid_token', 401, 'Invalid access token');

/** Extracts the token from `Authorization: Bearer <token>`; 401 auth_required otherwise. */
export function bearerToken(header: string | undefined): string {
  const match = /^Bearer[ ]+([A-Za-z0-9\-_.~+/]+=*)\s*$/i.exec(header ?? '');
  if (!match?.[1]) throw new AppError('auth_required', 401, 'Sign-in required');
  return match[1];
}

function hasScope(payload: JWTPayload, scope: string): boolean {
  return typeof payload.scp === 'string' && payload.scp.split(' ').includes(scope);
}

export function createTokenVerifier(options: TokenVerifierOptions): TokenVerifier {
  const jwks = options.jwks ?? createRemoteJWKSet(new URL(ENTRA_JWKS_URL));
  const allowed = new Set(options.allowedTenants.map((t) => t.toLowerCase()));

  return async (token) => {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, jwks, {
        algorithms: ['RS256'],
        audience: options.apiClientId,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        requiredClaims: ['exp', 'iss', 'tid', 'oid'],
      }));
    } catch {
      throw invalidToken();
    }

    const { tid, oid } = payload;
    if (typeof tid !== 'string' || !GUID.test(tid) || tid.toLowerCase() === CONSUMER_TENANT_ID) {
      throw invalidToken();
    }
    if (
      payload.iss !== `https://login.microsoftonline.com/${tid}/v2.0` ||
      payload.ver !== '2.0' ||
      !hasScope(payload, REQUIRED_SCOPE) ||
      typeof oid !== 'string' ||
      !oid ||
      payload.azp !== options.addinClientId
    ) {
      throw invalidToken();
    }
    if (allowed.size > 0 && !allowed.has(tid.toLowerCase())) {
      throw new AppError(
        'tenant_not_allowed',
        403,
        'Your organization is not allowed to use JevMail',
      );
    }
    return { tenantId: tid, userId: oid };
  };
}
