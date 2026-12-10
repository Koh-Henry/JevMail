// Nested app authentication with MSAL.js (createNestablePublicClientApplication).
// Requests tokens only for api://<api-client-id>/access_as_user, never for Graph.
// Silent first, popup on InteractionRequiredAuthError; reports clients without
// NestedAppAuth 1.1 so the UI can ask the user to update Outlook.

import type { Configuration, IPublicClientApplication } from '@azure/msal-browser';
import { ApiClientError } from '../api/client.ts';

/** The part of the MSAL client JevMail uses; tests pass a fake. */
export type NaaClient = Pick<IPublicClientApplication, 'acquireTokenSilent' | 'acquireTokenPopup'>;

export type NaaAuthOptions = {
  clientId: string;
  authority: string;
  apiScope: string;
  /** Defaults to MSAL's createNestablePublicClientApplication, loaded on first use. */
  createPca?: (configuration: Configuration) => Promise<NaaClient>;
};

export type NaaAuth = {
  getToken(options?: { forceRefresh?: boolean }): Promise<string>;
};

// Loaded lazily so demo mode never downloads MSAL.
async function createNestablePca(configuration: Configuration): Promise<NaaClient> {
  const { createNestablePublicClientApplication } = await import('@azure/msal-browser');
  return createNestablePublicClientApplication(configuration);
}

// Checked by name so this module doesn't pull MSAL into the main bundle.
function isInteractionRequired(error: unknown): boolean {
  return error instanceof Error && error.name === 'InteractionRequiredAuthError';
}

// MSAL error text can include account and tenant details, so it never reaches the UI.
const signInFailed = () => new ApiClientError('auth_required', 'Sign-in failed');

export function createNaaAuth(options: NaaAuthOptions): NaaAuth {
  const createPca = options.createPca ?? createNestablePca;
  const scopes = [options.apiScope];
  let pca: Promise<NaaClient> | undefined;

  function client(): Promise<NaaClient> {
    // One initialization shared by concurrent callers; a failed one is retried next time.
    pca ??= createPca({
      auth: { clientId: options.clientId, authority: options.authority },
      cache: { cacheLocation: 'localStorage' },
    }).catch((error: unknown) => {
      pca = undefined;
      throw error;
    });
    return pca;
  }

  return {
    async getToken({ forceRefresh = false } = {}) {
      let app: NaaClient;
      try {
        app = await client();
      } catch {
        throw signInFailed();
      }
      try {
        const result = await app.acquireTokenSilent({ scopes, forceRefresh });
        if (result.accessToken) return result.accessToken;
      } catch (error) {
        if (!isInteractionRequired(error)) throw signInFailed();
      }
      try {
        const result = await app.acquireTokenPopup({ scopes });
        if (result.accessToken) return result.accessToken;
      } catch {
        // Includes the user closing the sign-in window.
      }
      throw signInFailed();
    },
  };
}
