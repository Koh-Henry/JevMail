# ADR-0003: XML manifest with nested app authentication

**Status:** Proposed
**Date:** 2026-10-13
**Deciders:** JevMail project owner

## Context

- Outlook add-ins use either the **add-in only manifest** (XML) or the **unified manifest for Microsoft 365** (JSON). Microsoft Learn (updated September 2026) lists the unified manifest as supported in Outlook on the web, new Outlook for Windows and classic Outlook for Windows (Version 2307+), but **not in Outlook on Mac or Office on mobile**. Microsoft's advice for those users is to ship an XML-manifest version.
- Exchange Online's legacy user identity and callback tokens are turned off. Microsoft's supported path for user identity and delegated access is MSAL with **nested app authentication (NAA)**.
- NAA (requirement set NestedAppAuth 1.1) is generally available in Outlook on the web, Windows (all channels), Mac, iOS and Android. It isn't available for Outlook.com or Gmail mailboxes, which are out of scope for a work and school product.
- The MVP used an XML manifest and NAA, and planned an Office dialog fallback for clients without NAA.

## Decision

1. Ship an **XML add-in only manifest** with a Message Read button that opens the task pane, using VersionOverrides 1.1 and `SupportsNoItemContext`. This also makes the pane pinnable and lets it open without a selected message in classic Outlook for Windows and Mac.
2. Authenticate with **MSAL Browser and NAA** (`createNestablePublicClientApplication`). The add-in requests only `api://<api-client-id>/access_as_user`: `acquireTokenSilent` first, `acquireTokenPopup` on `InteractionRequiredAuthError`.
3. **No Office dialog fallback.** If `Office.context.requirements.isSetSupported('NestedAppAuth', '1.1')` is false, the task pane asks the user to update Outlook.
4. Use **two multitenant Entra registrations** (work and school accounts only):
   - *JevMail Add-in*: public client, SPA redirect `brk-multihub://<origin>`.
   - *JevMail API*: confidential client exposing `access_as_user`, issuing v2 access tokens (`requestedAccessTokenVersion: 2`), listing the add-in in `knownClientApplications` for combined consent and pre-authorizing it.

## Options Considered

### Option A: XML manifest + NAA, no fallback (chosen)

| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | None |
| Scalability | Covers every current Outlook client for work and school accounts |
| Team familiarity | Same as the MVP |

**Pros:** includes Mac; one auth path to build and test.
**Cons:** can't be bundled with Teams or Copilot extensions in a single app package; very old perpetual Outlook builds are unsupported.

### Option B: Unified JSON manifest + NAA

| Dimension | Assessment |
|-----------|------------|
| Complexity | Low–Medium |
| Cost | None |
| Scalability | Microsoft's long-term direction |
| Team familiarity | New format |

**Pros:** future-proof; can combine with other Microsoft 365 app types.
**Cons:** excludes Outlook for Mac and mobile today, so a second XML version would be needed anyway.

### Option C: XML manifest + NAA + Office dialog fallback

| Dimension | Assessment |
|-----------|------------|
| Complexity | High: a second sign-in flow with its own redirect pages |
| Cost | Ongoing maintenance and testing |
| Scalability | Adds only builds older than NAA support (2024 releases) |
| Team familiarity | Low |

**Pros:** works on outdated clients.
**Cons:** significant code for a shrinking population.

### Option D: One Entra registration for add-in and API

| Dimension | Assessment |
|-----------|------------|
| Complexity | Lower setup |
| Cost | None |
| Scalability | Same |
| Team familiarity | Microsoft samples use it |

**Pros:** fewer registrations to manage.
**Cons:** mixes the public client and the secret-holding confidential client in one identity; less clear for customer admins reviewing consent.

## Trade-off Analysis

Mac support decides the manifest format: the unified manifest would drop Mac users today. NAA reaching GA on every Outlook platform removes the reason for the MVP's planned dialog fallback. Two registrations cost a little more setup but keep the browser-side client and the credentialed API cleanly separated, and `knownClientApplications` keeps customer consent to a single prompt.

## Consequences

- One sign-in path; unsupported clients get a clear message.
- Customer tenants consent once, covering both registrations and the API's Graph permissions.
- Production needs a manifest copy with the real HTTPS origin and a matching `brk-multihub://` redirect.
- Revisit the unified manifest when Microsoft supports it on Mac and mobile, or when JevMail adds a Teams or Copilot surface.

## Action Items

1. [x] `manifest/manifest.xml` with development URLs.
2. [x] Entra registration steps in the README.
3. [ ] Implement `apps/addin/src/auth/naa.ts` and the unsupported-client state.
4. [ ] Add a production manifest generation step before the first deployment.
