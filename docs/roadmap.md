# Kustos roadmap

Legend: `[x]` done, `[~]` in progress, `[ ]` pending. This file is the working
checklist for the project. Mark an item only when the relevant code, tests and
documentation are in place.

Safety gate: no UI or CLI path may perform a file action until the scan, plan,
authorization, journal and verification layers exist and are tested.

## 0. Foundation (0.1.0)

- [x] Go 1.27 + Wails v3.1.0 + React/TypeScript/Vite project created.
- [x] Wails CLI and WebView2 environment verified; desktop app builds and launches.
- [x] Layered structure: domain, app, engine contracts, platform placeholders,
      store placeholder, version metadata, CLI and UI.
- [x] Regelwerk loader and validator with schema checks and tests.
- [x] Built-in presets: `builtin.core`, `builtin.office`, `builtin.dev`
      (15 rules total).
- [x] `dmctl version`, `dmctl presets list` and `dmctl presets validate`.
- [x] Kustos UI shell with Overview, Scan, Review, History, Regelwerk and
      Settings pages; no permanent-delete controls.
- [x] Version metadata: `VERSION`, `internal/version`, version consistency test,
      `CHANGELOG.md`.
- [x] Local scripts for Wails PATH setup and full verification.
- [x] CI workflow (frontend build, Go vet/test, CLI validation) and tag-triggered
      release workflow.
- [x] Architecture, conventions, versioning and ADR documents.
- [x] Git repository initialised, identity configured, initial commit `9036601`
      created and tag `v0.1.0` placed.

## 1. Read-only scan engine (next, P0)

- [x] Define consumer-owned ports in `internal/engine`: file enumeration,
      volumes, process checks and clock; add fake implementations for tests.
- [x] Implement safe path resolution: `%VAR%` expansion, globs, duplicate
      target removal, parent-traversal rejection and protected-root policy.
- [x] Implement streaming file/tree traversal with cancellation, throttled
      progress events and per-path warnings.
- [x] Implement rule matching: scope, age/size/extension conditions, per-rule
      exclude patterns and effective risk across matched packs.
- [x] Give candidates stable IDs and record matched rule IDs and evidence.
- [x] Add a Policy resolver with cross-pack additive precedence, per-rule
      enable/disable overrides, risk-raise-only risk overrides, an immutable
      policy snapshot, and propagation of `requires` metadata onto candidates.
      The scanner now scans exactly the rules resolved by Policy.
- [x] Persist rule enable/disable overrides in local settings and expose rule
      policy editing/reset in Regelwerk; changes apply to future scans.
- [x] Expose risk-raise override editing in the local rule policy UI and persist
      it with the same versioned settings store.
- [ ] Freeze the complete effective rule/policy snapshot in plans (Stage B
      planning).
- [x] Add an in-memory ScanSession manager with stable scan IDs, paged reads,
      cancellation, status/error reporting and copy-safe page DTOs.
- [x] Persist terminal scan sessions with atomic JSON snapshots and restore
      them on startup; History lists persisted scans.
- [ ] Resume a scan interrupted by process exit; keep large result sets out of
      bindings and event payloads; stream instead of buffering and merging all
      candidates in the scanner.
- [x] Add `dmctl scan` (read-only) and a JSON output mode.
- [x] Add `dmctl plans list` and `dmctl execute <planId>` with the exact
      challenge phrase and the same plan/policy/token chain as the desktop.
- [x] Add tests and benchmark for traversal, conditions, protected paths,
      cancellation and scanner merging.
- [x] Wire the Scan page to the read-only engine through Wails bindings, with
      preset selection, polling/paging, cancellation, selection details and
      plan building.
- [x] Add a Review page showing frozen plan metadata, candidates,
      preconditions, warnings, the challenge/confirm flow and an explicit
      execution action (quarantine or Windows Recycle Bin).
- [x] Reserve a local-only Community window as a navigation entry with no
      network, import or download capability.
- [x] Replace the marketing-style Overview with a workspace/dashboard view:
      build summary, pipeline status and installed presets snapshot.
- [x] Compact the scan result table (fixed columns, no horizontal scroll on the
      target layout, 20 rows per page), add whole-scan candidate/risk summary
      and explicit `Page X of Y` pagination.
- [x] Replace the native chrome with a faded Kustos-owned frameless title bar:
      static brand, drag region, 42px height, position-independent Options and
      window controls. Page-level back navigation lives in the right-hand page
      topbar, not in the window chrome.
- [x] Flatten main page sections into open, type-led sections instead of
      repeating the same bordered card for every area.
- [x] Refine hierarchy against the "AI look": wider sidebar with larger nav
      targets, lower-contrast panel/table lines, restrained accent color, and
      borderless buttons instead of uniformly outlined controls.
- [x] Use bounded internal scroll boxes for plan/scan warnings, candidates and
      preconditions, with sticky table headers; retain the page scrollbar only
      when page content actually overflows.
- [x] Virtualize long warning lists with a fixed-row-height window while
      keeping native scrollbars; candidate tables remain paginated at 20/page.
- [x] Move Settings out of the sidebar into a topbar Options menu with Settings,
      Reload workspace data and About Kustos; Settings page has a back action.
- [x] Reduce the sidebar to workspace destinations; make Scan and Review task
      pages with a main-page back stack.
- [x] Put plan confirmation into a modal Dialog and add an app-level render
      error boundary.
- [x] Fix checkbox selection jumping the page by keeping the native checkbox
      input at the visual box instead of an off-flow 1x1 element.
- [x] Adopt a layered navigation scheme: logo + left-aligned sidebar
      destinations, task pages above them, modal confirmation above tasks, and
      Overview as a snapshot rather than a duplicate Regelwerk manager.
- [x] Replace Overview stat cards and status pills with an editorial metric
      band, open pipeline rows and plain status dots.
- [x] Reference Epic Launcher for flat surfaces, bold uppercase navigation,
      solid active states and lower-noise section typography.

UI currently functional: Overview, Scan, Review (including confirmed quarantine
execution), History (persisted scans, plans and executions with restore),
Regelwerk listing/rule policy, Community placeholder and Settings/Info. Other
trash strategies and advanced policy/profile settings remain incomplete.

Stage A (read-only input) is complete for this iteration: in-memory paged
ScanSession, Policy resolver/snapshot, cross-pack additive precedence,
enable/disable and risk-raise overrides, per-scan policy versions and
`requires` metadata on candidates. Rule enable/disable overrides now persist in
the local settings store and can be edited/reset in the Regelwerk task page;
session resume/streaming/events and full policy snapshot freezing in plans
remain deferred. Profiles and risk-raise editing are now exposed locally.

Current P0 scan limitations (recorded for the next iteration):

- Scanner candidates are merged and emitted after traversal; result paging and
  streaming to the host are still pending.
- Summary file/dir/byte counters are traversal counts and can double-count when
  two rules inspect the same tree.
- Tree rules with `exclude` patterns are skipped with a warning until the plan
  layer can guarantee excluded children are not removed.
- Rule enable/disable and risk-raise overrides persist locally; profiles now
  choose default scan packs. Scan roots, protection additions and full policy
  snapshot freezing remain pending.

## 1b. Frontend ownership foundation (F1, before feature UI)

- [x] Record the ownership rule in ADR 0002: every atomic operation and UI
      control is Kustos-owned; third-party libraries stay behind adapters.
- [x] Define initial design tokens (colour, typography, spacing, density, risk
      colours, motion and placeholder theme/wallpaper variables) in
      `frontend/src/styles/tokens.css`.
- [x] Implement the first owned primitives with state, keyboard and focus
      tests: Button, Checkbox, Dialog, Field/Input, Badge, Tooltip, Drawer,
      Progress, EmptyState, Alert, Kbd, PathDisplay.
- [x] Add Vitest + Testing Library + mock bridge; test focus, disabled, loading,
      error, selected and read-only states.
- [x] Establish and test the component import boundary: feature/app code cannot
      import Radix/TanStack/router/Wails runtime directly.
- [x] Add basic accessibility assertions (roles, labels, aria-invalid, error
      alerts, modal focus/Escape) for the first primitive set.
- [ ] Add visual review/Storybook-style capture for each primitive; keep the
      primitive API small and documented before feature use.
- [ ] Add providers (QueryClient, ErrorBoundary, theme), hash routing and a
      command registry with `Ctrl+K`.
- [ ] Replace the remaining raw shell navigation/test controls with owned
      patterns; currently the sidebar nav is app-level native markup.

## 2. Planning and approval (P0)

Minimal Stage B framework currently implemented: immutable in-memory plans,
canonical plan hashing, selection validation, protected-candidate rejection,
risk/root computation, policy-version freezing, challenge/confirm with
single-use expiring tokens bound to the plan hash. No executor or file action
is wired yet.

- [x] Minimal immutable plan builder: selection validation, deterministic
      candidate ordering, protected-candidate rejection, highest-risk/root
      computation and canonical plan hash.
- [x] Freeze scan ID, preset IDs and policy versions in the plan.
- [x] Reject parent/child selection overlap and duplicate hard-link file
      identities at plan time; warn about hard-linked files and unvalidated
      hard links inside tree candidates; re-check the hard protection policy.
- [x] Record preconditions in the plan: file ID, size, modification time, hard
      link count, elevation need, required/running apps and warnings.
- [x] Add plan hashing and an immutable in-memory PlanStore; a new selection
      creates a new plan.
- [x] Persist plans across process lifetime, verify their hashes on load and
      invalidate them through a policy signature when effective rules change.
- [ ] Add plan retention/cleanup policy and a stale-plan history view.
- [x] Add confirmation challenges and single-use, expiring tokens bound to the
      plan hash.
- [~] Reject unconfirmed plans at execution time: the executor consumes the
      single-use token and journal records execution; the broader authorization
      state machine and retry semantics remain incomplete. Changing execution
      strategy invalidates plans and clears tokens.
- [x] Add tests for tampered plans, protected targets, token reuse and token
      expiry.
- [x] Add stale-plan tests for size/time changes and missing files, plus
      overlap, hard-link, process-state and protected-path precondition tests.
      Process-state changes are recorded as running-app preconditions/warnings;
      execution-time revalidation is implemented by the quarantine executor.
- [x] Add a minimal plan-review UI: frozen risk/candidates/preconditions,
      warnings and explicit confirmation challenge.
- [ ] Expand plan review with full evidence, dry-run report and history links.

## 3. Execution, verification and recovery (P1, after the safety gate)

- [x] Implement the quarantine executor and journal-first rule: confirmed
      token, revalidation, intent journal, move verification and undo/restore
      exist as backend layers.
- [x] Persist execution summaries from journals (start/completion, candidate
      results, current quarantine/restore state); service execution/list/get/
      undo APIs exist.
- [x] Desktop History lists execution summaries, opens per-candidate details
      and restores quarantined items through the service.
- [x] Wire the confirmed Review plan to execution (quarantine / Windows Recycle
      Bin) with an explicit action, progress events and a result summary;
      permanent deletion remains gated on the final trash/confirmation policy
      surface.
- [x] Add Windows Recycle Bin as an explicit execution strategy, journaled
      separately and not restorable through Kustos.
- [ ] Add permanent-delete strategy; quarantine and Windows Recycle Bin are the
      current strategies. Choose strategy through user policy, never rule files.
- [x] Revalidate each item immediately before acting; skip locked/unavailable
      files with explicit results.
- [ ] Add cancellation, bounded concurrency and per-volume behaviour.
- [ ] Implement verification using actual volume free-space deltas and item
      results.
- [x] Implement undo/restore for quarantine and record irreversible actions
      clearly.
- [~] Add execution progress UI with batching, history and audit records:
      progress, history, detail, execution filters and append-only journal
      events exist; batching/audit export/retention remain.

## 4. Windows platform integration (P1)

- [ ] Implement native file enumeration, reparse-point/long-path handling and
      metadata collection; avoid WMI on hot paths.
- [ ] Add volume discovery and per-volume filesystem/permission capabilities.
- [ ] Add process/app detection for `requires.appClosed`.
- [x] Add the separate elevation helper with a minimal, job-scoped command
      surface and validation of plan hashes: elevation detection, job files,
      job authorizer, helper mode, UAC launch, CLI `--elevate` and the desktop
      launch flow are implemented. The UAC prompt itself is not automated-tested.
- [ ] Add platform adapter tests and Windows integration tests.
- [ ] Optional later: NTFS USN/MFT fast-path behind an engine port.

## 5. Policy, settings and audit (P1)

- [~] Define local data layout and atomic persistence under
      `%LOCALAPPDATA%\Kustos`: versioned `settings.json`, terminal scans, plans
      and append-only execution journals have storage support; audit UI and
      retention are still pending.
- [~] Settings/user policy: local rule enable/disable overrides, risk-raise
      editing, profile selection, scan-root allow-listing, protected extensions,
      confirmation levels, execution strategy, quarantine retention and reset
      UI are implemented; risk thresholds and permanent-delete policy remain.
- [x] Quarantine retention and explicit cleanup: retention days, expired-item
      preview, typed cleanup phrase, permanent-delete port, purge journal
      records, Wails/bridge methods and a Settings cleanup dialog are implemented.
      Cleanup is never automatic.
- [x] Add confirmation levels (risk-based standard / strict dangerous phrase)
      and clear outstanding challenges/tokens when the level changes.
- [x] Add execution strategy selection (Kustos quarantine / Windows Recycle
      Bin); strategy participates in the policy signature.
- [x] Restrict rules to configured scan roots without weakening protected-root
      checks; invalid roots reject the save/scan.
- [x] Add user-protected file extensions on top of the built-in hard protection
      policy; applied to scanning and plan precondition re-checks.
- [x] Settings page shows data folder, settings version, rule override count,
      and application build information.
- [x] History page lists persisted terminal scans and valid plans, with actions
      to reopen a scan or plan.
- [x] Add profile selection (Office / Developer / Both) and apply default
      preset selection to new scans.
- [~] Implement append-only audit records and execution journals: execution
      journals are visible in execution detail and history filters; audit export
      and retention remain.
- [ ] Add export/import for policy and audit data; no telemetry and no default
      network access.

## 6. Regelwerk community and pack management (P1)

- [~] Reserve a Community navigation window as a local-only placeholder; local
      pack import is available through the Community UI and
      `dmctl presets preview/import`, but no network capability exists.
- [~] Add import preview, validation report and explicit enable/pin/rollback:
      preview/validation, licensed-file import, default-disabled rules, startup
      loading, Community preview/import UI, whole-pack enable/disable, version
      history, pin/rollback and Community version UI are implemented; version
      diff/changelog views remain.
- [~] Enforce licence and source metadata for community packs: imported packs
      require a non-empty license and the builtin namespace is reserved; the
      project licence decision and deeper source metadata review remain.
- [~] Add signature/verified-publisher support: Ed25519 preset signatures,
      local trusted-key storage, CLI trust/untrust/sign commands, Community
      trusted-key management (including removal) and import blocking on
      unknown/invalid signatures exist. Rotation supports explicit removal or
      atomic same-ID replacement; unsigned packs stay allowed with a warning.
- [~] Add diff/changelog views so pack updates never silently change rule
      behaviour: current/history rule diffs (added, removed, changed fields) are
      shown in the rollback dialog and via `dmctl presets diff`; authored pack
      changelogs and non-rollback update previews remain.
- [ ] Add import adapters for declarative community formats where licensing
      permits, with unsupported actions rejected.
- [ ] Publish a public preset schema and contribution/testing guide.

## 7. Rule coverage (P1/P2)

- [ ] Validate `builtin.core`, `builtin.office` and `builtin.dev` against real
      application versions on clean Windows test machines.
- [ ] Add optional packs: `builtin.system`, `builtin.diagnostics`,
      `builtin.dev-stores`, `builtin.office-extra`.
- [ ] Add rule tests/fixtures and provenance for every built-in rule.
- [ ] Keep user overrides when built-in packs update.
- [ ] Add community coverage for Chinese office software and developer caches
      after path/version verification.

## 8. Quality, performance and release engineering (P1)

- [ ] Frontend component tests and end-to-end smoke coverage.
- [ ] Benchmarks for million-entry trees; memory and event-batching budgets.
- [ ] CI build of the Wails desktop app and platform integration tests.
- [~] Signing certificate setup, installer/MSIX build and signed release checks:
      portable release bundle, version-injected binaries, checksums, install /
      uninstall PowerShell scripts and a license gate exist; MSIX/NSIS installer
      and certificate signing remain.
- [ ] Auto-update and telemetry-free crash/diagnostic handling.
- [ ] Runbooks for rollback and rule-pack incidents.

## 9. Later product modules (P2)

- [ ] Large-file/space analysis.
- [ ] Downloads organisation as a user-defined workflow.
- [ ] Chat-file relocation as a generic directory-move workflow.
- [ ] Hardware monitoring (non-WMI polling; user-controlled).
- [ ] Scheduling/tray support only with explicit user-created policy.

## Progress update rule

When an item is completed, update this file to `[x]`, update `CHANGELOG.md` when
the change is user-visible, and run `scripts/verify.ps1` before committing.
