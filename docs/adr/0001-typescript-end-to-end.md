# ADR-0001: TypeScript end to end

**Status:** Proposed
**Date:** 2026-10-13
**Deciders:** JevMail project owner

## Context

- The Outlook task pane must run JavaScript (Office.js), so the add-in is JavaScript or TypeScript whatever the backend uses.
- TypeSafe ships official SDKs for TypeScript (`@typesafe-ai/sdk`, Node 20+) and Python (`typesafe-sdk`, 3.10+). Microsoft's MSAL covers both (`@azure/msal-node`, `msal` for Python).
- The add-in and the API exchange several payloads (scan results, apply requests, settings), and the scoring logic is needed by the API, the tests and the eval harness.
- The MVP was untyped JavaScript, and its trickiest bugs were shape and scale mismatches, such as Jev scores being 0–3 rather than 0–100.
- The team is small, so one toolchain matters.

## Decision

Use **TypeScript 7** for the add-in, the API, the shared packages and the eval harness, on **Node.js 24 LTS**, with **Zod 4** for runtime validation. Code is limited to erasable syntax (no `enum`, `namespace` or constructor parameter properties) so Node can run the API's `.ts` files directly (see ADR-0004).

## Options Considered

### Option A: TypeScript everywhere (chosen)

| Dimension | Assessment |
|-----------|------------|
| Complexity | Low: one language, one package manager, one test runner |
| Cost | No extra infrastructure |
| Scalability | Node handles this I/O-bound workload well |
| Team familiarity | Close to the MVP's JavaScript |

**Pros:** contracts shared between add-in and API as Zod schemas; the TypeSafe TS SDK infers answer types from question definitions; one lint/format/test setup; the scoring logic runs unchanged in API, tests and eval.
**Cons:** a compile/type-check step; TypeScript 7 has no programmatic API until 7.1, so tools that need it (for example typescript-eslint) can't be used yet.

### Option B: TypeScript add-in, Python (FastAPI) API

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium–High: two languages, two dependency trees, two CI paths |
| Cost | Same hosting cost |
| Scalability | Comparable |
| Team familiarity | Depends on the team |

**Pros:** Python's data tooling is convenient for evaluation and calibration work.
**Cons:** request/response types must be duplicated or generated from OpenAPI; scoring logic can't be shared with the add-in or tests without duplication; two security patch streams.

### Option C: Stay on plain JavaScript

| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | None |
| Scalability | Same as A |
| Team familiarity | Highest: it's the MVP |

**Pros:** no type-checking step.
**Cons:** no compile-time safety for Graph, Jev or API payloads, which is where the MVP's risks were.

## Trade-off Analysis

Option B buys a nicer analysis environment at the price of a permanent split codebase. Calibration analysis is occasional and can work on JSONL exports from the eval harness, so it doesn't justify a second language in the product. Option C saves a type-check that the native TypeScript 7 compiler makes fast anyway. Option A gives one toolchain and compile-time checks on the payloads that matter.

## Consequences

- One install, one lockfile, one `npm run check`.
- Biome replaces ESLint and Prettier, because typescript-eslint needs the TypeScript programmatic API that 7.0 doesn't ship.
- Erasable syntax only; Biome rules (`noEnum`, `noNamespace`, `noParameterProperties`) and `erasableSyntaxOnly` in tsconfig enforce it.
- Revisit if heavy offline analysis appears: a separate Python notebook can read eval exports without changing the product stack.

## Action Items

1. [x] Configure `tsconfig.base.json` (TS 7, `nodenext`, `erasableSyntaxOnly`, strict) and per-module tsconfigs.
2. [x] Configure Biome lint and format rules.
3. [ ] Define the first Zod schemas in `packages/contracts`.
