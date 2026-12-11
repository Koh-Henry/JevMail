// On-Behalf-Of exchange with MSAL Node: one ConfidentialClientApplication per tenant
// (bounded LRU). Returns Graph tokens for Mail.ReadWrite + User.Read, or
// MailboxSettings.ReadWrite for category provisioning.

import {
  type AuthenticationResult,
  ConfidentialClientApplication,
  type Configuration,
  InteractionRequiredAuthError,
  type OnBehalfOfRequest,
} from '@azure/msal-node';
import { AppError } from '../lib/errors.ts';
import type { Identity } from '../plugins/auth.ts';

export const MAIL_SCOPES = [
  'https://graph.microsoft.com/Mail.ReadWrite',
  'https://graph.microsoft.com/User.Read',
] as const;
export const SETTINGS_SCOPES = ['https://graph.microsoft.com/MailboxSettings.ReadWrite'] as const;

export interface OboClient {
  acquireTokenOnBehalfOf(request: OnBehalfOfRequest): Promise<AuthenticationResult | null>;
}
export type OboClientFactory = (configuration: Configuration) => OboClient;

/** Returns a Graph access token for the identity's user. Never log the result. */
export type OboTokenProvider = (identity: Identity, scopes: readonly string[]) => Promise<string>;

export interface OboOptions {
  apiClientId: string;
  apiClientSecret: string;
  /** Tenants whose MSAL client (and its token cache) is kept. */
  cacheSize?: number;
  createClient?: OboClientFactory;
}

const CONSENT_CODES = new Set(['invalid_grant', 'consent_required', 'interaction_required']);

function isConsentError(error: unknown): boolean {
  if (error instanceof InteractionRequiredAuthError) return true;
  const { errorCode, subError, errorMessage, message } = (error ?? {}) as Record<string, unknown>;
  if ([errorCode, subError].some((code) => typeof code === 'string' && CONSENT_CODES.has(code))) {
    return true;
  }
  return [errorMessage, message].some(
    (text) => typeof text === 'string' && text.includes('AADSTS65001'),
  );
}

const defaultFactory: OboClientFactory = (configuration) =>
  new ConfidentialClientApplication(configuration);

export function createOboTokenProvider(options: OboOptions): OboTokenProvider {
  const { apiClientId, apiClientSecret, cacheSize = 100, createClient = defaultFactory } = options;
  // Map iteration order is insertion order, so the first key is the least recently used.
  const clients = new Map<string, OboClient>();

  const clientFor = (tenantId: string): OboClient => {
    const cached = clients.get(tenantId);
    if (cached) {
      clients.delete(tenantId);
      clients.set(tenantId, cached);
      return cached;
    }
    const client = createClient({
      auth: {
        clientId: apiClientId,
        clientSecret: apiClientSecret,
        authority: `https://login.microsoftonline.com/${tenantId}`,
      },
      // MSAL's logger stays off: its messages can include account details.
      system: { loggerOptions: { loggerCallback: () => {}, piiLoggingEnabled: false } },
    });
    clients.set(tenantId, client);
    if (clients.size > cacheSize) {
      const oldest = clients.keys().next().value;
      if (oldest !== undefined) clients.delete(oldest);
    }
    return client;
  };

  return async (identity, scopes) => {
    let result: AuthenticationResult | null;
    try {
      result = await clientFor(identity.tenantId).acquireTokenOnBehalfOf({
        oboAssertion: identity.accessToken,
        scopes: [...scopes],
      });
    } catch (error) {
      if (isConsentError(error)) {
        throw new AppError(
          'consent_required',
          403,
          'Consent is required for JevMail to read your mail',
        );
      }
      throw new AppError('graph_error', 502, 'Could not get access to Microsoft Graph');
    }
    if (!result?.accessToken) {
      throw new AppError('graph_error', 502, 'Could not get access to Microsoft Graph');
    }
    return result.accessToken;
  };
}
