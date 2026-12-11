# JevMail architecture

JevMail is an Outlook add-in for Microsoft 365 work and school accounts. When the user asks, it reads their latest Inbox messages, asks [Jev](jev.md) how urgent and important each one is and whether it needs a reply, ranks them P1–P4, and lets the user apply Outlook categories. Nothing in the mailbox changes until the user says so.

This page is the overview. The reasoning behind each major choice is in the [decision records](adr/).

## Goals and constraints

- **The user stays in control.** Scans run on demand and labels are applied only when the user clicks. There is no background processing in this version.
- **Minimal data.** Mail is read through Microsoft Graph on the user's behalf, only a minimized summary of each message reaches TypeSafe, and nothing is stored on the server.
- **Explainable ranking.** Jev answers narrow questions; the ranking formula lives in our code with explicit, versioned weights.
- **Runs wherever work and school Outlook runs:** Outlook on the web, new and classic Outlook for Windows, and Outlook for Mac. Mobile comes later.
- **The repository lives on an exFAT drive**, which can't hold symlinks, so the tooling must not depend on them ([ADR-0002](adr/0002-single-package-repo-layout.md)).

## System overview

```mermaid
flowchart LR
  subgraph outlook ["Outlook (web, Windows, Mac)"]
    TP["JevMail task pane<br/>React + Fluent UI"]
  end
  subgraph backend ["JevMail API (Fastify on Node 24)"]
    R["/api routes"]
    T["triage logic"]
  end
  ENTRA["Microsoft Entra ID"]
  GRAPH["Microsoft Graph (mail)"]
  JEV["TypeSafe Jev"]
  TP -->|"NAA token for access_as_user"| ENTRA
  TP -->|"HTTPS + bearer token"| R
  R -->|"On-Behalf-Of exchange"| ENTRA
  R -->|"delegated reads, category writes"| GRAPH
  R -->|"minimized message state"| JEV
  R --- T
```

| Part | Folder | Responsibility |
| --- | --- | --- |
| Add-in (task pane) | `apps/addin` | UI, sign-in through nested app authentication (NAA), user settings in Office roaming settings. Talks only to its own API. |
| API | `apps/api` | Verifies Entra tokens, exchanges them On-Behalf-Of for Graph tokens, reads mail, calls Jev, applies categories. Serves the built add-in in production. |
| Contracts | `packages/contracts` | Zod schemas and types for every `/api` request and response, imported as `#contracts` by both sides. |
| Triage | `packages/triage` | Pure decision logic, imported as `#triage`: Jev question set, state minimization, deterministic signals, scoring, reply state, category mapping. No I/O. |
| Common | `packages/common` | Small helpers shared by the API and the MCP server: the concurrency pool. (The shared `MailboxError` lives in `packages/mailbox`.) |
| Mailbox | `packages/mailbox` | `#mailbox`: the `MailboxProvider` interface, the Microsoft Graph client and provider, and demo fixtures. Takes a `getToken` function, so it doesn't care how the user signed in. |
| Jev client | `packages/jev` | `#jev`: the `JevClient` interface, the TypeSafe client and the mock. |
| MCP server | `apps/mcp` | The local MCP server and CLI (`jevmail`): seven tools, Microsoft sign-in, TypeSafe key lookup, encrypted local storage. Built to JavaScript and published to npm. |
| Claude plugin | `plugin` | The Claude plugin: manifest, `.mcp.json`, launcher and the `triage-inbox` skill. Listed through `.claude-plugin/marketplace.json`. |
| Eval harness | `eval` | Runs the question set against labeled datasets to tune weights and thresholds for the pinned model. |
| Manifest | `manifest/manifest.xml` | Add-in only (XML) manifest: a Message Read button that opens the task pane, with no-item-context support. |

## Main flows

### Scan

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant TP as Task pane
  participant API as JevMail API
  participant E as Entra ID
  participant G as Microsoft Graph
  participant J as TypeSafe Jev
  U->>TP: Scan latest emails
  TP->>E: acquireTokenSilent via NAA (popup if interaction is required)
  E-->>TP: token for api://.../access_as_user
  TP->>API: POST /api/scan {limit, vipSenders}
  API->>API: verify token (signature, aud, iss, scp, tenant)
  API->>E: On-Behalf-Of exchange
  E-->>API: Graph token (Mail.ReadWrite, User.Read)
  par
    API->>G: latest N Inbox messages
  and
    API->>G: /me (the user's own address)
  end
  API->>G: Sent Items since the oldest scanned message
  loop each message, at most JEV_CONCURRENCY in flight
    API->>API: build minimized state and signals
    API->>J: systemone(state, question set v1)
    J-->>API: urgency, importance, needs_reply, email_type
    API->>API: score, priority, reply state, review flag
  end
  API-->>TP: ranked results and model version
```

- One Jev request per message carries every question (TypeSafe's "speculative fan-out" pattern). Jev evaluates questions in parallel, so extra questions add little latency.
- A failure on one message is reported for that message only; the rest of the scan still returns.
- Results live only in the task pane's memory.

### Apply labels

`POST /api/apply` carries the message ID and the priority and reply state the user accepted or overrode. The API re-reads the message's current categories, replaces only categories that start with `Jev ·`, keeps the user's own, and PATCHes the message. If the user turned it on in settings, a P1 message is also flagged for follow-up. JevMail never clears a flag.

### Set up category colors (optional)

`POST /api/categories/provision` creates the six `Jev ·` master categories (P1 Critical, P2 High, P3 Normal, P4 Low, Needs Reply, Waiting on Others) with preset colors. It needs the delegated `MailboxSettings.ReadWrite` permission. Without that consent the rest of JevMail still works; the categories just appear without color.

## JevMail for AI assistants

The same triage logic also runs as a local MCP server, so an AI assistant such as Claude Code, Cowork, Cursor or VS Code can rank the inbox, label mail, review messages and save reply drafts. The user installs it from a plugin marketplace or from npm, signs in to Microsoft once in a browser (or, where no browser can open, with a code entered on another device), and talks to their assistant. The decision is in [ADR-0006](adr/0006-mcp-server-and-claude-plugin.md); setup and privacy are in the [user guide](user-guide.md) and the [privacy policy](privacy.md).

```mermaid
flowchart LR
  subgraph client ["User's computer"]
    AI["AI assistant<br/>Claude Code, Cowork, Cursor, VS Code"]
    MCP["JevMail MCP server<br/>(npx jevmail, stdio)"]
    STORE["Local data dir<br/>encrypted token cache"]
  end
  ENTRA["Microsoft Entra ID<br/>(work, school and personal accounts)"]
  GRAPH["Microsoft Graph (mail)"]
  JEV["TypeSafe Jev<br/>(user's own key, optional)"]
  AI <-->|"MCP over stdio"| MCP
  MCP --- STORE
  MCP -->|"sign-in in the system browser, or with a code"| ENTRA
  MCP -->|"delegated reads, categories, drafts"| GRAPH
  MCP -->|"minimized message state"| JEV
```

The JevMail owner runs no servers. Mail goes from Microsoft to the user's computer. A minimized summary goes to TypeSafe only when the user has a key. The assistant sees only what the tools return.

### Tools

| Tool | Title | What it does | Annotations |
| --- | --- | --- | --- |
| `triage_inbox` | Triage inbox | Ranks the latest Inbox messages (10 by default, 25 at most). Changes nothing. | read-only |
| `read_message` | Read message | Returns one message's text (capped at 20,000 characters), recipients and attachment list. | read-only |
| `read_attachment` | Read attachment | Returns one attachment of up to 5 MB, as text or an embedded resource where possible. | read-only |
| `apply_labels` | Apply labels | Sets `Jev ·` categories for up to 25 messages; keeps the user's own categories and never clears a flag. | not read-only, not destructive, idempotent |
| `create_reply_draft` | Save reply as draft | Saves a reply in Outlook's Drafts folder with Outlook's Reply, so it goes to the sender (or the sender's Reply-To address). No recipient input; nothing is ever sent. | not read-only, not destructive |
| `set_up_categories` | Set up category colors | Creates the six colored `Jev ·` categories (asks for `MailboxSettings.ReadWrite`). | not read-only, not destructive, idempotent |
| `jevmail_status` | JevMail status | Shows the signed-in account, ranking mode and settings. | read-only |

### Ranking modes

| Mode | When | How |
| --- | --- | --- |
| Jev | A TypeSafe key is set and accepted | The pipeline above (`buildJevState`, `JevClient`, `decide`) with question set v2, which adds `review_requested`. |
| Rules | No key, TypeSafe rejected the key, or Jev didn't respond; also per message, when Jev didn't answer that message | `decideByRules` in `#triage`, from deterministic signals only. It gives a priority only, with no reply state or suggested action, and it is a rough first pass, so rules mode returns each message's preview and the assistant judges priority and whether a reply is needed. |

If Jev fails for one message, that message falls back to the rules and is marked `rankedBy: rules`, and the result's first line says how many messages the rules ranked. Local data (an encrypted token cache and an optional stored key) is encrypted by the OS: DPAPI files in a per-user folder on Windows, Keychain on macOS, libsecret on Linux (only placeholder files in the folder); see the [user guide](user-guide.md#settings).

## Jev integration

Research notes are in [jev.md](jev.md) and the decision is [ADR-0005](adr/0005-jev-integration.md).

**Question set v1** (`packages/triage/src/questions.ts`)

| Key | Type | What it asks |
| --- | --- | --- |
| `urgency` | score, 4 levels | How soon the recipient has to act |
| `importance` | score, 4 levels | Business impact for the recipient, not the sender's tone |
| `needs_reply` | noul | The latest message directly asks the recipient for a reply, decision or approval |
| `email_type` | choice | request, task, fyi, notification, marketing, other |

**State sent per message:** subject (up to 250 characters), Graph `bodyPreview` (up to 255 characters), sender display name, sender relationship (internal, external or VIP), whether the user is on To or CC, sender-marked importance, whether there are attachments, received time and current time.

**Never sent:** email addresses, message or conversation IDs, other recipients, full bodies, attachments.

**Scoring** happens in code (`packages/triage/src/scoring.ts`):

```
score = 100 × (w_u·urgency + w_i·importance + w_r·needsReply + w_s·senderSignal)
```

Each input is normalized to 0–1 first (a 4-level score is divided by 3). The starting weights are the MVP's (urgency 0.46, importance 0.42, needs reply 0.12), with the sender signal at 0 until the eval harness justifies a value. Bands start at P1 ≥ 85, P2 ≥ 65, P3 ≥ 35, otherwise P4. Weights and bands are versioned together with the question set and the pinned model.

**Confidence gating:** a result is marked *Review suggested* when the lower of the urgency and importance confidences is below 0.5, or when `needs_reply` falls between 0.4 and 0.7. JevMail never acts on its own; the flag tells the user where to look.

**Model pinning:** the API sends `TYPESAFE_DEFAULT_MODEL=jev-1.13.0` and returns the answering model version with every scan. Moving to a new model means re-running the eval harness first.

## Security and privacy

- **Tokens.** The add-in only requests `api://<api-client-id>/access_as_user`. The API checks the RS256 signature against Entra's keys, `aud` = API client ID, `iss` = `https://login.microsoftonline.com/{tid}/v2.0`, `scp` contains `access_as_user`, and, if configured, that `tid` is on the allow-list. Graph tokens never reach the browser.
- **Least privilege.** Delegated `Mail.ReadWrite` (read mail, write categories), `User.Read` (the user's own address, for internal vs. external), and optionally `MailboxSettings.ReadWrite` (category colors). No `Mail.Send` and no application permissions.
- **No storage.** There is no database in this version. User settings live in Office roaming settings, inside the user's own mailbox.
- **Logging.** pino with redaction. Logs carry counts, durations, status codes and model versions, never subjects, previews or addresses.
- **HTTP hardening.** helmet CSP (Office.js CDN, Microsoft login, Outlook frame ancestors), rate limits plus a per-user scan cooldown, small JSON body limits, `Cache-Control: no-store` on `/api`.
- **Prompt injection.** Mail is untrusted input. Jev returns bounded, typed answers, so an injected instruction can at worst skew one message's labels. Question instructions tell Jev to ignore instructions inside the email, deterministic signals are computed in code, and nothing is applied without the user.
- **Secrets.** `.env` is for development only. Production uses a certificate or a managed-identity federated credential for the API registration, and a secret store for `TYPESAFE_API_KEY`.

## Runtime and environments

| | Development | Production |
| --- | --- | --- |
| Add-in | Vite dev server on `https://localhost:3000` (office-addin-dev-certs) | Static files in `dist/addin`, served by the API |
| API | `node --watch` on `127.0.0.1:3001`, reached through Vite's `/api` proxy | Node 24 runs `apps/api/src/server.ts` directly; TLS terminates at the platform |
| Origin | Add-in and API share one origin, so there is no CORS | Same |
| Modes | `DEMO_MODE=true` (fixtures and mock Jev, no sign-in) or live; `JEV_MODE=mock` keeps real Graph with fake Jev answers | Live only; the API refuses `DEMO_MODE` |

Suggested hosting is a single container on Azure Container Apps or App Service (Linux, Node 24) in a region that matches customers' data-residency needs, with Key Vault and a managed identity. Nothing in the code depends on Azure.

## Limits and budgets

| Limit | Value | How JevMail stays inside it |
| --- | --- | --- |
| Graph, per app per mailbox | 10,000 requests per 10 minutes, **4 concurrent** | At most 2 concurrent Graph requests per scan; applies are one message at a time |
| Jev | 80 requests/s and 100k tokens/s (adjusted dynamically), 64k-token context | `JEV_CONCURRENCY=4` per scan plus a process-wide cap; the SDK retries 408, 429 and 5xx with backoff |
| Scan size | 10 messages by default, 25 at most | `SCAN_DEFAULT_LIMIT`, `SCAN_MAX_LIMIT` |
| Scan frequency | one scan per user every 15 seconds | `SCAN_COOLDOWN_SECONDS` |

At $0.042 per million input tokens, a 25-message scan (roughly 700 input tokens per message) costs under a tenth of a cent.

## Testing strategy

| Layer | Tooling | Planned tests |
| --- | --- | --- |
| Triage logic | Vitest, `packages/triage/test` | scoring bands, confidence gating, reply state, category merge, state minimization |
| Contracts | Vitest, `packages/contracts/test` | schema round-trips and limits |
| API | Vitest + `fastify.inject()` with fake mailbox and Jev clients, `apps/api/test` | auth rejection paths, scan/apply/provision routes, cooldown, demo-mode guard |
| Add-in | Vitest + happy-dom, `apps/addin/test` | hooks and components |
| Jev quality | `npm run eval` | per-question accuracy and confidence vs. accuracy on labeled datasets |

Evaluation datasets are JSONL files in `eval/datasets/`. Only files named `*.synthetic.jsonl` are committed; anything derived from real mail stays on the machine that made it (`.gitignore` enforces this).

## What changed from the MVP

| Area | jev-priority-inbox-mvp | JevMail |
| --- | --- | --- |
| Language | JavaScript | TypeScript 7 everywhere, with shared Zod contracts |
| Layout | `client/` and `server/` | `apps/` and `packages/` in one npm package |
| UI | Vanilla JS and CSS | React 19 + Fluent UI v9 |
| API | Express 4 | Fastify 5 with Zod validation, helmet, rate limits, redacted logs |
| API runtime | Plain JavaScript | Node 24 runs TypeScript directly, no API build step |
| Auth | NAA + On-Behalf-Of, fallback planned | NAA + On-Behalf-Of with no fallback needed; v2 tokens required; optional tenant allow-list |
| Jev calls | `fetch`, `jev-latest`, no retries | Official SDK, pinned version, retries, bounded concurrency |
| Data sent to Jev | Includes the sender's address | No addresses; adds current time, To/CC role, sender relationship |
| Reply detection | Latest 100 Sent Items | Sent Items since the oldest scanned message |
| Categories | Uncolored | Optional colored master categories |
| Settings | None | Office roaming settings |
| Demo | Separate server with duplicated logic | `DEMO_MODE` inside the same API |
| Quality | node:test | Vitest projects, eval harness, CI |

## Roadmap

1. **Now (0.1.0):** the Outlook add-in (on-demand scan, apply and override labels, category colors, settings, demo mode), the eval harness, and JevMail for AI assistants: the local MCP server, its npm package and the Claude plugin.
2. **Scale-out:** Redis for rate limits and the On-Behalf-Of token cache; Postgres only if tenant admin settings or feedback history are needed.
3. **Background triage (opt-in):** Graph change notifications, delta queries and a worker, so new mail is labeled without opening the task pane.
4. **Hosted MCP server:** the server is transport-independent, so a hosted version (Streamable HTTP inside the API, OAuth with PKCE and a sign-in bridge, because Entra doesn't offer dynamic client registration) is a later step. It would also make JevMail reachable from chat clients that only connect to hosted servers.
5. **Reach:** Outlook mobile, a unified JSON manifest alongside the XML one once Microsoft supports it on Mac and mobile, and Microsoft Marketplace submission.

## Decision records

- [ADR-0001: TypeScript end to end](adr/0001-typescript-end-to-end.md)
- [ADR-0002: Single npm package with internal modules](adr/0002-single-package-repo-layout.md)
- [ADR-0003: XML manifest with nested app authentication](adr/0003-xml-manifest-and-naa.md)
- [ADR-0004: Stateless Fastify API with On-Behalf-Of](adr/0004-stateless-fastify-api-with-obo.md)
- [ADR-0005: Jev integration](adr/0005-jev-integration.md)
- [ADR-0006: MCP server and Claude plugin](adr/0006-mcp-server-and-claude-plugin.md)
