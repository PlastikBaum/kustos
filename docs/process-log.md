# Kustos development process log

This is the working retrospective log. It records the reasoning, decisions, pitfalls
and fixes behind the code. Entries are appended as work happens; this is not a
release changelog.

## 2026-12-19 — P0 start: read-only scan engine

### Starting point

- Foundation 0.1.0 committed as `9036601` and tagged `v0.1.0`.
- Existing pieces: preset loading/validation, Wails shell, read-only UI, CLI
  version/preset commands. No scanning, planning or execution exists.
- P0 goal: a read-only scan path that can discover candidates from Regelwerk
  presets and prove the safety boundaries before any file action is written.

### Guiding ideas

1. Build atomic modules with tests before wiring them into the app: path
   resolution, protection policy, rule matching, filesystem adapter, scanner.
2. Keep scanning strictly read-only. A candidate is evidence, not an authorization.
3. Keep kernel/OS access behind ports so the scan engine can be tested with a fake
   filesystem and a fake clock.
4. Prefer explicit failure/warnings over silently skipping a missing environment
   variable or an unreadable directory.
5. Test the dangerous cases first: `..` traversal, reparse points, volume roots,
   protected system roots and stale plans (the last one belongs to a later phase).

### Planned order for this phase

- [x] engine ports and fake implementations
- [x] path expansion/resolution module
- [x] protection policy
- [x] rule condition matcher
- [x] local filesystem adapter with reparse-point handling
- [x] streaming scanner and stable candidate IDs
- [x] `dmctl scan` read-only output
- [x] tests and benchmark
- [ ] UI wiring and scan-result paging (separate step)

### Notes and pitfalls

- `$Recycle.Bin` contains a literal `$`; never use `os.ExpandEnv`/`filepath.ExpandEnv`
  for preset paths. Only `%VAR%` is expanded.
- Path identity must be case-insensitive on Windows but case-sensitive elsewhere;
  centralise this in the path module instead of ad-hoc `strings.ToLower`.
- `filepath.WalkDir` does not follow symlinks by default, but Windows junctions and
  other reparse points need an explicit check. The local adapter will query
  `GetFileAttributes` on Windows and skip reparse points.
- Tree rules with `exclude` patterns need a plan-level story before execution:
  deleting a directory cannot silently ignore excluded children. The scan phase
  will reject/warn on such rules until that is designed.
- Missing environment variables must be a warning, not an empty path. Expanding
  `%MISSING%` to `""` could turn a rule root into the current directory.

### What was implemented

- `engine` ports: `FileSystem`, `Clock`, `Volume`, `Process`; fake clock/FS in
  `internal/platform/fake`.
- `engine/paths`: `%VAR%` environment expansion (with parenthesised var names),
  glob expansion, duplicate removal, `Key()` for platform-aware path identity,
  parent-traversal checks. Literal `$` is preserved.
- `engine/protect`: built-in protection for volume roots, system directories,
  protected file names (`pagefile.sys`, etc.) and protected segments
  (`$Recycle.Bin`, `System Volume Information`).
- `engine/rules`: age/size/extension conditions and per-rule exclude matching
  against full path and base name.
- `platform/local`: read-only os-backed filesystem adapter; skips symlinks and
  Windows reparse points; non-fatal walk errors become warnings.
- `engine/scan`: read-only scanner with file/tree scopes, tree aggregation,
  candidate merging (highest risk, combined rule IDs/evidence), cancellation,
  progress every 250 entries and deterministic output ordering.
- `dmctl scan`: read-only CLI with repeated `--preset`, `--json` and `--limit`.

### Pitfalls found and fixes

1. **`$Recycle.Bin` vs environment expansion** — Go's usual environment
   expansion treats `$` as a variable. Presets must keep literal `$`; use a
   dedicated `%VAR%` expander. Tests cover this.
2. **Windows reparse points are not always `ModeSymlink`** — `filepath.WalkDir`
   alone is not enough for junctions. The local adapter now calls
   `GetFileAttributes` on Windows and skips reparse points.
3. **`filepath.Match` pattern shape** — exclude patterns are matched against
   both full path and base name; a leading slash in a test pattern was a bad
   pattern shape, not a matcher bug. Tests now use relative path patterns.
4. **Generated nullable slice** — Wails generated `PresetSummary[] | null` for a
   Go slice; the frontend normalises with `?? []`. This was found by `tsc` before
   runtime.
5. **Progress flush after output** — the first CLI smoke run printed the final
   progress line after candidate rows because the scanner flushed after emitting.
   The flush now happens before the candidate sink.
6. **Candidate buffering** — merging multiple rules by path currently buffers
   candidates and emits after traversal. This is deliberate for P0 dedupe but is
   a known memory/streaming limitation; paging is a separate task.
7. **Summary counters can double count** — `files/dirs/bytes` are traversal
   counts across rules, not unique entries. This is recorded as a limitation of
   the read-only milestone.
8. **Tree rules with excludes** — a directory-level candidate cannot simply
   ignore excluded children. Scanner refuses such tree rules with a warning
   until the plan layer has an explicit story.
9. **CLI smoke scan on the real machine** — `builtin.office` produced warnings
   for absent Teams cache directories while still finding OfficeFileCache and
   OneDrive logs. Missing paths are warnings, not failures.

### Verification at this checkpoint

- `scripts/verify.ps1` passes: frontend build, `go vet ./...`, `go test ./...`,
  `go build ./cmd/dmctl`, and built-in preset validation.
- `go run ./cmd/dmctl scan --preset builtin.office --limit 5` succeeds and finds
  candidates without modifying files.
- `dmctl scan --preset builtin.office --json --limit 1` emits valid JSON with
  `summary.candidates = 2` and three missing-path warnings on this machine.
- `go mod tidy` promoted `golang.org/x/sys` to a direct dependency for Windows
  reparse checks.
- Atomic commits for this checkpoint: `f44ad7c` (ports/paths/protection),
  `c3fee6b` (rules/local adapter/scanner/CLI), `798465a` (docs). The foundation
  commit `9036601` is tagged `v0.1.0`.

### Next entry

- Wire scan results into the application layer with paging and a stable scan ID.
- Connect the Scan page through Wails bindings.
- Complete P0 then decide release version (likely 0.2.0).

## 2026-12-19 — Unit-test checkpoint and frontend plan

### What was added

- Domain tests for risk ordering, scope and action validation.
- Application-service tests for `Info` and sorted preset summaries.
- Preset loader/validator tests for file/directory loading and rejected
  documents (schema, version, risk, action, source, age range).
- Extra scanner tests for disabled rules, tree-rule excludes, file excludes,
  missing paths and protected files inside a tree.
- Local filesystem tests for `Stat`, `SystemClock`, missing paths and cancelled
  walks.
- Version `String()` test and CLI flag parsing test.

### Coverage snapshot

`go test -cover ./internal/... ./presets ./cmd/...` at this checkpoint:

| Package | Statement coverage |
|---|---|
| `internal/domain` | 100.0% |
| `internal/app` | 92.9% |
| `internal/engine/rules` | 85.4% |
| `internal/engine/paths` | 83.6% |
| `internal/engine/scan` | 81.3% |
| `presets` | 78.6% |
| `internal/engine/protect` | 68.9% |
| `internal/platform/local` | 63.3% |
| `internal/version` | 100.0% |
| `cmd/dmctl` | 4.9% (argument parsing only) |

Coverage is a diagnostic, not a target. The missing areas are mostly
platform-error branches and CLI command execution; safety-critical invariants
have explicit tests.

### Frontend plan

Wrote `docs/frontend-plan.md`, covering:

- React + TypeScript + Vite with Wails bindings and a single `lib/bridge.ts`
  facade.
- Hash routing, TanStack Query for binding-backed data, Zustand for UI-only
  state, TanStack Table/Virtual for candidate lists.
- Radix primitives, CSS variables/CSS Modules, command palette and keyboard
  first design; no fixed-theme component kit.
- Feature isolation and a test stack of Vitest, Testing Library and Playwright
  with a mock bridge.
- Phased rollout: F1 foundation, F2 scan UI, F3 review/execute, F4 Regelwerk
  management, F5 settings/polish.
- Patterns borrowed from VS Code, Obsidian, Linear, Raycast and SillyTavern,
  with explicit security boundaries.

### Pitfall to remember

A validation test was initially placed under `internal/presets` although the
preset loader lives in the root `presets` package; Go correctly failed to build
it. It was moved to `presets/validation_test.go`. When adding package-named
tests, check the package path first.

### Next test-first target

The next feature is the application-level scan session. Tests should be written
before implementation for:

- stable `scanID` creation and lookup,
- paging boundaries and deterministic ordering,
- cancellation and unknown-session errors,
- merged candidates and warning propagation,
- no destructive methods on the session API.

## 2026-12-19 — UX / user-flow plan

Wrote `docs/ux-plan.md` after clarifying that the requested frontend plan must
be a complete operator flow, not just a library list. Decisions recorded there:

- Overview is never empty: it always shows the next action plus volume, last
  scan, pending plan, Regelwerk status and recent activity in the relevant
  states.
- The scan list treats **Risk** as the "importance" signal for now; a separate
  user pin/priority is reserved for the policy layer and never weakens Risk.
- Row click opens details; only the checkbox selects. Bulk selection requires a
  scope+summary confirmation; no implicit select-all.
- Execute is a separate route and confirmation flow; default focus is Cancel,
  no remembered authorization, and reversible vs irreversible strategies are
  shown before approval.
- Regelwerk import is: parse/validate → full rule preview → choose rules →
  explicit confirmation → import disabled by default. Built-ins are read-only;
  editing requires a fork. Rule testing is read-only.
- Confirmation matrix covers bulk select, execute, permanent delete, enabling a
  pack, pack updates, deleting a user pack and resetting settings.
- The plan references SillyTavern's preset/asset import model as well as VS
  Code/Obsidian/Linear/Raycast interaction patterns, but deliberately excludes
  arbitrary scripted extensions or silent auto-apply.

This is a design document only; no UI code or backend session API was implemented
in this step.

## 2026-12-19 — Visual direction and list-selection refinement

- Reviewed mature desktop patterns: VS Code (activity/sidebar separation,
  command registry), Obsidian (local themes, CSS snippets, workspace),
  Linear (restrained dense UI), Raycast (command-first), Notion/SillyTavern
  (cover images/theme personalization).
- Decided Overview is the only dashboard; six stable sidebar entries remain.
  Advanced features go through the command palette and contextual actions.
- Dashboard charts must show numbers and labels, have explicit empty/loading
  error states, and avoid decorative chartjunk. Risk colours are semantic and
  fixed across themes.
- Wallpapers are local-only and user-controlled (blur/dim/reset), limited to
  Overview/ambient shell areas; tables, review/execution and confirmation
  dialogs remain opaque and high contrast.
- Refined the two-click selection idea: row click sets focus/open details;
  checkbox click selects. Direct checkbox click remains one click. This matches
  the user's "first inspect, then select" intent without making selection
  undiscoverable or requiring two clicks on the same target. Selection is still
  never authorization.
- No UI code was changed; frontend F1/F2 implementation still follows the plan.

## 2026-12-19 — Ownership rule elevated to a hard requirement

The user clarified that "atomic modules are all self-owned" is the most
important prerequisite: both foundational operations and UI controls must be
owned by Kustos so requirements, visuals and extensions can change without
rewriting feature code.

- Added ADR 0002 (`docs/adr/0002-owned-atomic-modules.md`).
- Updated `docs/frontend-plan.md` with the ownership principle and F1 primitive
  contract/test requirements.
- Added roadmap section 1b for the frontend ownership foundation.
- Boundary clarified: "owned" means Kustos owns contract, semantics,
  accessibility, variants, tokens and tests; we do not reimplement the browser,
  Win32 or a rendering engine. Third-party headless/logic libraries are allowed
  only as implementation details behind adapters.
- Backend already follows this direction: `os`/syscalls are behind platform
  adapters; domain/engine depend on consumer-owned ports; Wails is confined to
  the thin facade.
- Frontend feature pages must not import Radix, TanStack, router internals or
  Wails runtime directly. The same rule applies to shared route keys, query
  keys, command IDs and event names.
- Risk: wrapper sprawl. Keep the primitive API small, test every state that
  matters and add primitives only when a feature needs them.

## 2026-12-19 — F1 frontend ownership foundation (first slice)

### Implemented

- Design tokens extracted to `frontend/src/styles/tokens.css`; added UI,
  semantic risk, spacing, motion and theme/wallpaper-ready variables.
- Owned primitives in `frontend/src/components/ui`:
  Button, Badge, Checkbox, Field, Input, Progress, EmptyState, Alert, Kbd,
  PathDisplay, Tooltip, Dialog, Drawer. Dialog/Drawer use a shared focus-trap
  hook; no third-party UI package is imported.
- Vitest + Testing Library + user-event + jsdom; `vitest.config.ts` and test
  setup with cleanup/restoreAllMocks.
- Mock bridge facade and an App shell test; tests do not call the Go service.
- Import-boundary test forbids feature/app code from importing Radix, TanStack,
  router internals or Wails runtime directly.
- Scan placeholder migrated to owned `Button`/`EmptyState`.
- `scripts/verify.ps1` and CI now run frontend tests.

### Verification

- `npm test`: 4 files / 14 tests passed.
- `npm run typecheck` and `npm run build` pass.
- Test coverage includes focus, Escape, disabled, loading, error, selected,
  invalid and read-only states, plus ARIA roles on primitives.

### Pitfalls found and fixes

1. **Generated models are TypeScript interfaces, not classes** — the first mock
   bridge called `new Info(...)`; typecheck and runtime failed. The mock now uses
   typed object literals.
2. **ReactNode in class composition** — `error && "is-invalid"` produced a
   ReactNode union and broke `cx`; replaced with an explicit ternary.
3. **Ambiguous screen queries** — `Regelwerk` appears in the brand, topbar and
   stats; the shell test uses unique text (`builtin.core`) instead of a generic
   label.
4. **Wails runtime emits a browser-preview warning under jsdom** — tests still
   pass and the bridge calls are spied; the warning is noise to clean up when a
   dedicated Wails runtime mock is added.
5. **CSS import order** — tokens are imported before the legacy stylesheet and
   primitive CSS after it; this keeps existing shell styles working while
   primitives own new classes.

### Remaining in F1

- QueryClient/ErrorBoundary/theme providers and hash routing.
- Command registry and `Ctrl+K` command palette.
- Visual review/capture for primitives.
- Sidebar navigation is still app-level native markup; migrate it to an owned
  pattern when routing lands.

## 2026-12-19 — Stage A: in-memory ScanSession

Implemented the application-level read-only scan session, following the agreed
priority order.

- `internal/app.ScanManager`: asynchronous `Start`, `GetPage`, `Cancel` and
  `Wait`; stable `scan_<random>` IDs; running/completed/cancelled/failed states.
- Paging: default 100, maximum 500, negative offsets rejected, out-of-range
  offsets return an empty page; each page deep-copies candidate slices.
- Errors: unknown sessions return `ErrScanNotFound`; scanner failures become
  `failed` sessions with an error message.
- `Service` owns a manager wired to `scan.New(local.FileSystem, SystemClock,
  built-in presets, protect.Default())`; `KustosService` exposes `StartScan`,
  `GetScanPage`, `CancelScan`.
- Wails bindings regenerated; `lib/bridge.ts` exposes the three scan methods.
- Seven manager tests added for completion/paging, copy isolation, bounds,
  unknown IDs, scanner failure, cancellation and distinct IDs.

### Verification

- `go test ./...` and `go vet ./...` pass.
- Frontend typecheck and 14 tests pass after regenerating bindings.
- Wails desktop build succeeds with the new service methods.
- No destructive capability was added.

### Known limitations / next pitfalls

- Sessions are in-memory and never evicted; restarting the app loses results.
- The scanner still buffers and merges candidates before invoking the sink, so
  `GetPage` is a read-side paging boundary, not true streaming yet.
- No progress events are emitted; the UI can poll `GetPage` and read
  `ScanPage.Progress` for now.
- Cross-pack/user-override precedence and `requires` propagation remain the
  next Stage A item and must be defined before Planner work.
- Unique-ID collision checking is not enforced for custom ID generators; the
  production generator uses cryptographic random IDs.

## 2026-12-19 — Stage A: Policy resolver and requires propagation

### Implemented

- Added `internal/engine/policy` with:
  - `RuleOverride` (preset/rule target, enable/disable, risk override).
  - `Snapshot` containing filtered effective presets plus source versions and
    rule counts.
  - `Resolver.Resolve`: starts from `EnabledByDefault`, applies rule overrides,
    rejects unknown/duplicate targets and invalid risk values, and prevents a
    risk override from lowering a rule's authored risk.
- Cross-pack behavior is additive: all enabled rules remain in the snapshot;
  the scanner merges candidates, takes the highest risk and unions requirements
  from all matching rules. No pack silently suppresses another.
- Added `Requires` to `domain.Candidate`; the scanner now copies requirements
  on first match and unions `elevation` / `appClosed` when rules merge.
- Scanner no longer decides enablement: the policy layer filters rules and the
  scanner scans exactly the rules it receives. `app.New` and `dmctl scan`
  resolve the default policy before constructing the scanner.
- `ScanManager` pages now deep-copy `Requires.AppClosed` as well as rule IDs and
  evidence.

### Verification

- Policy tests cover defaults, enable/disable, risk raise, risk-lowering
  rejection, unknown/duplicate overrides, deep-copy isolation and cross-pack
  additivity.
- Scanner tests cover requirement union and highest-risk merge.
- Application tests verify the built-in default policy resolves to 3 presets
  and 15 enabled rules.
- `go test ./...` passes; CLI scan still returns candidates with `requires`.

### Pitfalls found and fixes

1. **Scanner and Policy both owning enablement** — the scanner previously
   skipped `enabledByDefault` rules. This would block a user override that
   enabled a default-off rule. Enablement now belongs solely to Policy; the
   scanner scans the rule set it is handed.
2. **Slice aliasing in page copies** — `Requires.AppClosed` is a slice and was
   initially missed by `cloneCandidate`. The page-copy test now mutates both
   rule IDs and required app names to prove isolation.
3. **Risk override semantics** — allowing arbitrary risk lowering would reduce
   confirmation friction. The resolver only permits raising risk; lowering it
   requires explicitly editing/forking the preset.

### Remaining before Stage B

- Persist user overrides and expose them through settings/Regelwerk UI.
- Freeze the complete policy snapshot/hash in plans; each scan page now records
  policy version metadata (`policyVersions`), but not the full effective rule
  snapshot.
- `Snapshot` is defined and used by the app composition root.

## Stage A status

ScanSession (in-memory, paged, cancellable, versioned) and the Policy resolver
(effective rules, additive cross-pack precedence, enable/disable and
risk-raise-only overrides, immutable snapshot) are implemented. `requires`
metadata now reaches candidates. Remaining deferred work is user-override
persistence/UI, session persistence/streaming/progress events, and full policy
snapshot freezing in Stage B plans.

## 2026-12-19 — Stage B minimal framework: Plan, PlanStore, Authorizer

Implemented the smallest safe plan/authorization slice without adding any
execution or file-mutation capability.

### Implemented

- Domain `Plan` now carries `ScanID`, `PolicyVersions` and canonical-hash
  content; `PresetVersion` moved to domain and policy aliases it.
- `PlanManager.Build`:
  - requires a completed scan and at least one selected candidate;
  - rejects empty/duplicate/unknown IDs and protected candidates;
  - produces deterministic candidate ordering;
  - computes highest risk and elevation requirement;
  - freezes scan ID, preset IDs and policy versions;
  - generates a plan ID and canonical SHA-256 plan hash.
- `PlanHash` canonicalizes preset IDs, policy versions, candidates, rule IDs,
  evidence, required apps and UTC timestamps while excluding plan ID/hash.
- `MemoryPlanStore`: deep-copies plans, rejects duplicate IDs, verifies hash on
  save and load.
- `Authorizer`:
  - issues a risk-flavoured confirmation phrase containing plan ID and hash
    prefix;
  - requires the exact phrase;
  - removes the challenge after confirmation;
  - mints a single-use, 10-minute token bound to plan ID + plan hash;
  - `Consume` atomically validates and invalidates the token.
- `Service`/`KustosService` expose BuildPlan, GetPlan, PlanChallenge and
  ConfirmPlan; bindings and `lib/bridge.ts` updated. No executor endpoint exists.
- Minimum-framework tests cover plan freezing, invalid selections, protected
  candidates, incomplete scans, canonical hashing, tamper detection, store
  integrity, wrong/reused challenges, single-use tokens, expiry and plan
  cleanup.

### Pitfalls found and fixes

1. **Policy type ownership** — `PresetVersion` lived in the policy package but
   plans are domain state. Moved it to `domain` with a policy alias so both scan
   DTOs and plans share one serializable type.
2. **Plan hash canonicalization** — hashing raw Go values would make equivalent
   slices hash differently. The hash input sorts ID lists, rule IDs, evidence,
   required apps and candidates, and normalizes timestamps to UTC. Plan ID and
   hash are excluded.
3. **Hash comparison** — replaced a hand-written byte comparison with
   `crypto/subtle.ConstantTimeCompare`.
4. **Plan identity vs plan content** — the plan ID is random and excluded from
   the hash; identical frozen content at the same timestamp hashes the same,
   while content changes always change the hash. Token binding still stores both
   plan ID and hash.
5. **Challenge reuse** — a challenge is deleted after a successful confirmation;
   tests prove it cannot be reused. Wrong answers do not consume it.
6. **No execution** — `Consume` exists and is tested, but is not exposed through
   Wails; there is no executor, journal or file-action path in this build.

### Remaining before execution

- Execution-time precondition revalidation and hard-link behavior for tree
  contents.
- Persistent plan storage and invalidation when policy/rules change.
- Executor integration must consume the token and re-verify the plan hash.
- Challenge phrases are currently deterministic for a plan (containing ID/hash);
  a future UI can add typed risk-specific challenges, but the token remains the
  authorization artifact.
- Plan review UI and the full authorization state machine.

## 2026-12-19 — Plan preconditions, overlap and hard links

### Implemented

- `FileSystem.Stat`/`Walk` entries now optionally carry Windows file identity
  (volume serial + file index) and hard-link count.
- Added Windows process enumeration via Toolhelp32 (`local.Process`); non-Windows
  has a documented no-op fallback.
- Plan build now:
  - re-checks the hard protection policy;
  - rejects parent/child overlap between a tree and another selected candidate;
  - rejects two file candidates that resolve to the same file identity;
  - rejects a selected file whose size or modification time changed since scan;
  - rejects missing files, type changes and reparse points;
  - records per-candidate preconditions: file ID, size, mtime, link count,
    elevation, required apps, running apps and warnings;
  - adds hard-link and tree-content warnings;
  - includes preconditions and warnings in the canonical plan hash.
- Wails models will expose the new plan precondition data after regeneration.

### Pitfalls found and fixes

1. **Tree candidates are not single files** — their `Size` is an aggregate, so
   plan preconditions compare a tree's mtime/type but not its aggregate size
   against a directory `Stat`.
2. **Hard links are identity, not path** — two paths can point at the same file.
   The planner now rejects duplicate file identities in one plan and warns when
   a selected file has multiple links.
3. **Tree roots hide inner hard links** — the planner can validate the tree root
   identity but not every descendant without a fresh full scan; it emits a
   warning rather than pretending the tree is link-safe.
4. **Process state is a precondition, not a failure by itself** — running
   required apps are recorded on the plan and surfaced as warnings; the future
   executor must re-check them.
5. **Tests needed real environment adapters** — plan tests now use a fake
   filesystem/process/protection environment, and the fake scan candidates have
   matching file metadata; otherwise precondition checks correctly rejected
   them.

### Remaining

- Plan persistence/invalidation.
- Executor-time revalidation and token consumption.
- Tree-internal hard-link awareness, if the execution model needs it.
- Plan review UI.

## 2026-12-19 — First runnable pages

### Implemented

- `ScanPage` is now functional against the real Wails service:
  - preset selection;
  - start/cancel scan;
  - poll `GetScanPage` while running;
  - paged candidate table, warnings, progress and policy versions;
  - row click opens a candidate detail drawer; the checkbox is the separate
    selection target (inspect-first selection);
  - Build plan uses the selected candidate IDs and passes the returned plan to
    the app shell.
- App shell keeps the current scan ID across section navigation so the Scan page
  can resume polling when revisited. Candidate selection is intentionally not
  persisted across a remount yet.
- `ReviewPage` now shows:
  - frozen plan metadata and hash prefix;
  - candidates, preconditions and warnings;
  - challenge request and exact typed confirmation;
  - an explicit statement that token issuance does not execute anything.
- Added a dedicated local-only Community window as a reserved navigation entry.
  No network, import, download or execution capability was added.
- Overview now has direct `Open scan` and `Open Regelwerk` actions.
- Added page tests for start-scan → select → plan build, challenge/confirm, and
  the empty review state.

### Verification

- `npm test`: 5 files / 17 tests pass.
- `npm run typecheck` and `npm run build` pass.
- A one-off backend integration run with `builtin.office` completed a scan,
  built a 2-candidate plan with 2 preconditions, generated a challenge and
  issued a token; the temporary program was removed afterward.
- Wails desktop build and a 4-second launch smoke test succeed.

### Pitfalls found and fixes

1. **Scan state was lost on section navigation** — the Scan page unmounted and
   its polling stopped. The app shell now owns the active scan ID and passes it
   back when the page is revisited; selection state is still page-local.
2. **Rows must not be checkboxes** — clicking a row opens details, while only
   the explicit checkbox adds to selection. This implements the inspect-first
   interaction without making selection a side effect of viewing.
3. **Wails generated nullable arrays** — plan/candidate fields are nullable;
   the UI normalizes every collection with `?? []`.
4. **Plan confirmation is not execution** — the Review page deliberately has no
   Execute button. The challenge can mint a token, but no executor consumes it.
5. **Community is a reserved surface** — the nav entry exists, but there is no
   network client or pack import path behind it.

### Remaining

- Providers, hash routing, command palette and owned sidebar navigation
  (F1 remainder).
- History/Settings pages are still informational placeholders.
- Execution, verification, undo and execution UI (Stage C).
- Persistent scan sessions and plan storage.

## 2026-12-19 — UI feedback pass: density, summary, overview and chrome

The user's main UI criticisms were: a promotional Overview, overly loose
result rows, too many rows per page, hidden right-hand columns, no aggregate
scan summary, missing page count and the default native window chrome. Also
asked where the visual inspiration came from.

### Design inspiration (explicit)

- Shell/sidebar and command-first structure: VS Code, Obsidian and Linear.
- The dark slate + muted warm gold + serif display treatment is closest to
  Obsidian's local workspace aesthetic; that is the source of the "seen it
  before" feeling.
- Dense table patterns: VS Code/Linear/desktop data tools; the first table
  implementation was too loose for this density.
- Community preset management model: SillyTavern (preset/asset import,
  versioning, community packs), with Kustos' explicit preview/enable safety gate.
- Landing-page-style hero copy and decorative K mark did not come from desktop
  tools; that is exactly why it felt promotional and was removed.

The next direction is a desktop **workbench**, not a landing page: progress and
status, evidence-bearing tables, restrained serif only for section titles.

### Changes

- Overview replaced by a workspace dashboard: build summary cards, pipeline
  availability, installed presets table and direct actions. Removed the hero
  marketing block and tagline headline.
- Scan page:
  - 20 rows per page instead of 50;
  - compact row padding;
  - fixed table layout and explicit column widths so all columns fit the target
    window width without horizontal scrolling;
  - Rule column shows the first rule plus a count, with the full list in the
    detail drawer/tooltip;
  - explicit `Page X of Y` plus visible item range;
  - whole-scan candidate summary (candidate count, sum of candidate sizes,
    file/tree roots, scanned files/dirs/bytes and risk distribution).
- Added `app.CandidateSummary`, computed by the session across all settled
  candidates, not just the currently loaded page.
- Added dark native Windows title-bar colors, title text and border; added
  minimum window dimensions. This keeps native resize/snap/accessibility
  behavior while removing the mismatched light chrome.

### Pitfalls found and fixes

1. **Per-page summary would lie** — risk/size totals computed only from the
   loaded page are misleading. Candidate aggregates now come from the whole
   session DTO.
2. **Fixed table layout must be paired with column widths** — without colgroup
   widths and ellipsis rules, fixed layout can crush or overflow columns. The
   scan table now has explicit select/risk/size/files/rules widths.
3. **Fewer rows per page does not help if row height is large** — both page size
   and vertical padding were reduced.
4. **Native chrome vs custom chrome** — full frameless title bars need custom
   drag regions, min/max/close, double-click maximize, edge resizing, Windows
   10/11 and high-DPI testing. This pass only re-themed the native title bar;
   frameless remains a separate decision.

### Remaining UI work

- Decide whether to adopt a full frameless custom title bar.
- Providers, hash routing, command palette and owned sidebar nav.
- Full plan evidence/dry-run view and execution UI.
- History and settings are intentionally still minimal.

## 2026-12-19 — Bounded scrolling for warnings and candidate lists

The user reported that 72 plan warnings expanded vertically and that candidates
still behaved like an unbounded page list; also questioned whether the page
scrollbar should remain.

### Implemented

- Added owned `ScrollBox` primitive with `maxHeight`, focus-visible outline,
  ARIA region label when provided and styled thin native scrollbars.
- Plan warnings now render inside a 180px scroll box.
- Scan warnings render inside a 160px scroll box instead of truncating to five.
- Scan candidate table is inside a 430px scroll box; plan candidates 360px;
  preconditions 260px. Table headers are sticky within those boxes.
- Page-level scrollbar remains: it is the correct fallback when the overall
  window content exceeds the viewport. It was styled thinner/darker, not hidden.
- Added a ScrollBox primitive test; frontend tests are now 18.

### Important distinction

This is a **bounded scroll list**, not engine-level streaming. The scanner still
buffers/merges candidates and the UI polls completed pages. Real incremental
candidate updates during a scan would require changing the scanner sink and
session storage, and is not part of this pass.

### Why keep the outer scrollbar

Hiding the outer scrollbar would only hide overflow, not remove it. The inner
list boxes keep local lists bounded; the outer scrollbar stays for accessibility
and for small windows where the overview/summary panels themselves exceed the
window height.

## 2026-12-19 — Virtualized warning lists and Options menu

The user accepted the virtualized-list direction and asked that Settings move
out of the sidebar into an Options menu with a series of options that includes
Settings.

### Implemented

- Added owned `VirtualList` primitive:
  - fixed row height, overscan, only visible rows mounted;
  - retains native scrollbar and keyboard-scroll/focus behavior;
  - used for plan and scan warning lists.
- Candidate tables remain paginated at 20 rows and use bounded `ScrollBox`
  containers; at this page size virtualization is not needed yet.
- Added owned `Menu` primitive (trigger, roving arrow navigation, Escape,
  outside click, ARIA menu semantics).
- App topbar now has an `Options` menu with:
  - Settings
  - Reload workspace data
  - About Kustos
- Settings is removed from the sidebar; the Settings page has a back action.
- Settings is still a route internally, so the topbar title falls back correctly
  when it is active even though it is not in the primary navigation.

### Pitfalls found and fixes

1. **Settings not in the sidebar means no matching section metadata** — the
   topbar previously fell back to Overview. It now has a Settings fallback.
2. **Reloading data must set loading state** — otherwise the reload appears to
   do nothing and error state could remain.
3. **Fixed-row-height virtual lists truncate long rows** — warning rows are
   nowrap with ellipsis and a title tooltip; variable-height wrapping is not
   supported by this virtual list.
4. **Candidate virtualization is unnecessary at 20 rows** — the bounded table
   already limits DOM cost. The primitive is ready if the page size or load
   model changes.
5. **Settings is a utility, not a primary destination** — the six primary
   sidebar destinations remain overview/scan/review/history/regelwerk/community;
   Settings and About are secondary topbar actions.

### Current frontend test state

- 5 test files, 21 tests pass.
- Typecheck/build pass.
- Wails desktop build/smoke test is rerun after the change.

## 2026-12-19 — Owned frameless window chrome and explicit Options trigger

The user could not see the previous text "Options" control, asked whether a
logo-click menu is dated, and asked for a fully Kustos-owned window border.

### Decisions

- The logo now means **home**, not a hidden menu. Clicking it returns to
  Overview.
- Options is an explicit three-dot icon button with `aria-label="Options"` in
  the topbar. It opens Settings, Reload workspace data and About Kustos.
- The native Windows title bar is replaced by a 34px Kustos-owned frameless
  title bar:
  - K/Regelwerk brand on the left;
  - Local-only status;
  - minimize, maximize/restore and close controls;
  - blank titlebar area can drag the window;
  - logo and window controls are marked no-drag;
  - double-clicking the blank area toggles maximize/restore.

### Implementation notes

- Wails window is now `Frameless: true`.
- Drag behavior uses Wails' `--wails-draggable` CSS mechanism, not browser
  `-webkit-app-region` alone. Controls override it to `no-drag`.
- Window actions live behind `lib/window.ts`; the titlebar does not import the
  Wails runtime directly.
- The fixed 100vh shell moved page scrolling into `.main`; mobile layout gets an
  explicit scroll fallback.
- A titlebar test covers the home action and all three window-control labels.

### Verification

- Frontend tests: 6 files, 22 tests pass.
- `npm run typecheck` and `npm run build` pass.
- Wails desktop build and a launch smoke test pass.
- Real drag/maximize/close behavior still requires manual verification on the
  Windows desktop; the build/launch smoke test covers startup, not gesture
  correctness.

## 2026-12-19 — Titlebar correction: faded chrome, back stack and persistent Options

The user observed that the text Options button was hard to find, clicking a
logo for a menu is dubious, and asked for page-stack back navigation.

### Decisions

- Options is now in the window title bar, always visible, as a three-dot icon
  with an accessible name. It no longer lives only in the page topbar.
- The logo is static and drags the window; it does not navigate home and does
  not open a menu.
- A back button is placed left of the brand. It is disabled at the root level
  and enabled for nested navigation:
  - Overview -> Settings via Options;
  - Scan -> Review after building a plan.
  - Sidebar top-level navigation resets the stack; back returns to the parent
    page instead of duplicating navigation.
- The titlebar is visually faded (translucent, blurred, thin border) and no
  longer repeats the Local-only status; that status stays in the sidebar footer.
- The page-topbar Options was removed to avoid duplicate entry points.

### Implementation notes

- `TitleBar` receives `canGoBack`, `onBack` and the Options menu items.
- App owns a small `backStack` of section IDs; no router is introduced yet.
- Back-stack updates happen only in event handlers, not inside React state
  updaters, to avoid side effects during StrictMode re-renders.
- `SettingsPage` and `ReviewPage` no longer carry their own duplicated back
  buttons; the titlebar owns the navigation affordance.
- A fade/back test covers the enabled Back button and the Settings round trip.

## 2026-12-19 — Titlebar scale, sidebar presence and reducing AI-like uniformity

### Changes

- Raised the custom title bar from 34px to 42px; enlarged brand and window
  controls.
- Removed borders from the shared Button primitive and the titlebar Options
  trigger; hierarchy now comes from fill, hover, focus ring and text weight
  rather than outlines.
- Sidebar widened from 236px to 252px; nav rows are taller with larger labels and
  an accent bar/gradient for the active item instead of an outlined active box.
- Lowered global border contrast and panel shadows, reduced panel/table line
  weight, and increased main-content padding.
- Added restrained color accents (version stat, execution state, active nav) while
  keeping risk colors semantic.

### Options versus direct Settings

- A standalone Options menu is justified only when it carries multiple
  application-level actions. Current items: Settings, Reload workspace data,
  About Kustos.
- If the menu ever shrinks to just Settings, replace it with a direct settings
  button. This decision is now recorded in the UX plan.

### Pitfalls / judgment calls

1. **Borderless buttons can lose affordance** — the primary button keeps a
   filled accent, secondary/ghost buttons keep hover fills, and all buttons keep
   focus-visible outlines. The visible control hierarchy is now less box-like.
2. **Lower contrast can hurt accessibility** — semantic risk colors and
   focus-visible outlines were intentionally left stronger than decorative
   borders.
3. **Wider sidebar reduces content width** — the scan table still fits at the
   current minimum width; this should be rechecked if more columns are added.
4. **Reducing "AI feel" is not a single toggle** — this pass varies hierarchy,
   spacing, line weight and color emphasis while preserving consistent interaction
   behavior. It should be reviewed visually, not only through tests.

## 2026-12-19 — Page hierarchy moves into the main page

The user clarified that the sidebar and the right-hand main page should read as
two systems: the sidebar owns workspace-level destinations, while page hierarchy
belongs inside the main page, with a back button at the top-left near the
sidebar. Sections should also be less card-like.

- Moved the Back button out of the window title bar into the right-hand page
  topbar, left of the page title.
- The window title bar now contains only the static brand, global Options and
  window controls.
- Flattened Overview, Scan and Review sections into open `section` blocks;
  typography, spacing and section headings now carry hierarchy instead of a
  border/background card per section.
- Kept surface panels where they indicate an actual bounded object (tables,
  challenge box, summary cards).
- Updated the back-stack test so Settings opened from Options can return via the
  main-page Back control.
- Clarified in the UX plan that the sidebar, the main page and window chrome are
  three separate layers.

## 2026-12-19 — Scan/Review become task pages; higher-level confirmation

The user reported that the Scan sidebar tab felt heavy, that the Back button did
nothing after some transitions, and that scan results / plan confirmation should
use a higher layer to separate functions.

### Implemented

- Sidebar reduced to four workspace destinations: Overview, History, Regelwerk,
  Community.
- Scan and Review are now task pages reached from Overview or the pending-plan
  callout. Their page metadata shows `Task 1` / `Task 2`; they no longer appear as
  sidebar tabs.
- Overview shows a pending-plan callout when a plan exists, with a direct
  `Open review` action.
- In-page CTA navigation pushes the previous page onto the main-page back stack;
  sidebar top-level navigation still resets it. The Back button now has an
  explicit disabled tooltip at root.
- Plan confirmation moved from an inline section into an owned modal `Dialog`
  (`Review confirmation…`). The modal contains the typed phrase, token issue and
  error feedback. The success alert is shown outside only after the modal closes
  to avoid duplicate messages.
- Added `AppErrorBoundary` so an unexpected render error does not leave a blank
  window; it shows the error message and a Reload Kustos action.

### Checkbox render-error investigation

The reported checkbox render error could not be reproduced against the current
build. Using optional WebView2 CDP debugging (`KUSTOS_WEBVIEW_DEBUG=1`), the
Selection was exercised against both the two-candidate Office scan and the
36k-candidate full scan; no React exception was logged, and the selected count,
size and Build plan button updated correctly. The only console errors were
missing Wails `custom.js`/favicon resources.

The error boundary and a reproducible build are now in place. If the issue
recurs, capture the error text from the fallback or WebView2 console; otherwise
it may have come from an older binary.

### Verification

- Frontend: 7 test files, 24 tests pass.
- Full `scripts/verify.ps1` passes; Wails desktop build and launch smoke test
  pass.
- Live WebView2 check: sidebar shows Overview/History/Regelwerk/Community;
  Overview -> Scan keeps Back enabled and Back returns to Overview; Scan/Review
  do not appear as sidebar tabs.
- The debug-only env flag adds a WebView2 remote-debugging port only when set;
  normal launches remain remote-debugging-free.

## 2026-12-19 — Sidebar identity, Overview/Regelwerk division and confirmation footer

The user asked for larger centered sidebar labels with a logo, a cleaner
confirmation window, and a deliberate hierarchy between the Overview preset
entry and the Regelwerk tab. The Tencent Cloud console screenshot and Kugou
Music were used as references.

### Decisions

- Sidebar now carries the Kustos brand at the top and linear icons for the four
  workspace destinations; labels are larger, centered and no longer use numeric
  indices.
- The window title bar no longer repeats the brand; it is purely global chrome
  for Options and window controls. The empty left side is the drag region.
- Overview no longer duplicates the full preset table or offers a second
  `Open Regelwerk` hero button. It shows a compact preset snapshot and a single
  `Manage Regelwerk` link; Regelwerk remains the authoritative management page.
- The plan confirmation modal moved its actions into the standard footer:
  `Close` plus `Request confirmation phrase` before a phrase exists, then
  `Close`, `New phrase`, `Confirm plan`. The body now contains only the step
  explanation, challenge phrase and input. This removes the odd left-aligned
  button inside a large bordered box.

### Hierarchy scheme

- L0 window chrome: Options, window controls, drag area; no workspace nav.
- L1 Sidebar: Kustos logo + Overview / History / Regelwerk / Community.
- L2 Task pages: Scan / Review, entered from Overview or a task CTA, back in the
  main page topbar, `Task` marker; not Sidebar tabs.
- L3 Modal: plan confirmation.
- Overview is a dashboard/snapshot; Regelwerk is the single management surface.
  Scan is an action/task rather than a persistent tab.

### Reference analysis

- Kugou Music: persistent library sidebar, main-content local tabs, global player
  layer; home cards are shortcuts, not replacements for library pages.
- Tencent Cloud console: global top bar, product-domain tabs, dashboard resource
  cards/quick access, with management kept in product pages.
- The shared pattern is short persistent primary navigation, task/detail layers
  above it, and dashboard shortcuts that do not recreate management pages.

### Verification

- Frontend tests: 7 files, 24 tests pass.
- Typecheck, full verify, Wails build and smoke test pass.
- Live WebView2 checks confirmed the sidebar shows logo + four centered entries,
  Overview scan navigation keeps Back enabled, and plan confirmation renders its
  actions in the dialog footer.
- Temporary UI screenshots were used for visual review and removed afterward.

### Checkbox page jump: root cause and fix

The second user report showed the entire page moving up with a large blank area
after selecting a checkbox. This was **not** a React render exception; it was a
focus-scroll bug:

- The candidate checkbox used a 1x1, visually hidden native input with
  `position: absolute` but no concrete positioning inside the label.
- Clicking it focused the input; Chromium's focus scrolling then moved the
  document/main scroll container to bring the hidden control into view.
- CDP measurement showed `window.scrollY` and `documentElement.scrollTop` moving
  from 0 to 54 after the click.

Fix:

- Moved the native input onto the visual checkbox box (18x18, `top: 1px;
  left: 0; opacity: 0`) and made the label a positioning context.
- Locked document-level scrolling (`html { overflow: hidden }`) because the shell
  owns scrolling in `.main`.
- CDP verification after the fix: with the checkbox row visible, clicking it
  leaves `window.scrollY`, `documentElement.scrollTop` and `.main.scrollTop`
  unchanged; the checked count still updates. A programmatic click on an
  off-screen row may still scroll that row into view, which is expected browser
  behavior.

## 2026-12-19 — Left-aligned English labels and a less card-like Overview

The user corrected the previous centered-sidebar pass: with variable-length
English labels, left alignment scans better. They also said the Overview cards
still felt AI-generated and asked how to reference Kugou Music more concretely.

### Changes

- Sidebar nav labels now left-align with a 12px icon gap; the logo/brand block
  is left-aligned and the index numbers remain removed.
- Following an Epic Launcher reference, nav labels use bold uppercase type with
  letter spacing, the active state is a solid highlight with a 3px accent bar,
  the sidebar surface is flat dark rather than blurred/gradient, section titles
  are uppercase, and remaining panels use flat surfaces without shadows.
- Sidebar destination labels keep the larger 15px type while the English word
  lengths no longer create uneven centered whitespace.
- Overview's four stat cards were replaced with an open metric band: no borders,
  backgrounds or rounded boxes; four values share one horizontal rhythm.
- Pipeline status pills were replaced by small semantic dots and plain labels;
  the duplicate `Local only` badge was removed from the pipeline header.
- Overview now reads as an editorial summary (metric band → pipeline rows →
  compact preset snapshot) instead of a grid of generated-looking cards.

### Kugou reference, concrete mapping

- Kugou's persistent sidebar: Kustos puts logo, left-aligned nav and icons in the
  sidebar rather than in the window titlebar or as top tabs.
- Kugou's home content lists and row density: Kustos uses an open metric band,
  plain workflow rows and a compact pack snapshot instead of a uniform card grid.
- Kugou's local main-content tabs: Kustos uses task pages (Scan/Review) with the
  main-page back control, so a task never becomes a heavy sidebar tab.
- Kugou's global player is a global layer; Kustos keeps global window controls
  and Options at window level and does not fabricate a fake player/status layer.
- Epic Launcher's contribution is surface and typography: flat near-black
  sidebar, bold uppercase nav/section labels, solid selected nav state and
  lower visual noise. Kustos keeps its gold/serif identity rather than copying
  Epic's blue and game artwork.
- The reusable rule is structural: persistent primary navigation, lighter home
  content, task/detail layers above it, and authoritative management on its own
  page.

### Verification

- Tests: 7 files, 24 tests.
- Typecheck, full verify, Wails build and smoke test pass.
- WebView2 visual capture showed the logo + left-aligned nav, open metric band,
  workflow rows and dialog footer.
- Temporary screenshots were removed after review.

## 2026-12-19 — Round 1: local settings persistence and rule overrides

Priority selected: the first blocker in the feature-completeness checklist,
local persistence plus a real user policy surface. This round covers settings
and rule enable/disable overrides only; plan/scan/audit persistence is next.

### Implemented

- `internal/store` now owns the local data directory and a versioned
  `settings.json`:
  - `%LOCALAPPDATA%\Kustos\settings.json` on Windows;
  - `KUSTOS_DATA_DIR` as an explicit test/support override;
  - schema version and rule override validation;
  - atomic write via same-directory temp file, `Sync`, close and rename;
  - missing file returns defaults; corrupt/future files fail loudly.
- Moved `RuleOverride` into the domain package and kept a policy alias.
- Policy now exposes `EffectiveRules`, including disabled rules and effective
  risk, while preserving the existing `Resolve` scanner snapshot semantics.
- App service:
  - `New()` remains the deterministic in-memory constructor used by tests;
  - `NewLocal()` loads persisted settings for the desktop host;
  - `NewWithStore()` supports tests and explicit data directories;
  - `GetPolicySettings()`, `SetRuleEnabled()`, `ResetRuleOverrides()`;
  - saving validates/resolves before applying, writes settings before swapping
    scanner/policy, and applies new policy to future scans only.
- `ScanManager` now captures its scanner under lock and can atomically swap
  scanner + policy versions for future scans. Running scans keep their original
  policy identity.
- Wails facade exposes the three settings methods; bridge and generated
  bindings were regenerated.
- Regelwerk page now has a rule-policy section with per-rule checkboxes,
  risk/default markers and "Reset overrides"; failures appear as an Alert.
- Settings page shows the local data folder, settings version and override
  count.
- `dmctl scan` reads the same local settings store before resolving policy.

### Verification

- `internal/store` tests: missing file defaults, round-trip, atomic replacement,
  corrupt file, future version, duplicate/invalid overrides and env override.
- Policy tests cover `EffectiveRules` with disabled rules and enable/risk
  overrides.
- App tests cover loading persisted overrides, toggling, persistence across a
  reconstructed service, no-op default removal, risk override preservation,
  reset and policy snapshot changes.
- Frontend tests: 7 files, 25 tests pass; typecheck passes.
- Full `scripts/verify.ps1` passes.
- End-to-end WebView2 check:
  - toggled `builtin.core/core.user-temp` off;
  - `settings.json` in the temporary data directory was written with one
    override;
  - restarted the app and confirmed the checkbox remained off.
- Wails desktop build and launch smoke test pass.

### Next priority

Plan and scan-session persistence, including restart recovery and invalidation
when rules or policy change. After that: profile/scan-root settings and
risk-raise editing.

## 2026-12-19 — Round 2: durable scans, plans and history

Priority selected: scan-session and plan persistence, restart recovery and
policy invalidation. This round adds durable state and a minimal History page;
execution journals/audit history remain pending.

### Implemented

- Local JSON file helpers in `internal/store`:
  - atomic `WriteJSON`, missing-aware `ReadJSON`, safe `ListFiles`;
  - path traversal rejection and owner-only directory creation;
  - `ErrCorrupt` for decode failures; settings now uses the shared writer.
- Scan persistence:
  - terminal scan records written to `scans/<scanId>.json` on completion,
    cancellation or failure;
  - archive restore on startup;
  - restored sessions expose paging, summary, candidate summary, policy
    signature and list entries;
  - running scans are not resumed after process exit.
- Plan persistence:
  - plans written to `plans/<planId>.json` through an atomic file store;
  - hash verified on every read;
  - duplicate IDs rejected;
  - policy signature stored in the plan/hash;
  - scans carry the effective policy signature, and plan building rejects a
    scan whose signature no longer matches;
  - stale plans are rejected by `GetPlan` and skipped by `ListPlans`.
- Policy signature:
  - SHA-256 fingerprint over sorted effective rule definitions, effective risk,
    conditions, paths, requirements and version/enabled counts;
  - recomputed whenever local rule overrides change;
  - future scans use the new signature; existing scans retain the old one.
- Service startup:
  - `NewLocal()` / `NewWithStore()` construct the file plan store, load the
    scan archive and restore terminal scans;
  - `New()` remains deterministic and in-memory for tests.
- New APIs: `ListScans()`, `ListPlans()`, `GetScanPage` and `GetPlan` operate on
  restored data; Wails bindings regenerated.
- History page now lists persisted scans and valid plans with `Open scan` and
  `Open plan` actions; plan errors surface in the page.
- App History state refreshes when entering History and after workspace reload.

### Verification

- Store file helper tests: round-trip, missing file, traversal rejection and
  corrupt JSON.
- Scan archive tests: completed scan persisted, restored page/candidates/policy
  identity and list entry.
- Plan file-store tests: persistence across reopen, duplicate rejection, hash
  tamper rejection, policy-stale rejection and list filtering.
- Service tests: restart restores scans and plans; policy change invalidates
  persisted plans while preserving scan history; plan build rejects a scan from
  a different policy signature.
- Frontend tests: 7 files, 26 tests; typecheck passes.
- Full `scripts/verify.ps1` passes.
- End-to-end WebView2 check:
  - created an Office scan and a plan, saw both files under the temporary data
    directory;
  - restarted the app;
  - History showed one persisted scan and one valid plan;
  - `Open plan` reopened the review task.
- Wails desktop build and launch smoke test pass.

## 2026-12-19 — Round 3: profile, risk-raise editing and settings migration

Priority selected: profiles and the next layer of real settings that can be
enforced immediately without inventing execution semantics.

### Implemented

- Settings schema version 2:
  - added `profile` with `office`, `developer` and `both`;
  - default profile is `both`;
  - version-1 settings files migrate in memory, get default profile `both`, and
    are saved as version 2 on the next write.
- Profile semantics:
  - `office` defaults to `builtin.core` + `builtin.office`;
  - `developer` defaults to `builtin.core` + `builtin.dev`;
  - `both` defaults to all installed packs;
  - profiles only choose initial pack selection for a new scan; they do not
    enable execution or change the effective rule policy.
- `SetProfile` persists and returns the profile plus computed default preset IDs;
  changing profile does not invalidate plans.
- Risk-raise editing:
  - new owned `Select` primitive for profile and risk controls;
  - Regelwerk rule rows expose an effective-risk selector constrained to the
    rule's default risk and higher values;
  - setting the default removes the risk override; setting a lower risk is
    rejected by the policy resolver;
  - risk changes preserve enable/disable overrides and persist in settings.
- Regelwerk and Settings pages updated; Wails methods/bindings regenerated.
- E2E verified profile `office` selects Core + Office, excludes Developer, and
  a raised risk survives app restart.

### Verification

- Store tests: legacy version-1 migration, profile validation and version 2
  round-trip.
- App tests: profile persistence/default preset computation, invalid profile
  rejection, risk raise/persist/reset, lowering rejection and enable/risk merge.
- Frontend tests: 7 files, 27 tests pass; typecheck passes.
- Full `scripts/verify.ps1`, Wails build and smoke test pass.
- WebView2 checks:
  - changed profile to Office and risk to Dangerous;
  - settings.json contained version 2, profile `office` and the risk override;
  - restarted; risk remained Dangerous and the scan page started with Core and
    Office checked, Developer unchecked.

### Next priority

Scan roots, protection extensions and confirmation/cleanup policy settings.
These need explicit engine semantics before exposing destructive options.

## 2026-12-19 — Round 4: scan roots and extension protection

Priority selected: the two remaining settings that can be enforced read-only
without inventing execution behavior: scan-root allow-listing and user-added
protected file extensions.

### Implemented

- Settings schema updated to version 3:
  - added `scanRoots` (one allow-list pattern per entry);
  - added `protectedExtensions`;
  - v1/v2 documents migrate to v3, default profile `Both`, empty scope and
    empty extensions;
  - roots are trimmed/deduplicated; extensions are lowercased and dot-prefixed.
- Scan roots:
  - scanner constructor `NewWithRoots` expands `%VAR%` roots and rejects parent
    traversal or malformed patterns;
  - empty roots preserve default all-rule-path behavior;
  - rules whose resolved paths are outside the configured allow-list are
    skipped;
  - invalid roots fail the save/scan instead of silently scanning everywhere;
  - configured roots matching nothing produce a scan warning.
- Protected extensions:
  - `protect.Policy.WithExtensions` adds extensions without removing built-in
    root/name/segment protection;
  - extension checks are case-insensitive and apply to files as they are
    visited;
  - plan precondition checks use the same effective protection through a
    provider, so a tree containing a newly protected extension is rejected.
- Policy signature:
  - now includes scan roots and protected extensions;
  - changing either invalidates persisted plans through the existing
    signature/stale-plan mechanism.
- API/UI:
  - service `SetScanScope(roots, extensions)`;
  - Settings page has owned multiline `Textarea` controls for roots and
    extensions, plus `Save scope`;
  - errors surface in Settings; Settings shows current persisted values.

### Verification

- Store tests: v2-to-v3 migration, normalization, invalid extension rejection
  and version-3 round-trip.
- Protect tests: extension normalization, case-insensitive protection and
  non-mutation of the base policy.
- Scanner tests: roots restrict rule paths; invalid roots fail the scan.
- Plan tests: extension-protected candidate is rejected at plan time.
- App tests: scan-scope persistence, policy signature change, stale plan
  rejection and invalid root rejection.
- Frontend tests: 7 files, 28 tests; typecheck passes.
- End-to-end WebView2 check:
  - entered `%TEMP%` as scan root and `.docx, .xlsx` as extensions;
  - saved; `settings.json` contained version 3, `scanRoots` and
    `protectedExtensions`;
  - restarted and Settings showed the same scope values.
- Full `scripts/verify.ps1`, Wails build and smoke test pass.

### Next priority

Execution safety chain: journal-first executor, per-item revalidation, trash
strategies, verification and undo. Confirmation levels, retention and cleanup
policy can then be wired to actual execution semantics instead of being inert
settings.

## 2026-12-19 — Round 5: execution journal and move-action foundation

Priority selected: the first layer of the execution safety chain, still
intentionally unreachable from the UI/CLI until the full chain exists.

### Implemented

- New narrow `engine.FileActions` port with only `Move(ctx, source, destination)`.
- Local `FileActions` implementation for quarantine-style moves:
  - rejects identical paths, missing sources, existing destinations, reparse
    points and destinations inside a directory source;
  - creates the destination parent;
  - uses rename only; cross-volume moves fail instead of copy/delete fallback;
  - tests for file and directory moves plus unsafe cases.
- Append-only journal storage:
  - `Store.AppendJSONLine` writes one JSON line, syncs and closes;
  - `Store.ReadJSONLines` scans line by line with missing files as empty;
  - malformed lines surface as errors rather than being dropped.
- `ExecutionJournal` and `FileJournal`:
  - one JSONL file per execution under `executions/<executionId>.jsonl`;
  - statuses for intent/applied/failed/skipped and rollback intent/results;
  - entries record plan ID/hash, candidate ID, action, source/destination,
    file ID/size/mtime, status, error and timestamp;
  - read/list verify version, execution ID and JSON validity;
  - append requires a valid execution ID and status.
- No executor, no authorization-token consumption and no UI/CLI destructive
  path were added in this round.

### Verification

- `FileActions` tests: move file, move tree, destination collision, destination
  inside source and missing source.
- Journal store tests: append/read two entries, missing file and malformed line.
- `FileJournal` tests: persistence across store reopen, ordered read/list,
  invalid execution ID and corrupt line error.
- Go tests pass.
- Full `scripts/verify.ps1` passes; frontend tests remain 28 passing.
- Wails build and launch smoke test pass.

### Next priority

Quarantine executor: consume a confirmed token, verify plan hash/policy
signature, revalidate each item, journal intent before move, verify the move,
record results, and expose no UI until undo is also implemented.

## 2026-12-19 — Round 6: quarantine executor with revalidation

Priority selected: the next execution-safety layer. The executor is intentionally
not wired to Wails, UI or CLI yet because undo remains the next safety gate.

### Implemented

- `QuarantineExecutor`:
  - validates the submitted plan hash;
  - rejects stale policy signatures;
  - verifies the plan in the durable PlanStore and compares hashes;
  - consumes a single-use confirmation token only after plan checks;
  - accepts only the token's own plan;
  - rechecks policy signature before each item;
  - revalidates each candidate immediately before moving:
    - protection policy;
    - scope type;
    - file identity;
    - size;
    - modification time;
    - file hard-link count;
    - running required applications;
    - for tree candidates, walks the tree and rejects protected/reparse
      entries or changed file/byte totals.
  - journals an `intent` before `FileActions.Move`;
  - verifies source disappeared and destination exists with the frozen
    identity/size/mtime;
  - records `applied`, `failed` or `skipped` journal outcomes;
  - item-level failures/skips are journaled and do not prevent other items from
    being processed; fatal token/integrity/journal failures return an error.
- Quarantine destination:
  - `<dataDir>/quarantine/<executionId>/<candidateId>`;
  - generated execution IDs use `exec_` plus cryptographic random bytes;
  - source files/trees are moved with the quarantine move primitive, never
    copied and deleted.
- No Wails method, UI button, CLI command, or service-level execution path was
  added. The executor is testable in Go only.

### Verification

- Executor tests:
  - file candidate moved, token consumed and reuse rejected;
  - source and destination verification;
  - journal intent/applied ordering;
  - changed file size causes skip without move;
  - running required application causes skip;
  - invalid token does not move files;
  - tree candidate moved and verified;
  - changed tree contents cause skip.
- Full Go tests pass.
- Full `scripts/verify.ps1` passes; frontend tests remain 28 passing.
- Wails build and smoke test pass.

### Next priority

Undo/restore of quarantine executions, including journal rollback entries,
source-collision refusal and verification. Only after that should execution be
wired to the service/history/UI.

## 2026-12-19 — Round 7: quarantine undo and restore

Priority selected: complete the backend undo/restore chain before exposing any
execution trigger.

### Implemented

- `QuarantineExecutor.Undo(ctx, executionID, progress)`:
  - reads the per-execution journal;
  - groups records by candidate and works in reverse execution order;
  - restores the most recent applied candidate records;
  - treats a successful `rolled-back` record as already done (idempotent);
  - retries after `rollback-failed` when the conflict is resolved;
  - only restores destinations proven to be under the configured quarantine
    root;
  - refuses to overwrite an existing original source path;
  - refuses when the quarantined item is missing;
  - writes `rollback-intent` before moving;
  - moves from quarantine back to the original path with `FileActions.Move`;
  - verifies restored file identity/size/mtime and that the quarantine copy is
    gone;
  - writes `rolled-back` or `rollback-failed`.
- No service method, Wails binding, UI control or CLI command was added. The
  application still has no execution path.

### Verification

- Undo file:
  - original path restored;
  - quarantine copy removed;
  - journal contains intent/applied/rollback-intent/rolled-back;
  - second Undo is idempotent and adds no records.
- Undo collision:
  - existing original path is never overwritten;
  - journal records `rollback-failed`;
  - quarantined item remains;
  - retry after removing the conflict restores successfully.
- Undo tree:
  - tree restored with content intact.
- All Go tests pass.
- Full `scripts/verify.ps1` passes; frontend tests remain 28 passing.
- Wails build and smoke test pass.

### Next priority

Execution result/history persistence and service APIs. UI execution remains
gated behind the confirmation/policy surface; service integration should expose
status, progress and undo without adding destructive buttons yet.

## 2026-12-19 — Round 8: execution history and service APIs

Priority selected: make execution results durable and queryable without adding
a desktop trigger yet.

### Implemented

- Journal execution lifecycle records:
  - `execution-started`, `execution-completed`, `execution-failed`;
  - plan ID/hash/risk/root requirement captured on journal records;
  - candidate records remain append-only with intent/applied/failed/skipped
    and rollback states.
- `QuarantineExecutor.ExecuteWithID`:
  - returns the generated execution ID after a journal was started;
  - finalizes the execution with completed/failed records even when an item
    failure or fatal policy change occurs;
  - `Execute` remains the engine interface wrapper.
- Service execution APIs (not Wails-bound):
  - `ExecutePlan(planID, token)`;
  - `UndoExecution(executionID)`;
  - `ListExecutions()`;
  - `GetExecution(executionID)`.
- Execution DTOs:
  - `ExecutionSummary`: plan identity, risk/root requirement, completion status,
    timestamps and applied/skipped/failed/restored/rollback-failed counts;
  - `ExecutionItem`: candidate path, current status and error;
  - `ExecutionDetail`: summary plus items.
- Summary/detail derivation from the journal:
  - groups records by candidate;
  - uses the latest candidate status after restore attempts;
  - shows newest executions first;
  - treats journals without completion records as incomplete.
- Local services construct the executor and file journal; in-memory services
  return `ErrExecutionUnavailable` instead of silently pretending to execute.

### Verification

- Service test:
  - creates a real file and immutable plan;
  - gets a challenge and single-use token through the service;
  - executes, verifies the file moved to quarantine;
  - lists the execution and reads its candidate detail;
  - undoes, verifies the file restored and candidate status becomes rolled-back.
- In-memory service test verifies execution/list/get are unavailable/empty
  without a local store.
- Executor tests updated for execution-level journal records.
- Go tests pass.
- Full `scripts/verify.ps1` passes; frontend tests remain 28 passing.
- Wails build and smoke test pass.

### Next priority

Execution history/detail/undo UI and the confirmation surface, followed by
protected UI execution. The backend chain is complete and tested; the desktop
still has no destructive trigger.

## 2026-12-19 — Round 9: execution history and restore UI

Priority selected: expose the already-tested journal through the desktop
History page without adding a Review execution trigger.

### Implemented

- Wails bindings (3 new methods):
  - `ListExecutions`;
  - `GetExecution`;
  - `UndoExecution`.
- Bridge facade and generated models for execution summaries/details.
- History page:
  - new "Recent executions" section;
  - rows show execution ID, start time, status, risk and quarantine/restored/
    failed counts;
  - "Open execution" opens a metadata and per-candidate detail dialog;
  - execution detail shows plan identity, timestamps and applied/skipped/
    failed/restored counts;
  - "Restore N items" calls the undo service and updates the list/detail;
  - undo errors surface in the dialog; a failed open surfaces above the list;
  - no existing history rows changed.
- App state:
  - loads executions together with scans/plans;
  - keeps detail dialog state and busy/error state;
  - refreshes the execution summary and detail after a restore.
- Still no Review execution trigger, no Execute Wails method, and no CLI
  execution command.

### Verification

- Frontend tests: 29 tests, including:
  - history lists execution summaries;
  - opening an execution shows candidate detail;
  - restore calls the bridge with the execution ID;
  - summary updates to restored after undo.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.
- End-to-end seeded WebView2 check:
  - opened a seeded execution from History;
  - the detail dialog showed the candidate;
  - `Restore 1 item` called the real Wails undo API;
  - the quarantined file was restored to its source path and the quarantine
    copy disappeared;
  - the row then reported one restored item.

### Next priority

Wire the confirmed Review plan to execution with the existing challenge/token
flow, quarantine-only strategy, explicit pre-execution summary and progress,
then expose the resulting history naturally. Permanent deletion remains
disabled.

## 2026-12-19 — Round 10: confirmed Review execution and progress UI

Priority selected: connect the already-tested quarantine executor and service
APIs to the Review page, with explicit confirmation and quarantine-only
wording.

### Implemented

- Service:
  - `ExecutePlanWithProgress(planID, token, progress)` passes per-candidate
    callbacks to the executor.
  - Existing `ExecutePlan` remains the non-streaming wrapper.
- Wails facade:
  - new `ExecutePlan(planID, token)` method.
  - emits `kustos:execution-progress` events with `ExecutionProgress` data.
- Frontend bridge:
  - `executePlan` binding;
  - `onExecutionProgress` subscription via the Wails runtime event API.
- Review page:
  - stores the single-use token after confirmation;
  - replaces "Confirm plan" with an explicit `Quarantine N items` action;
  - shows plan risk/hash/count/size in the confirmation dialog;
  - shows a green token-issued state and a warning that execution is
    quarantine-only, reversible and skips changed items;
  - shows a progress bar, processed/total count, message and current path while
    executing;
  - blocks closing the dialog while execution is in flight;
  - shows per-candidate progress events;
  - on success shows execution summary and an `Open execution history` action;
  - on failure displays the error, clears the token/challenge and requires new
    confirmation.
- App:
  - passes History navigation to Review;
  - About text now says confirmed plans can be quarantined and restored while
    permanent deletion is unavailable.
- No permanent delete, recycle-bin strategy, elevation helper or CLI execution
  command was added.

### Verification

- Frontend tests: 30 tests, including:
  - exact phrase confirmation;
  - `ExecutePlan` called with the exact plan ID and token;
  - progress bar and initial progress state;
  - progress event updates processed/total/message;
  - result summary and History handoff.
- Go tests include `ExecutePlanWithProgress` callback verification.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.
- End-to-end WebView2 check with a real old temp file:
  - set the process `TEMP` to an isolated directory and scan root to `%TEMP%`;
  - scan found the file, selected it and built a plan;
  - Review requested and confirmed the exact challenge phrase;
  - `Quarantine 1 item` removed the source and left one quarantined candidate;
  - History listed the execution, opened its detail and showed the candidate;
  - `Restore 1 item` restored the source and emptied the quarantine;
  - the row then showed one restored item.

### Next priority

Confirmation/cleanup policy settings now that execution exists: configurable
confirmation levels, recycle-bin versus quarantine strategy, retention and
cleanup of quarantine, plus audit history surfaces. Permanent deletion should
remain explicit and disabled by default.

## 2026-12-19 — Round 11: confirmation levels

Priority selected: make confirmation friction user-configurable without adding
another trash strategy yet.

### Implemented

- Settings schema v4:
  - `confirmationLevel` with `standard` and `strict`;
  - default is `standard`;
  - v1/v2/v3 documents migrate to v4 and default to standard.
- Authorizer:
  - challenge prefix uses the live confirmation-level provider;
  - standard keeps the risk-based prefixes;
  - strict always uses `I CONFIRM DANGEROUS`;
  - `SetConfirmationLevelProvider` and `Reset` added.
- Service:
  - `SetConfirmationLevel` validates, persists, updates state and clears
    outstanding challenges/tokens;
  - changing the level does not invalidate plans or their policy signature;
  - confirmation level is included in `PolicySettings`.
- Wails/bridge:
  - `SetConfirmationLevel` binding;
  - Settings page has a confirmation-level selector and shows the current
    quarantine-only strategy.
- Still no recycle-bin/permanent-delete strategy; quarantine remains the only
  execution action.

### Verification

- Store tests: v3 migration, default level, invalid level rejection.
- Authorizer tests: strict prefix for a safe plan; reset invalidates a challenge.
- Service tests: level persistence, token clearing, plan remains valid, strict
  challenge prefix after change.
- Frontend tests: 30 tests; Settings selection calls the bridge.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Execution strategy settings: implement Windows Recycle Bin as an explicit
alternative to Kustos quarantine, journal it separately, show the strategy in
Review/History, and make clear that Kustos cannot restore a recycle-bin item.
Permanent deletion remains disabled.

## 2026-12-19 — Round 12: Windows Recycle Bin execution strategy

Priority selected: make the distinction between Kustos quarantine and the
Windows Recycle Bin explicit and usable.

### Implemented

- Settings schema v5:
  - `executionStrategy` with `quarantine` and `recycle-bin`;
  - default remains `quarantine`;
  - v1–v4 migrate to v5.
- Execution strategy participates in the policy signature, so changing it
  invalidates existing plans and clears outstanding challenges/tokens.
- `FileActions.Recycle` port:
  - Windows adapter uses `SHFileOperationW` with `FOF_ALLOWUNDO` and silent
    flags;
  - validates source/reparse/volume root;
  - verifies the source disappears;
  - non-Windows stub returns unsupported.
- Executor:
  - captures the active strategy;
  - quarantine entries remain `Move`/restore-capable;
  - recycle entries use `Recycle`, record action/strategy and cannot be
    restored by Kustos Undo;
  - post-action verification runs for both strategies.
- Execution summaries:
  - include strategy, recycled count and restorable count;
  - History shows `Recycled` for recycle-bin executions and offers Restore only
    for quarantine executions.
- Settings/UI:
  - execution strategy selector (Kustos quarantine / Windows Recycle Bin);
  - Review dialog has strategy-specific wording and action label
    (`Quarantine N items` / `Recycle N items`);
  - Review result and History detail show strategy;
  - Recycle Bin detail says Windows owns restore and provides no Kustos Restore.
- No permanent deletion was added.

### Verification

- Store tests: default strategy, v4→v5 migration, invalid strategy rejection.
- Service tests: strategy persistence, policy signature change, stale plans,
  token clearing and invalid strategy rejection.
- Executor tests: recycle strategy uses the recycle action, records
  `recycle-bin`, verifies source removal, reports zero restorable items, and
  Undo does not append restore records.
- Frontend tests: 32 tests, including Settings strategy selection, Review
  Recycle action/label, and History Recycle detail without Restore.
- End-to-end Windows WebView2 test:
  - Recycle Bin was confirmed empty before the test;
  - created an isolated old temp file and scanned it;
  - built a plan, confirmed the phrase and clicked `Recycle 1 item`;
  - source disappeared and Kustos quarantine stayed empty;
  - History showed the execution with Strategy `Recycle Bin`, Recycled `1`,
    and no Restore button;
  - Windows Explorer Recycle Bin contained the test file;
  - after stopping the app, the single test item was removed from the Recycle
    Bin; the source remained absent.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Quarantine retention and explicit cleanup, followed by permanent-delete policy
and audit history surfaces. Permanent-delete should remain explicit, disabled
by default and require the strongest confirmation.

## 2026-12-19 — Round 13: execution audit events and history filters

Priority selected: make the existing append-only execution journal visible and
filterable in the desktop UI before adding another destructive policy surface.

### Implemented

- Backend execution detail:
  - added `ExecutionEvent` DTO;
  - `GetExecution` includes every journal record as an event with timestamp,
    status, action, candidate, path, destination and error.
- History:
  - execution filters for status, strategy and free-text execution/plan ID;
  - filtered count in the section header;
  - explicit empty-filter state;
  - execution detail now shows an `Append-only audit` table with journal
    events.
- Frontend types/mocks and tests updated.
- No new file mutation, cleanup or permanent deletion was introduced.

### Verification

- Service test verifies execution detail events start with
  `execution-started` and end with `execution-completed`.
- Frontend tests: 33 tests, including:
  - filtering executions by strategy;
  - search filters returning an explicit no-match state;
  - audit events visible in the execution detail.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Quarantine retention and explicit cleanup. This will require a separate
strong-confirmation path and an audit trail for irreversible cleanup; permanent
deletion remains disabled until that path is implemented and tested.

## 2026-12-19 — Round 14: quarantine retention and explicit cleanup backend

Priority selected: implement the irreversible cleanup path in the backend first,
with a typed phrase tied to the exact expired item set. UI and Wails bindings
remain pending.

### Implemented

- Settings schema v6:
  - `quarantineRetentionDays`, 0–365, default 0 (keep forever);
  - v5→v6 migration.
- Service `SetQuarantineRetentionDays` persists the threshold without changing
  plan policy or existing authorization.
- `FileActions.PermanentDelete` port and local implementation:
  - only used by explicit quarantine cleanup;
  - rejects reparse points and volume roots;
  - verifies the source disappears after permanent removal.
- Executor cleanup methods:
  - `PreviewQuarantineCleanup` lists applied Kustos-quarantine items older than
    the retention window;
  - preview includes original source, quarantine destination, size, applied
    time and a phrase bound to the exact item set;
  - `PurgeExpiredQuarantine` validates the phrase, journals `purge-intent`
    before deletion, permanently deletes only paths inside the quarantine root,
    verifies removal and journals `purged`/`purge-failed`;
  - recycle-bin entries are never eligible;
  - zero retention returns an empty preview.
- Execution summary/detail:
  - added `purged` count and purge journal statuses;
  - Undo explicitly skips purged/purge-intent/purge-failed items;
  - History audit events will show purge records.
- Service wrappers:
  - `PreviewQuarantineCleanup`;
  - `PurgeExpiredQuarantine`.
- No Wails binding or Settings/History cleanup UI was added yet; normal plan
  execution still has no permanent-delete strategy.

### Verification

- Store tests: v5→v6 migration, default retention, invalid range rejection.
- Service tests: retention persistence and empty-expired cleanup behavior.
- Executor tests:
  - retention-0 preview is empty;
  - aged quarantine item appears in preview with a phrase;
  - wrong phrase leaves item intact;
  - correct phrase removes the quarantine file;
  - summary reports purged=1, applied=0, restorable=0;
  - Undo cannot restore a purged item;
  - post-purge preview is empty.
- Frontend typecheck passes; frontend tests remain 33 passing.
- Go tests pass.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Wire retention preview/purge to Wails/bridge and add a Settings cleanup dialog:
show expired items, require the exact phrase, and display purge results. Keep
permanent deletion of normal plan items disabled.

## 2026-12-19 — Round 15: quarantine cleanup UI

Priority selected: make the backend retention/purge path reachable through the
desktop Settings page.

### Implemented

- Wails methods:
  - `SetQuarantineRetentionDays`;
  - `PreviewQuarantineCleanup`;
  - `PurgeExpiredQuarantine`.
- Bridge methods and generated models for quarantine cleanup preview/result.
- Settings:
  - quarantine retention selector (forever/7/30/90/180/365 days);
  - preview button;
  - cleanup dialog with retention, cutoff, count and reported size;
  - per-item execution/candidate/source/applied/size table;
  - explicit irreversible-cleanup warning;
  - exact cleanup phrase display and input;
  - permanent-delete action disabled until the phrase matches;
  - cleanup error and result display;
  - Settings shows that Windows Recycle Bin items are never included.
- App handlers/states for preview, purge, close, retention changes and results.
- Next-milestone copy updated to package import, elevation and release packaging.
- No automatic cleanup; no permanent-delete strategy for normal plan items.

### Verification

- Frontend tests: 33 tests; Settings test covers:
  - retention selection calls the bridge;
  - preview calls the bridge and opens the dialog;
  - exact phrase enables permanent-delete action;
  - purge calls the bridge with the phrase;
  - success summary is shown.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Windows elevation helper and job-scoped privileged operation, followed by
community pack import/signing and release packaging. Permanent deletion of
normal plan items remains disabled.

## 2026-12-19 — Round 16: elevation detection and execution gating

Priority selected: add the safety prerequisite for a future elevation helper
before authorizing privileged jobs.

### Implemented

- Windows elevation detection:
  - `windows.IsElevated` uses the current process token;
  - non-Windows stub returns false.
- `Info` now exposes `elevated`.
- Executor:
  - rejects plans with `requiresRoot` when Kustos is not elevated;
  - returns `ErrElevationRequired`;
  - performs the check before token consumption, so a refused token remains
    valid.
- Review UI:
  - receives the elevated state from Info;
  - shows an `Elevation required` warning;
  - disables confirmation/execution for un-elevated required plans;
  - tells the user to explicitly restart Kustos elevated.
- Settings Application section shows current elevation state.
- No UAC helper process, `runas` launcher or job-scoped protocol was added;
  restarting Kustos elevated is the only currently supported route.

### Verification

- Executor test: elevated required plan returns `ErrElevationRequired` and the
  token remains consumable.
- Frontend tests: 34 tests, including Review disablement for elevation-required
  plans.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Implement the separate job-scoped elevation helper and explicit restart flow;
then community pack import/signing and release packaging.

## 2026-12-19 — Round 17: CLI plan execution

Priority selected: expose the existing plan/token/executor chain through the
headless CLI, using the same policies as the desktop.

### Implemented

- `dmctl plans list`:
  - lists valid plans for the current policy;
  - prints ID, risk, candidate count, creation time and hash.
- `dmctl execute <planId>`:
  - loads the local service and the selected plan;
  - refuses a `requiresRoot` plan when the CLI process is not elevated;
  - prints plan identity, risk, candidate count, elevation requirement and
    current execution strategy;
  - requests the existing challenge phrase;
  - requires the exact phrase on stdin;
  - confirms and executes through the existing token/executor path;
  - prints the execution summary and History hint.
- No `--yes` or phrase-argument bypass was added.
- No arbitrary path execution was added; only a valid immutable plan can run.
- Help text and README CLI examples updated.

### Verification

- CLI unit test covers the execution summary line.
- Go tests pass.
- End-to-end CLI test:
  - built a real plan through the desktop flow in an isolated data directory;
  - `dmctl plans list` showed it;
  - `dmctl execute <planId>` printed its challenge;
  - piping the exact phrase executed the plan;
  - the source file moved into Kustos quarantine;
  - the data directory contained the matching quarantine candidate.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Implement the separate job-scoped elevation helper and explicit elevated
restart/launch flow; then community pack import/signing and release packaging.

## 2026-12-19 — Round 18: job-scoped elevation helper and CLI launch

Priority selected: complete the job-scoped elevated execution path behind the
existing elevation detection and gating.

### Implemented

- Elevation job files:
  - stored under `elevation/jobs/<jobId>.json`;
  - bound to plan ID/hash, policy signature, strategy and a random job token;
  - created only after a valid plan token is consumed;
  - only for plans that require elevation.
- Job authorizer:
  - elevation executor consumes the job token rather than a main-process token;
  - job file is removed before the helper file action so a job cannot be
    replayed.
- Elevated helper mode:
  - `kustos.exe --elevated-job <jobId>` and `dmctl --elevated-job <jobId>`
    run the helper path instead of the UI/CLI command;
  - helper checks actual elevation before consuming the job;
  - refused elevation leaves the job file intact.
- Explicit UAC launch:
  - `LaunchSelfElevated` uses Windows `ShellExecute("runas")` with only the
    fixed marker and job ID;
  - launch failure removes the job file;
  - no arbitrary command/arguments are accepted.
- CLI:
  - `dmctl execute --elevate <planId>` performs the normal challenge/confirm,
    prepares a job, launches the helper via UAC and exits;
  - without `--elevate`, an elevation-required plan remains refused.
- Added store `Remove` helper and tests for job consumption/refusal.

### Verification

- Service tests:
  - prepared job contains plan identity, hash and token;
  - plan token is consumed by job preparation;
  - lower-elevation helper refuses and leaves the job;
  - simulated elevated helper executes the job and removes it;
  - consumed job cannot run twice;
  - non-elevated plans cannot create an elevation job.
- CLI tests and existing Go tests pass.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.
- The real UAC prompt and desktop launch UI were not automated; the launcher and
  helper modes are compiled and unit-tested at the job boundary.

### Next priority

Wire the desktop elevation launch flow and elevated-job UI, then community pack
import/signing and release packaging. The helper job boundary remains
plan-scoped and cannot execute arbitrary paths.

## 2026-12-19 — Round 19: desktop elevation launch flow

Priority selected: connect the existing job-scoped elevation helper to the
desktop Review flow.

### Implemented

- Wails methods:
  - `PrepareElevationJob(planID, token)`;
  - `LaunchElevationJob(jobID)`.
- Bridge methods and generated bindings.
- Review:
  - elevation-required plans are no longer blocked at confirmation;
  - the normal challenge/confirm flow runs first;
  - after token issue, footer shows `Run elevated`;
  - `Run elevated` prepares a job-scoped request, launches the UAC helper and
    clears the local token/challenge;
  - dialog shows the elevation-helper warning and blocks closing while the
    request is in flight;
  - cancellation/launch errors display explicitly and require a new
    confirmation;
  - success shows the job ID, explains that the helper runs separately and
    offers History navigation;
  - no silent elevation is performed.
- App passes elevated state and History navigation; Settings continues to report
  current elevation.
- No UAC prompt automation was added; the helper/job boundary is unit-tested.

### Verification

- Frontend tests: 34 tests, including:
  - elevation-required Review flow;
  - exact challenge confirmation;
  - `PrepareElevationJob(planID, token)`;
  - `LaunchElevationJob(jobID)`;
  - elevation-requested result and History action.
- Go tests continue to cover job preparation, elevation refusal, job consumption
  and non-elevated plan rejection.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Community rule-pack import/preview/signing, followed by release packaging. The
elevation helper is now reachable from both the desktop and CLI; the real UAC
prompt remains a manual verification step.

## 2026-12-19 — Round 20: user rule-pack import and startup loading

Priority selected: make a validated community-format pack importable through
the local CLI and loadable on the next service start, without network access or
automatic enabling.

### Implemented

- User pack storage:
  - validated packs stored under `packs/<presetId>.json`;
  - `LoadUserPacks` validates stored files and IDs;
  - `LoadWithUser` combines built-ins with local user packs and rejects duplicate
    IDs.
- Import:
  - `ImportUserPack` validates via the existing Regelwerk loader;
  - requires exactly one preset file;
  - requires a non-empty license;
  - rejects the reserved `builtin.*` namespace and duplicate IDs;
  - imported rules are forced to `enabledByDefault=false`;
  - writes a local copy without enabling or running anything.
- Service:
  - `NewWithStore` now loads built-ins plus local user packs;
  - user packs appear in `ListPresets` and in Regelwerk policy settings, with
    rules disabled until the user explicitly enables overrides.
- CLI:
  - `dmctl presets preview <file>`;
  - `dmctl presets import <file>`;
  - `dmctl presets list` uses the local store and shows imported packs;
  - `dmctl scan` loads local user packs and applies settings scan roots and
    protected extensions.
- Signing, UI import/preview, enable/pin/rollback and update/diff flows are not
  implemented yet.

### Verification

- Preset tests:
  - import disables every rule by default;
  - stored pack loads with built-ins;
  - duplicate import rejected;
  - reserved builtin ID rejected;
  - missing license rejected.
- CLI tests and Go tests pass.
- Frontend tests remain 34 passing.
- End-to-end CLI test:
  - previewed a community-format preset;
  - imported it into an isolated data directory;
  - stored rule had `enabledByDefault=false`;
  - `dmctl presets list` showed the new pack after import.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Community pack UI import/preview and signing/publication boundary, followed by
release packaging. Imported packs remain default-disabled and local-only.

## 2026-12-19 — Round 21: Community pack preview/import UI

Priority selected: expose the validated local user-pack flow in the Community
page, then reload the live policy after import.

### Implemented

- Wails methods:
  - `PreviewUserPreset(path)`;
  - `ImportUserPreset(path)`.
- Preview DTO:
  - id/name/version/license/description;
  - rule count and per-rule risk/scope/category/source/default state;
  - warnings, importability and explicit unsigned signature status.
- Service import:
  - validates and stores through the existing user-pack loader;
  - reloads built-in + user presets in the active service;
  - recomputes policy signature and scanner;
  - makes old plans stale and clears outstanding challenges/tokens;
  - keeps imported rules disabled by default.
- Community page:
  - local preset path input;
  - preview validation report with warnings and rules table;
  - `Ready to import` / `Blocked` state;
  - explicit `Import pack` action;
  - success/error alerts;
  - security boundary text updated to reflect local import;
  - no network access, no scripts, no automatic enabling.
- App refreshes Info, Presets and PolicySettings after import and clears the
  active stale plan.
- No signing, per-pack enable/pin/rollback or network update flow yet.

### Verification

- Preset tests import/disabling/duplicate/license coverage pass.
- Service test verifies imported packs appear in `ListPresets`, rules are
  disabled and old plans become stale.
- Frontend tests: 8 files, 35 tests, including Community preview/import.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Pack signing/verified-publisher boundary and per-pack enable/pin/rollback,
followed by release packaging. The Community page remains local-only.

## 2026-12-19 — Round 22: Ed25519 preset signatures and trusted publishers

Priority selected: add a local trust boundary for user packs without network
access or automatic key trust.

### Implemented

- Preset signature field:
  - optional `signature` with algorithm, key id and value;
  - canonical payload is the preset JSON with the signature field removed.
- Ed25519 signing/verification:
  - `SignPreset` / `VerifyPresetSignature`;
  - malformed or unsupported signatures block import;
  - unsigned packs remain importable with a clear warning.
- Local trusted key store:
  - `trusted-keys/<keyId>.json`;
  - publisher, public key and added time;
  - duplicate key IDs with different material rejected.
- Import preview:
  - reports signed/unsigned state and publisher;
  - unknown keys and invalid signatures block import;
  - Community UI displays signature status and publisher.
- CLI:
  - `dmctl presets trust-key <keyId> <publisher> <publicKeyFile>`;
  - `dmctl presets sign <file> <keyId> <privateKeyFile> <output>`;
  - `preview` uses the inspection path and reports signature/warnings.
- No trust-key management UI, key removal/rotation, or publisher update flow was
  added.

### Verification

- Signing tests:
  - trusted signed pack previews/imports;
  - tampering the signed rule blocks import;
  - unknown signing key blocks import;
  - unsigned pack is allowed with a warning.
- Service/import tests continue to pass.
- Frontend tests: 8 files, 35 tests; Community preview now reports signature
  status.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.
- CLI end-to-end test:
  - generated an Ed25519 key pair;
  - `dmctl presets sign` produced a signed pack;
  - `dmctl presets trust-key` stored the publisher key;
  - `dmctl presets preview` reported `Signature: verified by Example Publisher`;
  - `dmctl presets import` accepted the pack and listed it locally.

### Next priority

Per-pack enable/pin/rollback and trust-key management UI, followed by release
packaging. Unsigned packs remain explicit and never auto-enabled.

## 2026-12-19 — Round 23: portable release bundle and release gates

Priority selected: turn the existing Wails/CLI builds into a reproducible,
verifiable Windows release bundle without claiming an installer or signing
certificate that is not available.

### Implemented

- `scripts/release.ps1`:
  - runs `scripts/verify.ps1` unless `-SkipVerify`;
  - requests a license gate; public bundle requires `LICENSE`;
  - builds the Wails GUI and `dmctl.exe`;
  - injects version, commit and UTC build date into both binaries via Go
    linker flags;
  - regenerates the Windows syso before the release GUI build so the release
    binary keeps the Wails resources;
  - creates `dist/kustos-<version>-windows-amd64/` with:
    - `kustos.exe`
    - `dmctl.exe`
    - README, CHANGELOG, VERSION, docs, preset schema
    - `BUILDINFO.txt`
    - `SHA256SUMS.txt`
  - creates the portable zip and a separate `.zip.sha256`.
- Build metadata:
  - dirty worktree marker is recorded;
  - `dmctl version` shows injected version, commit and build date.
- `.gitignore` now ignores `dist/`.
- No MSIX/NSIS installer, code signing certificate, or signed public release
  was produced. The project has no `LICENSE` file yet, so the public gate is
  expected to fail until the user chooses a license.

### Verification

- `scripts/release.ps1 -SkipVerify -AllowUnlicensed` completed and produced a
  portable bundle.
- Bundle contents and internal SHA-256 manifest checked.
- Zip SHA-256 matched its `.zip.sha256` file.
- Release `dmctl.exe version` reported injected commit/date.
- Release `kustos.exe` started and stayed running in the smoke test.
- Public license gate was tested and refused a run without `LICENSE`.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.
- Frontend tests: 8 files, 35 tests.

### Next priority

Choose the project license, then ship a signed/public release and add
MSIX/NSIS installer work. The portable bundle remains the release artifact for
now. After the license decision, continue pack enable/pin/rollback and trust-key
UI.

## 2026-12-19 — Round 24: trusted publisher key management UI

Priority selected: make the signature trust boundary usable from the desktop
without the CLI, while keeping key trust local and explicit.

### Implemented

- Wails methods:
  - `ListTrustedKeys()`;
  - `TrustPresetKey(keyID, publisher, publicKeyPath)`.
- Service:
  - returns sorted key summaries with SHA-256 public-key fingerprints and
    added time;
  - reads only a small local regular file;
  - delegates key validation/storage to the existing trusted-key store;
  - no network discovery or automatic trust.
- Bridge and generated bindings.
- Community page:
  - trusted publishers table with key id, publisher, fingerprint and added
    time;
  - local key registration fields;
  - success/error feedback;
  - re-runs an existing preset preview after trust so signature status updates;
  - no key removal/rotation yet.
- Signature verification and import blocking now have both CLI and desktop
  trust entry points.

### Verification

- Service test covers key registration, fingerprint length, listing and invalid
  key id rejection.
- Frontend tests: 8 files, 36 tests, including trusted-key listing and
  registration.
- Typecheck passes.
- Existing signed/unsigned import tests still pass.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Project license and public/signed release decision (still a human decision),
MSIX/NSIS installer work, then pack enable/pin/rollback and key rotation.

## 2026-12-19 — Round 25: whole-pack rule enable/disable

Priority selected: make imported packs practical without enabling each rule one
at a time, while keeping every change explicit and local.

### Implemented

- Service `SetPackEnabled(presetID, enabled)`:
  - resolves every rule in the selected preset;
  - merges per-rule enable overrides while preserving existing risk overrides;
  - recomputes policy/signature and updates future scans;
  - rejects unknown preset IDs.
- Wails/bridge bindings and App handler.
- Regelwerk page:
  - pack cards distinguish `built-in` from `user pack`;
  - each policy group shows an `Enable all` / `Disable all` action;
  - action includes a warning title that elevated-risk rules still require plan
    confirmation;
  - imported rules remain disabled until this action or an individual rule
    override enables them.
- No pin, rollback, update diff or automatic pack update was added.
- No license decision or public release change was made.

### Verification

- Go test covers:
  - disabling all rules in `builtin.core`;
  - enabling all rules again;
  - preserving a raised risk override through the pack toggle.
- Frontend test covers the pack toggle callback and existing rule/reset flows.
- Frontend tests: 8 files, 36 tests.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Pack version pin/rollback and update diff, plus key removal/rotation. Public
release remains blocked on the project license choice.

## 2026-12-19 — Round 26: user-pack version history, pin and rollback

Priority selected: make imported user packs updateable without silently losing
the previous version, while keeping updates explicit and reversible.

### Implemented

- Version history:
  - importing a different version of an existing pack archives the current pack
    under `packs/history/<id>/<version>.json`;
  - rollback archives the current version before reactivating a retained one;
  - same-version re-import is still rejected.
- Pin state:
  - stored in `pack-pins.json` outside the current-pack directory;
  - a pinned pack cannot be updated or rolled back until explicitly unpinned;
  - pin state is reported in version listing.
- CLI:
  - `dmctl presets versions <presetId>`;
  - `dmctl presets rollback <presetId> <version>`;
  - `dmctl presets pin <presetId> on|off`;
  - import previews now show replacement/pin warnings.
- No pin/rollback UI, update diff view, or trust-key rotation was added.

### Verification

- Preset tests:
  - import v1 then v2 creates history;
  - pinned update is rejected;
  - unpinned update succeeds;
  - rollback restores v2 and keeps v3 in history.
- CLI end-to-end:
  - imported v1/v2;
  - listed versions;
  - pin blocked v3 import;
  - unpinning allowed v3 import;
  - rollback returned v2;
  - version list showed retained history.
- Go tests pass.
- Frontend tests unchanged at 8 files, 36 tests.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Pin/rollback and version-diff UI, then key removal/rotation. Public release
still requires a human license decision.

## 2026-12-19 — Round 27: user-pack version, pin and rollback UI

Priority selected: expose retained pack versions and pin/rollback controls in
Community without hiding the policy side effects.

### Implemented

- Wails/bridge methods:
  - `ListUserPackVersions(presetID)`;
  - `SetUserPackPinned(presetID, pinned)`;
  - `RollbackUserPack(presetID, version)`.
- Service rollback:
  - activates a retained version;
  - reloads built-ins plus user packs;
  - recomputes policy signature/scanner;
  - clears outstanding challenges/tokens;
  - makes existing plans stale.
- Community page:
  - lists imported user packs in a selector;
  - shows current version and retained history with rule counts;
  - pin/unpin control;
  - explicit rollback dialog with policy/plan warning;
  - rollback refreshes versions, user pack list and App policy/Info;
  - pinned packs disable rollback controls;
  - success/error feedback.
- No version diff/changelog comparison, key removal/rotation, or automatic pack
  updates was added.

### Verification

- Service test:
  - imports v1/v2;
  - lists current/history;
  - blocks rollback while pinned;
  - unpins and rolls back;
  - verifies version list, ListPresets and stale plans after rollback.
- Frontend tests: 8 files, 37 tests, including version list, explicit rollback
  and pin callback.
- Typecheck passes.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Rule-pack version diff/changelog view and key removal/rotation. Public release
remains blocked on the project license decision.

## 2026-12-19 — Round 28: trusted publisher key removal

Priority selected: make publisher rotation possible by explicitly removing an
old trusted key, without silently deleting or modifying installed packs.

### Implemented

- `presets.RemoveTrustedKey(keyID)`:
  - validates key ID and existence;
  - removes only `trusted-keys/<keyID>.json`.
- Service/Wails/bridge `RemoveTrustedKey`.
- Community table:
  - Action column with `Remove`;
  - confirmation dialog explaining signatures become unverifiable;
  - removal refreshes key list;
  - existing preset preview re-runs after removal so signature status updates.
- CLI:
  - `dmctl presets untrust-key <keyId>`.
- Rotation path is explicit: remove old key, then trust the new key file.
- No atomic same-ID replace flow and no version diff UI yet.

### Verification

- Service test covers listing, removal, empty list and unknown-key rejection.
- Frontend tests: 8 files, 38 tests, including removal confirmation and callback.
- Typecheck passes.
- Go tests pass.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Version diff/changelog view and atomic key replacement. Public release still
requires the project license decision.

## 2026-12-19 — Round 29: rule-pack version diff

Priority selected: show exact rule changes before a rollback, rather than only
version numbers.

### Implemented

- `presets.DiffUserPackVersions(st, id, fromVersion, toVersion)`:
  - resolves `current` or retained versions;
  - compares pack name/description/license;
  - reports added, removed and changed rules;
  - changed-rule detail includes revision, name, description, category, scope,
    risk, paths, exclusions, conditions, requirements, suggested action,
    default enablement and source.
- Wails/bridge `DiffUserPackVersions`.
- Community rollback dialog:
  - compares current version to the selected history version;
  - shows pack changes, added/removed rules and per-rule change details;
  - disables rollback while comparison is loading;
  - shows diff errors.
- CLI:
  - `dmctl presets diff <presetId> <fromVersion> <toVersion>`;
  - supports `current` as a version alias.
- No authored pack changelog and no atomic trusted-key replacement yet.

### Verification

- Preset test:
  - added/removed/changed rules;
  - risk and path changes present in the diff;
  - current/history resolution.
- Frontend test:
  - rollback dialog loads diff;
  - displays changed-rule detail;
  - calls rollback after reviewing diff.
- Frontend tests: 8 files, 38 tests.
- Go tests, typecheck, `scripts/verify.ps1`, Wails build and smoke test pass.

### Next priority

Atomic trusted-key replacement and public release preparation. The project
license decision still blocks a public bundle.

## 2026-12-19 — Round 30: atomic trusted publisher key replacement

Priority selected: complete the signing rotation path without requiring a
delete-then-add gap.

### Implemented

- `presets.ReplaceTrustedKey`:
  - validates key id, publisher, and 32-byte Ed25519 public key;
  - requires an existing key;
  - atomically overwrites the trusted key file with new material/publisher;
  - old signatures using that key id no longer verify.
- Service/Wails/bridge `ReplacePresetKey`.
- Community trusted-key table:
  - `Replace` action with publisher and new public-key file inputs;
  - confirmation text explains old signatures become unverifiable;
  - successful replacement refreshes the key list and existing preview.
- CLI:
  - `dmctl presets replace-key <keyId> <publisher> <publicKeyFile>`.
- No version diff or license decision changes in this round.

### Verification

- Crypto test:
  - old key verifies signed pack;
  - replacement with a new key invalidates the old signature;
  - newly signed pack verifies under the same key id with the new publisher.
- Frontend tests: 8 files, 39 tests, including Replace action, call arguments and
  success message.
- Go tests, typecheck, `scripts/verify.ps1`, Wails build and smoke test pass.

### Next priority

Public release preparation still requires the project license decision. After
that, regenerate the public bundle and continue MSIX/NSIS installer work.

## 2026-12-19 — Round 31: per-user install and uninstall scripts

Priority selected: provide a usable installation path inside the portable
bundle without claiming a signed MSIX/NSIS installer.

### Implemented

- `scripts/install.ps1`:
  - installs for the current user to `%LOCALAPPDATA%\Programs\Kustos`;
  - copies `kustos.exe`, `dmctl.exe`, and `uninstall.ps1`;
  - creates Start Menu and desktop shortcuts by default;
  - can skip Start Menu/desktop shortcuts;
  - refuses to install while `kustos` is running;
  - writes `.kustos-install` marker;
  - does not require administrator rights and does not modify user data.
- `scripts/uninstall.ps1`:
  - removes shortcuts and the install directory;
  - requires the marker file before recursive removal;
  - refuses drive-root/LocalAppData removal;
  - leaves `%LOCALAPPDATA%\Kustos` user data intact;
  - handles removal when the uninstaller itself is inside the install folder.
- Release bundle now includes both scripts.

### Verification

- Built the unlicensed internal release bundle with the new scripts.
- Ran `install.ps1 -NoStartMenu -NoDesktopShortcut` into a temporary install dir:
  - verified `kustos.exe`, `dmctl.exe`, `uninstall.ps1` and marker;
- Ran the installed uninstaller:
  - install directory removed successfully.
- Bundle script files present.
- Frontend tests unchanged at 8 files, 39 tests.
- Full `scripts/verify.ps1` passes.
- Wails build and smoke test pass.

### Next priority

Public release still requires the project license decision. Shortcut creation
was not automated-tested. MSIX/NSIS installer and signing remain pending.

## 2026-12-19 — Round 32: MIT license, public bundle and user handover

The user selected the MIT license. This unblocked the release gate without
changing the product behavior.

### Implemented

- Added `LICENSE` with the MIT License, Copyright 2026 Kustos.
- README now states the project is MIT-licensed and links `LICENSE`.
- Roadmap records the project license; community packs still need their own
  license.
- Versioning guide and preset README now reflect the MIT project license.
- Changelog records the license and public release handover.
- Release bundle includes `LICENSE`; the `-AllowUnlicensed` switch is no longer
  needed for the normal bundle.

### Verification

- `scripts/release.ps1` ran without `-AllowUnlicensed` and produced a bundle.
- The release script's verification, Wails build and checksum steps passed.
- The generated bundle contains `LICENSE`.
- The final delivery is being handed to the user for hands-on user testing;
  MSIX/NSIS installers and certificate signing remain pending.
