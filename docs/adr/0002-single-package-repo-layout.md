# ADR-0002: Single npm package with internal modules

**Status:** Proposed
**Date:** 2026-10-13
**Deciders:** JevMail project owner

## Context

- The repository lives at `E:\Project\JevMail` on an external exFAT drive (Samsung T7 Shield).
- exFAT can't create junctions, symbolic links or hard links. Tested on 13 October 2026: `mklink /J` fails with "Local NTFS volumes are required", `mklink /D` with "The device does not support symbolic links", and `mklink /H` with "Incorrect function".
- npm workspaces link local packages into `node_modules` with junctions or symlinks. pnpm's default layout relies on symlinks and hard links. Neither works on this drive.
- exFAT also doesn't record file ownership, so git reports "dubious ownership" until the path is added to `safe.directory`.
- The code still needs clear module boundaries: an add-in, an API, shared contracts and pure triage logic.

## Decision

Use **one npm package** at the repository root with `apps/` and `packages/` folders. Internal modules are wired through Node's standard **subpath imports** in `package.json`:

```json
"imports": {
  "#contracts": "./packages/contracts/src/index.ts",
  "#triage": "./packages/triage/src/index.ts"
}
```

Node 24, TypeScript, Vite and Vitest all resolve these natively. Node 24.19 was confirmed to resolve `#…` to a `.ts` file and run it with type stripping.

Dependencies needed at API runtime go in `dependencies`. Everything bundled into the add-in (React, Fluent UI, MSAL Browser) and all tooling go in `devDependencies`, so `npm ci --omit=dev` produces a lean server install.

## Options Considered

### Option A: Single package with `#` subpath imports (chosen)

| Dimension | Assessment |
|-----------|------------|
| Complexity | Low: one `package.json`, one install |
| Cost | None |
| Scalability | Fine for two apps and a few shared modules |
| Team familiarity | High: plain npm |

**Pros:** works on exFAT, NTFS, macOS, Linux and CI alike; no symlinks; no workspace tooling.
**Cons:** boundaries are enforced by convention and per-folder tsconfigs, not by package manifests; modules can't be versioned or published separately (not needed).

### Option B: npm or pnpm workspaces

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | Requires moving the repo to NTFS or a Windows Dev Drive |
| Scalability | Best for many packages |
| Team familiarity | Medium |

**Pros:** each module declares its own dependencies; standard monorepo shape.
**Cons:** doesn't install on the current drive.

### Option C: Flat `client/` + `server/` like the MVP

| Dimension | Assessment |
|-----------|------------|
| Complexity | Lowest |
| Cost | None |
| Scalability | Shared code ends up imported by relative paths across the tree |
| Team familiarity | High |

**Pros:** simplest.
**Cons:** no clear home for shared contracts and triage logic; the MVP's demo server already duplicated logic this way.

## Trade-off Analysis

Workspaces are only better once modules need independent dependency sets or releases, and they don't work on the current drive. Subpath imports give named, enforceable entry points with no extra tooling and no symlinks. The folder shape matches a workspace layout, so migrating later is mechanical.

## Consequences

- One `npm install` and one `package-lock.json`.
- Shared modules are imported only as `#contracts` and `#triage`, never by relative paths across modules.
- `packages/*` compile with no DOM or Node types, which keeps them platform-neutral.
- **Migration path:** if the repo moves to NTFS and modules need their own dependencies, add a `package.json` per folder, enable workspaces, and replace `#x` imports with `@jevmail/x`.

## Action Items

1. [x] Root `package.json` with `imports`, scripts and the dependency split.
2. [x] Document the exFAT and `safe.directory` notes in the README.
3. [ ] Revisit if the repository moves off exFAT or a third app is added.
