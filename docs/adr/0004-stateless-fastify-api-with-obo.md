# ADR-0004: Stateless Fastify API with On-Behalf-Of

**Status:** Proposed
**Date:** 2026-10-13
**Deciders:** JevMail project owner

## Context

- Ranking needs mailbox-wide data (the latest Inbox page, Sent Items, the user's address). Office.js item APIs only cover the selected message, so this comes from Microsoft Graph.
- The TypeSafe API key must stay server-side. The JS SDK refuses to run in a browser unless `dangerouslyAllowBrowser` is set.
- What reaches TypeSafe must be minimized somewhere the user can't bypass and the code can audit.
- The MVP used Express 4 with no schema validation, and kept state in memory.
- Graph limits each app to 4 concurrent requests and 10,000 requests per 10 minutes per mailbox.

## Decision

- A **backend-for-frontend API on Fastify 5**, running TypeScript directly on Node 24 (type stripping, no build step), on the same origin as the add-in.
- **Delegated Graph access through On-Behalf-Of** with MSAL Node 7: `Mail.ReadWrite` and `User.Read` for scans and applies; `MailboxSettings.ReadWrite` only for the optional category-color setup.
- **Validation with Zod** schemas from `#contracts`, through a small Fastify validator compiler. `fastify-type-provider-zod` isn't used because v7 requires `@fastify/swagger` and `openapi-types` as peers.
- **Hardening:** `@fastify/helmet` (CSP), `@fastify/rate-limit` plus a per-user scan cooldown, pino with redaction, `@fastify/static` for the built add-in in production.
- **No database.** User settings live in Office roaming settings; scan results live in the task pane.

## Options Considered

### Option A: Fastify BFF with On-Behalf-Of, stateless (chosen)

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | One small container |
| Scalability | Stateless, scales horizontally once rate limits and token cache move to Redis |
| Team familiarity | Similar to the MVP's Express |

**Pros:** Graph tokens never reach the browser; minimization and scoring are enforced server-side; built-in pino logging with redaction; plugin structure.
**Cons:** the in-memory rate limiter and token cache mean a single instance until Redis is added.

### Option B: Add-in calls Graph directly; thin proxy only for Jev

| Dimension | Assessment |
|-----------|------------|
| Complexity | Lower server, heavier client |
| Cost | Slightly lower |
| Scalability | Good |
| Team familiarity | Matches some Microsoft NAA samples |

**Pros:** no On-Behalf-Of setup or API client secret.
**Cons:** a `Mail.ReadWrite` token lives in the browser; the client decides what reaches TypeSafe; the proxy still needs auth and rate limiting.

### Option C: Express 5

| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | None |
| Scalability | Comparable |
| Team familiarity | Highest |

**Pros:** familiar from the MVP.
**Cons:** validation, structured logging and plugin encapsulation all need to be assembled by hand.

### Option D: Serverless functions (for example Azure Functions)

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: cold starts, per-function config |
| Cost | Low at small scale |
| Scalability | Automatic |
| Team familiarity | Low |

**Pros:** no servers to run.
**Cons:** the add-in and API would no longer share an origin by default; in-process rate limiting and token caches don't work; harder to run locally.

## Trade-off Analysis

The deciding factor is privacy: with Option A, the server alone holds Graph tokens, builds the minimized Jev state and calls TypeSafe, so data minimization doesn't depend on client code. Fastify adds validation hooks and redacted logging at little extra complexity over Express. A database adds operational and compliance weight that no current feature needs.

## Consequences

- The add-in and API share one origin, so there is no CORS, and the NAA redirect, manifest and API all use one host.
- Running one instance is fine for early customers. Scaling out needs Redis for rate limits and the On-Behalf-Of cache (roadmap).
- No feedback or audit history until a datastore is introduced, and that decision gets its own ADR.
- Production should replace the client secret with a certificate or managed-identity credential.

## Action Items

1. [x] Implement `config.ts`, `app.ts` and `server.ts` with injectable mailbox and Jev clients.
2. [x] Implement `auth/verifyToken.ts` and `auth/obo.ts`, with tests for each rejection path.
3. [x] Configure helmet CSP for Office.js, Microsoft login and Outlook frame ancestors.
4. [ ] Add a Dockerfile and deployment notes before the first hosted environment. (The Dockerfile exists; the deployment notes are still to write.)

## Amendment (2026-12-10)

The MCP package (`dist/mcp`) is the one part with a build step, because Node doesn't strip types inside `node_modules`. The API still runs TypeScript directly. See [ADR-0006](0006-mcp-server-and-claude-plugin.md).

The API now reaches Graph through the Graph client shared with the MCP server (`packages/mailbox`). That client treats Microsoft's "malformed ID" error (400 `ErrorInvalidIdMalformed`) as not found, so `POST /api/apply` answers a garbled message ID with 404 `not_found` instead of 502 `graph_error`.
