# Architecture

## Layers

| Layer | Location | Responsibility |
|---|---|---|
| Shell | `main.go`, `app.go` | Wails bootstrap and thin binding facade |
| Application | `internal/app` | Use cases, jobs, DTOs, orchestration |
| Engine | `internal/engine` | Scan, rule evaluation, immutable plan, execute, verify, undo |
| Domain | `internal/domain` | Pure types and invariants; no UI or OS imports |
| Platform | `internal/platform` | OS adapters behind consumer-owned ports |
| Store | `internal/store` | Settings, plans, execution journals and audit records |
| Regelwerk | `presets` | Embedded/user preset files, schema validation and loading |
| UI | `frontend` | React/TypeScript views; talks to the app only through bindings |

Dependency direction:

```text
shell -> app -> engine -> domain
                   -> presets (rule evaluation)
engine -> platform ports <- platform/windows
engine -> store ports
ui -> generated bindings -> shell service -> app
```

`internal/domain` must stay free of Wails, React, Wails runtime and Windows
imports. Platform adapters must not own UI or policy decisions.

## Required cleanup flow

```text
Scan -> candidate list
     -> user selection
     -> immutable Plan (hash, risk, warnings, elevation need)
     -> explicit review and challenge
     -> confirmation token
     -> Execute (journal first, one plan item at a time)
     -> Verify
     -> Undo (when the chosen trash strategy supports it)
```

Invariants:

- Scanning and matching are read-only.
- A plan is immutable; changing selection creates a new plan.
- Execution accepts a confirmed plan token, never an arbitrary path list.
- Protected system paths are enforced by the engine, not only by rules.
- Rules are data; they cannot execute commands; actions come from a capability
  whitelist.
- A rule pack update invalidates old plans; users see a diff and can pin or roll
  back a pack.
- File actions are journaled before they happen and verified afterwards.
- Elevation is job-scoped through a separate helper process.

## Current foundation state

Implemented as of the P0 scan milestone (0.1.0 tag remains the foundation
release; these additions are under `[Unreleased]`):

- Wails shell and one bound `KustosService` (Info, presets, policy settings,
  scans, plans and authorization).
- Regelwerk loader/validator and embedded built-in presets.
- CLI `dmctl` for version, preset validation and read-only scanning.
- Engine ports, fake adapters, safe path resolution, hard protection policy,
  rule conditions, policy resolution/snapshots, reparse-point-aware local
  filesystem adapter and a read-only scanner with stable candidate IDs.
- Durable plan framework: immutable plan builder, canonical plan hash, durable
  plan store with hash verification and policy-signature invalidation,
  challenge/confirm with single-use expiring tokens bound to the plan hash,
  and Wails/bridge methods for plan building and confirmation.
- Durable terminal scan sessions with atomic JSON snapshots and startup restore;
  History lists persisted scans and valid plans.
- Local settings now cover scan-profile defaults, confirmation level, execution
  strategy, quarantine retention, scan-root allow-listing, user-protected
  extensions and rule policy overrides. Protection extensions are applied to
  both scanning and plan precondition checks, and settings that affect
  scan/protection/execution semantics participate in the plan policy signature.
- Execution foundation: a narrow `FileActions` move port, a quarantine-style
  local move adapter, an append-only per-execution JSONL journal, and a
  quarantine executor that consumes a confirmation token, revalidates each
  item, journals intent before moving, verifies the moved item and restores
  from quarantine with source-collision refusal. Local services expose
  execution/list/detail/undo results derived from the journal; the desktop
  History page lists executions, filters them by status/strategy/search and
  restores quarantined items. Execution detail exposes per-candidate results
  and the append-only journal events for audit inspection. The desktop Review
  page executes confirmed plans through a single-use token and receives
  per-candidate progress events. Execution is quarantine-only or Windows
  Recycle Bin; Kustos restores only quarantine items, while Windows manages
  Recycle Bin restore. The CLI can list valid plans and execute a selected plan
  after the exact confirmation phrase; it cannot execute arbitrary paths.
- Plan preconditions: selected-path overlap rejection, hard-link identity
  checks, hard protection revalidation, file ID/size/mtime/link-count freezing,
  and required/running application warnings.
- First runnable UI: overview navigation, read-only scan with paging and plan
  building, minimal plan review/challenge/confirm, a reserved local-only
  Community window and a Wails smoke-tested desktop build.
- Local user packs can be previewed/imported from a validated preset JSON via
  `dmctl presets preview/import` or the Community page. Imported packs require a
  license, reserve the `builtin.*` namespace and are stored under `packs/` with
  every rule disabled by default; `NewWithStore` loads them alongside built-ins
  and an import reloads the active policy. Ed25519 signatures are verified
  against local trusted keys; unknown/invalid signatures block import, while
  unsigned packs are allowed with a warning. Community exposes trusted-key list
  and local key registration; Regelwerk can enable/disable all rules in one pack
  while preserving risk overrides. User-pack updates archive the prior version
  under `packs/history/<id>/<version>.json`; pushes are blocked while the pack is
  pinned in `pack-pins.json`, and rollback reactivates a retained version.
  The Community page lists retained versions and exposes pin/unpin and explicit
  rollback with policy reload; the rollback dialog shows a rule diff (added,
  removed, changed fields) and `dmctl presets diff` exposes the same model.
  Trusted keys can be removed with explicit confirmation or replaced atomically
  under the same key ID; old signatures become unverifiable after replacement.
- Whole-scan candidate/risk summary and compact fixed-column result tables;
  dark native Windows title-bar theming.
- Application/domain/version packages and tests.
- `scripts/release.ps1` produces a version-injected portable Windows bundle with
  an internal SHA-256 manifest and per-user install/uninstall PowerShell
  scripts; public runs require a `LICENSE` file. No MSIX/NSIS installer or
  certificate signing is included.

Not implemented yet:

- Running-scan resume and streaming candidate output. Terminal sessions are now
  persisted and restored; a scan interrupted by process exit is not resumed.
- Permanent-delete strategy for normal plans. Explicit quarantine cleanup is
  implemented with a retention window, Settings preview dialog and typed
  confirmation phrase; Kustos quarantine still has undo/restore, Windows
  Recycle Bin does not, and cleanup of expired quarantine items is irreversible.
- Windows native volume adapter. Current process elevation is detected; plans
  requiring elevation are rejected unless the process is explicitly elevated. A
  job-scoped elevation helper exists: job files are bound to plan hash/policy
  signature, job tokens are consumed by the elevated helper, UAC launch is
  explicit, the CLI exposes `--elevate`, and Review can prepare and launch the
  helper after its normal confirmation flow. The UAC prompt itself is not part
  of automated tests. Process detection is present on Windows.
- Audit UI and retention policy. Execution journals are persisted; a dedicated
  audit surface and retention windows are not implemented.
- User-defined preset import UI and signing.

Quarantine moves/restores and Windows Recycle Bin moves are implemented for
confirmed plans. Explicit expiry-based quarantine cleanup is implemented in the
backend with a typed phrase and journal records. Permanent deletion for normal
plan items, elevated helper execution and arbitrary-path CLI execution are not
available.
