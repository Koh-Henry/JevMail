# ADR-0006: MCP server and Claude plugin

**Status:** Accepted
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

A throwaway probe marketplace is built at `<os.tmpdir()>/jevmail-node-probe` (`probe/` holds a `node-probe` server with a `node_info` tool, and an `npx-probe` server running `@modelcontextprotocol/server-everything`). Locally, `node probe/probe.mjs` answers `initialize`, `tools/list` and `tools/call` over stdio. **Results in Claude Code and Cowork are pending the owner's run.** The owner will:

1. In Claude Code, run `/plugin marketplace add <probe dir>`, then `/plugin install node-probe@jevmail-node-probe`.
2. In a Cowork session in the Claude desktop app, add the same marketplace and install the plugin.
3. In each, ask Claude to call `node_info` and say whether the `npx-probe` server started. On Windows, note whether `npx` started without a `cmd /c` wrapper.

If Cowork provides no Node at all, revisit per-OS executables; the rest of the plan still applies to Claude Code and other clients.

| Client | `node` available | `npx` available | `npx` without `cmd /c` (Windows) | Node version / path |
|--------|------------------|-----------------|----------------------------------|---------------------|
| Claude Code | pending | pending | pending | pending |
| Cowork | pending | pending | pending | pending |

## Tools

The server offers seven tools. Each has a title and a `readOnlyHint` or `destructiveHint` annotation, and none can send mail.

| Tool | Title | What it does | Annotations |
| --- | --- | --- | --- |
| `triage_inbox` | Triage inbox | Reads the latest Inbox messages (10 by default, 25 at most) and Sent Items for reply detection, ranks them and returns the list. Changes nothing. | read-only |
| `read_message` | Read message | Returns one message's text (plain text, capped at 20,000 characters), its To and CC recipients and its attachment list. | read-only |
| `read_attachment` | Read attachment | Returns one file attachment of up to 5 MB. Text-like files come back as text, PDFs and images as embedded resources, other types as a note to open the file in Outlook. | read-only |
| `apply_labels` | Apply labels | For up to 25 messages, sets JevMail's `Jev ·` categories from a priority and reply state the assistant passes in. Keeps the user's own categories, flags P1 messages when that setting is on, never clears a flag. | not read-only, not destructive, idempotent |
| `create_reply_draft` | Save reply as draft | Saves a reply to one message, with text the assistant wrote, in Outlook's Drafts folder. It uses Outlook's Reply (`createReply`), so the draft goes to the sender, or to the Reply-To address the sender set if there is one, and never to everyone on the thread. The tool has no recipient input and no code path sends; the user reviews the recipients before sending. | not read-only, not destructive |
| `set_up_categories` | Set up category colors | Creates the six colored `Jev ·` categories. Asks for the extra `MailboxSettings.ReadWrite` permission only at this point. | not read-only, not destructive, idempotent |
| `jevmail_status` | JevMail status | Shows who is signed in, the ranking mode and why, the pinned model and the settings. | read-only |

The server also offers an MCP prompt, `triage_inbox_routine`, with the same routine as the plugin's skill. Every tool that returns mail text marks it as untrusted email content.

## Ranking modes

| Mode | When | How |
| --- | --- | --- |
| Jev | A TypeSafe key is set and TypeSafe accepts it | The existing pipeline (`buildJevState`, `JevClient`, `decide`) with question set v2. |
| Rules | No key, TypeSafe rejected the key (401), or Jev didn't respond for any message. Also per message, when Jev didn't answer that message. | `decideByRules` in `#triage`, using deterministic signals only: VIP sender, internal or external, To or CC, sender-marked importance, automated-sender hints, already replied. It gives a priority (P1-P4) only, with no reply state and no suggested action, and has its own `RULES_VERSION`. |

If Jev fails for one message in Jev mode, that message is ranked by the rules and marked `rankedBy: rules`, and the result's first line says how many messages the rules ranked. Every rules-ranked message comes with its preview, a null reply state and no action, and the assistant judges its priority, and whether it needs a reply, from the preview. `jevmail_status` says why rules mode is active (no key, or key rejected); a triage in which Jev didn't respond says so in its first line.

## Where data goes

| Data | Goes to | When |
| --- | --- | --- |
| Latest Inbox messages (headers and previews), Sent Items conversation IDs and times | Read from Microsoft onto the user's computer | Each triage |
| Minimized state: subject and preview (shortened, email addresses replaced by `[email]`), sender display name, relationship, automated-sender flag, To/CC role, sender-marked importance, attachments flag, received time and evaluation time; never addresses or IDs | TypeSafe, with the user's own key | Jev mode, one request per message |
| Ranked list (subject, sender name and address, labels; plus previews in rules mode) | The user's AI assistant | Each triage |
| Full message text, recipients, attachments | The user's AI assistant | Only when `read_message` or `read_attachment` is called for that message |
| Microsoft's sign-in link and a one-time sign-in code | The user's AI assistant | Only when sign-in is needed and no browser can open (device-code sign-in) |
| Category changes and reply drafts | Microsoft | Only when the user agrees |
| Anything | The JevMail owner | Never |

The JevMail owner runs no servers and collects no telemetry. The TypeSafe key is read from the `TYPESAFE_API_KEY` environment variable or from OS-encrypted local storage (`npx jevmail set-key`: DPAPI files in the data folder on Windows, Keychain on macOS, libsecret on Linux) and is never a tool argument.

## Eval exception

ADR-0005 says to re-run the eval before changing the question set. Question set v2 adds `review_requested`, and no live Jev key is available, so v2 is evaluated against the mock Jev only. The wording of the new question therefore can't be tuned against the real model before release. This is a deliberate exception. A live run follows once a key exists; it is a follow-up, not a release gate. The user guide tells users that Jev mode was tested against a simulated Jev.

## Consequences

- The package needs a build step to JavaScript and an npm release process.
- Users without a TypeSafe key get rules-based ranking, which is less accurate than Jev.
- The launcher depends on the Node runtime findings above.
- Local only: the server reaches clients that launch programs, not Claude chat.
- **Node 22 or later is required.** People on older Node get the launcher's "JevMail needs Node.js 22 or later..." message and must upgrade before JevMail works. Some will stop there.
- **Rules mode is weak today.** On the 43-message eval set, JevMail's rules matched the expected priority for 20.9% of messages (9 of 43). They never assign P1 and put most mail at P3. The mock Jev scored 58.1%, but that is a simulation and says nothing about how real Jev performs. Tuning the rule weights is a follow-up. Until then the assistant is expected to judge priority, and whether a reply is needed, from the previews.
- Most strangers will start in rules mode, because Jev is waitlist-only.
- Many organizations require admin approval for `Mail.ReadWrite`, so some users will need their IT team (see the user guide).

## Action Items

1. [ ] Owner runs the probe in Claude Code and Cowork and fills in the findings table.
2. [x] Move shared mailbox and Jev code into `packages/`.
3. [x] Build `apps/mcp` and the plugin launcher.
