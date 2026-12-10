# ADR-0006: MCP server and Claude plugin

**Status:** Proposed
**Date:** 2026-12-10
**Deciders:** JevMail project owner

## Context

- JevMail is an Outlook add-in plus API that ranks mail with Jev. The owner wants strangers to find it in a marketplace and connect it to Claude and other AI assistants, so the assistant can act on the triage (draft replies, review, leave the rest labeled).
- Claude chat ignores local MCP servers, so a local server is reachable only from clients that launch programs directly, such as Claude Code, Cowork and other desktop assistants.
- Jev is available to TypeSafe customers only, and access is behind a waitlist. Most strangers won't have a key on day one.
- Plugins launch a command rather than connect to a web server, so the runtime that starts the server (Node, `npx`) must exist on the user's machine.

## Decision

1. Build a **local stdio MCP server** (`apps/mcp`) and publish it to **npm**.
2. Ship a **Claude plugin** with a launcher that starts the published server.
3. Use **bring-your-own TypeSafe key**, with a **rules-based fallback** ranking when no key is set.
4. Keep the server transport-independent so a **hosted version** can be added later.

## Options Considered

### Option A: Add `apps/mcp` to this repo, share code through `packages/` (chosen)

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: refactor of the API's mail code, a build step for one package |
| Cost | Low |
| Scalability | Transport-independent server, so hosting later is possible |
| Team familiarity | Same repo and test suite |

**Pros:** one repo, one test suite, no drift between add-in and assistant; most code reused.
**Cons:** the refactor touches the API; one package needs a build to JavaScript.

### Option B: A separate repo for the MCP server and plugin

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium-high: two published packages |
| Cost | Higher maintenance |
| Scalability | Same |
| Team familiarity | Lower |

**Pros:** clean release cycles.
**Cons:** two packages to version; every triage change spans two repos.

### Option C: Run the existing Fastify API locally and expose MCP over HTTP

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | Low |
| Scalability | One server, hosted version is the same code |
| Team familiarity | High |

**Pros:** a single server.
**Cons:** plugins launch a program rather than connect to a local web server, and the API's sign-in assumes an Outlook add-in. Option A gets the hosting benefit through a transport-independent server.

## Trade-off Analysis

A reuses the most, keeps one source of truth for ranking and sets up hosting later. B's cost is two release cycles for no gain. C doesn't fit how plugins start servers.

## Node runtime findings

A throwaway probe marketplace is built at `%TEMP%\jevmail-node-probe` (`probe/` holds a `node-probe` server with a `node_info` tool, and an `npx-probe` server running `@modelcontextprotocol/server-everything`). Locally, `node probe/probe.mjs` answers `initialize`, `tools/list` and `tools/call` over stdio. **Results in Claude Code and Cowork are pending the owner's run.** The owner will:

1. In Claude Code, run `/plugin marketplace add <probe dir>`, then `/plugin install node-probe@jevmail-node-probe`.
2. In a Cowork session in the Claude desktop app, add the same marketplace and install the plugin.
3. In each, ask Claude to call `node_info` and say whether the `npx-probe` server started. On Windows, note whether `npx` started without a `cmd /c` wrapper.

If Cowork provides no Node at all, revisit per-OS executables; the rest of the plan still applies to Claude Code and other clients.

| Client | `node` available | `npx` available | `npx` without `cmd /c` (Windows) | Node version / path |
|--------|------------------|-----------------|----------------------------------|---------------------|
| Claude Code | pending | pending | pending | pending |
| Cowork | pending | pending | pending | pending |

## Consequences

- The package needs a build step to JavaScript and an npm release process.
- Users without a TypeSafe key get rules-based ranking, which is less accurate than Jev.
- The launcher depends on the Node runtime findings above.
- Local only: the server reaches clients that launch programs, not Claude chat.

## Action Items

1. [ ] Owner runs the probe in Claude Code and Cowork and fills in the findings table.
2. [ ] Move shared mailbox and Jev code into `packages/`.
3. [ ] Build `apps/mcp` and the plugin launcher.
