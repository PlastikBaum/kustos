# Changelog

All notable changes to Kustos are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Multilingual UI (5 Languages) & Custom Transparent Brand Icon (2026-12-21)

- Added a zero-dependency, strictly typed 5-language UI system (`frontend/src/lib/i18n/`) supporting **`en-GB`** (British English default), **`en-US`** (American English overrides), **`zh-CN`** (简体中文), **`de-DE`** (Deutsch), and **`ja-JP`** (日本語).
- Persisted `AppearanceSettings.Language` in `%LOCALAPPDATA%\Kustos\settings.json` (normalised and validated in `internal/store/settings.go` and `internal/app/appearance.go`) without altering `policySignature` or invalidating active plans.
- Added a **Language** selector in `Settings → Appearance` and a live `lang <en-gb|en-us|zh-cn|de-de|ja-jp>` (and shorthand `uk|us|zh|de|ja`) Command Console / Vim bar command, with Go and Vitest coverage.
- Replaced the app icon (`build/appicon.svg`, `build/appicon.png`, `build/windows/icon.ico`, `build/darwin/icons.icns`) and sidebar brand mark (`KustosBrandMark`) with a flat, transparent-background conceptual **`K`** letterform emblem.

### Atomic Operations Kernel & Windows Adapter Hardening (2026-12-21)

- Introduced domain-agnostic `internal/kernel` atomic core: typed OS error classification (`ErrFileInUse`, `ErrPermissionDenied`, `ErrPathTooLong`, `ErrReparsePoint`, `ErrCrossVolume`, `ErrBoundaryViolation`), unified `EventSink` telemetry bus, `CancelHub` cooperative cancellation manager, and pluggable `DiskWalker` port.
- Applied `internal/kernel` across `internal/app` and `app.go` so scan, disk analysis, and execution progress/cancellation all flow through one host-agnostic `EventSink` and `CancelHub`, and Disk Storage Analysis enumerates through the swappable `DiskWalker` port.
- Hardened `internal/platform/local` Windows adapters: made `fileIdentity` lazy in `Stat` (removing per-file `CreateFileW` handles from `Walk` for faster Windows scans), applied `\\?\` extended-length path wrapping consistently in `Move`, `PermanentDelete`, and `Stat`, and mapped raw OS errors to typed kernel sentinels.
- Extracted the standalone, zero-dependency **`Lichtjahr`** kernel (`github.com/PlastikBaum/lichtjahr`) at `D:\Projects\lichtjahr` and wired `Kustos` (`go.mod` + `internal/kernel/lichtjahr.go`) to consume it directly as its canonical atomic foundation.
- Added automated Go import-boundary tests (`internal/kernel/architecture_test.go`) enforcing strict inward-only dependencies across `kernel`, `domain`, `engine`, and `app`.

### Floating Disk Storage Analysis, Dry-Run Rule Tester, Quarantine Restore & Offline Profiles (2026-12-20)

- Upgraded Disk Storage Analysis to a parallel worker pool (`min(NumCPU, 8)` workers) with higher safety limits (`30 s / 1,000,000 files`, top `50` largest files), live Wails progress streaming (`kustos:disk-analysis-progress`), and cooperative `CancelDiskAnalysis`; Scan now also streams `kustos:scan-progress` events.
- Enhanced `Disk Storage Analysis → Largest Files` with filename/size filters plus per-file `Inspect` (inline properties), `Scan`, and `Rule` (pre-filling parent folder and extension in Regelwerk) actions, and removed the duplicate `Disk analysis` button from Overview's hero header.
- Extracted Disk Storage Analysis into a standalone floating window (`StorageAnalysisWindow`) with drive switcher pills, extensible tabs (`Categories & Folders`, `Largest Files`, `Relocation Advice`), a sticky 3-mode deterministic breakdown (`Type` · `Extension` · `Domain`, computed in one pass with `Partial scan` signalling), cached per-drive state, and direct `Scan` / `Create rule` handoffs into Scan and Regelwerk.
- Upgraded `Overview` with live clickable workspace health metrics (Storage free, Last scan matched, Held in quarantine, Active rules), compact drive bars with one-click `Analyse`, and a collapsible `'How Kustos works'` pipeline disclosure.
- Added strictly read-only **`Test rule (read-only)`** dry-run preview (`TestCustomRule`) inside the Regelwerk Custom Rule editor showing match count, total size, up to 15 sample paths, and warnings before saving.
- Added live **Quarantine storage summary** (`QuarantineSummary`, shown on Overview, Settings → Execution, and console `status`) and **single-file quarantine restore** (`UndoExecutionItem`) inside History Execution Detail.
- Added offline **Profile Export / Import** (`ExportProfileBundle` / `ImportProfileBundle` + native `PickSaveFile`) in Settings → Profile and console (`profile export`, `profile import`) to back up and transfer theme, scan scope, rule overrides, and custom rules without a server.

### Power-user keyboard controls & Command Console (2026-12-20)

- Added a slim Vim-style bottom command bar (`/` or `:` in Normal mode) with `Tab` autocomplete, `↑`/`↓` history, and single-line status/chord feedback that never obscures main content.
- Added a Chrome DevTools-style docked right-side Command Console (`Ctrl+K`, `Ctrl+Shift+P`, or topbar `Console` button) with a scrollable timestamped output log and a categorised clickable `Commands` tab.
- Added live UI-controlling console commands for navigation (`overview`, `scan`, `rules [builtin|custom|packs|new]`, `history`, `review`, `back`, `settings [appearance|scope|profile|execution|storage]`), scan & overview actions (`scan start`, `scan cancel`, `scan preview`, `row open|close|toggle|copy|reveal [row#]`, `page next|prev|<num>`, `filter <text>`, `filter risk <level>`, `filter rule <id|all>`, `filter size <0|1mb|10mb|100mb>`, `filter clear`, `sort <default|largest|smallest|path>`, `select safe`, `select none`, `plan build`, `analyse <drive>`, `relocations`), history execution filters (`history filter|status|strategy|clear`), named field jumping (`focus <scan-filter|history-search|scope-roots|scope-ext|rule-paths|rule-name>`), appearance (`theme light|blush|dark`, `font compact|default|large|xlarge`), and workspace utilities (`status`, `reload`, `data`, `shortcuts`, `clear`, `help`, `q`).
- Added visible page-local row numbers (`#`) and focused-row readout (`Row #N`) to the Scan results table, plus multi-pane & topmost-overlay Vim scroll routing (`Ctrl+W h/l/w`, `g w`, and click-to-focus between Main and Command Console).
- Added global Vim Normal-mode bindings (`g o/s/r/h/v/,/g`, `j`/`k`, `Ctrl+D`/`Ctrl+U`, `G`, `H`, `r`, `?` cheatsheet, `Ctrl+F` filter focus) and Scan candidate row cursor controls (`j`/`k`, `x`/`Space`, `Enter`/`o`, `y` yank path, `e` reveal in Explorer, `n`/`p` paging). Safety gates and typed confirmation remain mandatory.
- Fixed a DPI-triggered CSS breakpoint conflict (`max-width: 980px` vs `1080px`) that collapsed the sidebar into a topbar and destabilised console tabs on Windows scaled displays.

### System persistence v7, window geometry & scan retention (2026-12-20)

- Bumped `SettingsVersion` from `6` to `7` (`internal/store/settings.go`, backwards-compatible with v1–v6) to persist appearance preferences (`mode`, `fontSize`, `accent`, `wallpaperScrim`, `wallpaperBlur`, `wallpaperName`, `wallpaperFile`) and window geometry (`width`, `height`, `maximised`) in `%LOCALAPPDATA%\Kustos\settings.json`.
- Stored custom wallpaper images atomically as sibling files (`wallpaper.<ext>`) under `%LOCALAPPDATA%\Kustos` with automatic one-time migration from WebView2 `localStorage`; appearance and window changes never alter `policySignature` or invalidate plans.
- Restored saved window dimensions, maximised state, and theme-matched startup `BackgroundColour` / `Windows.Theme` in `main.go` to eliminate the dark startup flash.
- Added automatic 30-scan bounded retention under `%LOCALAPPDATA%\Kustos\scans` without touching execution journals, quarantine items, or user rule packs.

### Custom Regelwerk rules & Rule Generator Helper (2026-12-20)

- Added a visual Custom Rules editor inside Regelwerk for creating, editing, enabling, and deleting user-authored rules without hand-writing JSON.
- Added a deterministic backend Rule Generator Helper (`GenerateCustomRuleDraft`) that infers rule metadata from entered paths and records persisted `source.autoTags` so power users can distinguish auto-generated fields from manual edits.

### Built-in pack expansion, disk analysis & execution polish (2026-12-19)

- Expanded built-in Regelwerk packs from 15 to 25 rules (22 enabled by default) covering Windows, developer caches, and multi-drive scenarios.
- Added per-drive Disk Storage Analysis (`AnalyseVolume`) on Overview with ranked category bars, interactive folder drill-down, largest-files tracer, and Drive C cache relocation advice (`RelocationSuggestions`).
- Added per-volume quarantine handling, native Windows file/folder pickers (`PickFile`, `PickDirectory`), execution cancellation (`CancelExecution`), and post-execution volume free-space delta verification.
- Added an offline-first `OnlineProvider` interface (`internal/app/online.go`, `docs/online-interface.md`) with `OfflineProvider` as the active default.

### Native desktop UI overhaul & Settings redesign (2026-12-19)

- Replaced the dark card-heavy theme with flat Light (default), Blush, and Dark themes, scalable `rem` font-size presets, custom accent colours, and local wallpaper support with adaptive frosted scrims.
- Simplified the sidebar to `Overview`, `History`, and `Regelwerk` (merging Community into Regelwerk), added a compact Settings (`⚙`) button at the bottom of the sidebar (`Ctrl+,`), and moved Settings into a standalone tabbed dialogue.
- Added whole-scan filtering, sorting, composition breakdown, smart Risk × Rule filter conflict resolution, and a collapsible `'Preview included rules'` section on Scan.

### Documentation (2026-12-20)

- Added continuously maintained issues & pitfalls log at `docs/issues-log.md`.

### MIT license and public release

- Added the MIT `LICENSE` (Copyright 2026 Kustos).
- README, roadmap, versioning and preset documentation now identify the project
  as MIT-licensed; community packs still declare their own licenses.
- Public release bundles can now pass the release license gate without
  `-AllowUnlicensed`.
- MSIX/NSIS installers and certificate signing remain pending.

### Added

- Engine ports for filesystem, clock, volume and process checks, plus fake
  implementations used by tests.
- Safe path module: `%VAR%` expansion (literal `$` preserved), glob expansion,
  duplicate target removal and parent-traversal rejection.
- Hard protection policy for volume roots, system directories, protected file
  names and protected path segments.
- Rule condition matching for age, size, extensions and per-rule excludes.
- Portable read-only local filesystem adapter which skips Windows reparse
  points.
- Read-only scanner with scope handling, tree-size aggregation, cancellation,
  throttled progress, warnings and stable candidate IDs/evidence.
- `dmctl scan` with human-readable and JSON output and an optional candidate
  limit.
- Engine tests for path handling, protection, rule conditions, scanning,
  merging, protection, cancellation and a scan benchmark.

### Testing

- Added unit tests for domain helpers, application info, preset loading and
  validation branches, scanner edge cases, local filesystem statistics and
  cancellation, version metadata and CLI flag parsing.
- Documented the proposed frontend architecture and test stack in
  `docs/frontend-plan.md`.
- Documented the page-level user flow, navigation map, control rules and
  confirmation matrix in `docs/ux-plan.md`.
- Added the visual direction, dashboard/chart rules, local wallpaper support
  constraints and focus-versus-selection interaction model to the UX plan.

### Frontend foundation (F1)

- Added design tokens for colour, typography, spacing, density, motion, risk
  semantics and theme/wallpaper-ready variables.
- Added owned UI primitives: Button, Badge, Checkbox, Field, Input, Progress,
  EmptyState, Alert, Kbd, PathDisplay, Tooltip, Dialog and Drawer.
- Added Vitest + Testing Library + user-event + jsdom, a mock bridge and tests
  for keyboard, focus, disabled, loading, error, selected, invalid/read-only
  states and ARIA semantics.
- Added an import-boundary test so feature/app code cannot import Radix,
  TanStack, router internals or Wails runtime directly.
- Migrated the Scan placeholder to owned components; CI and local verification
  now run frontend tests.

### Documentation

- Added ADR 0002 making Kustos-owned atomic operations and UI primitives a hard
  architectural requirement.
- Updated the frontend plan and roadmap with the ownership rule, primitive
  contract/test requirements and F1 checklist.

### Scan session

- Added an in-memory ScanSession manager with asynchronous start, paged reads,
  cancellation, status/error reporting and copy-safe scan page DTOs.
- Added Wails service methods and bridge wrappers for `StartScan`,
  `GetScanPage` and `CancelScan`.
- Scan sessions are read-only; no execution or deletion capability was added.

### Policy layer

- Added a Policy resolver with rule enable/disable overrides, risk-raise-only
  overrides, an immutable effective-rule snapshot and cross-pack additive
  precedence.
- Propagated `requires` (elevation and app-closed metadata) to candidates and
  merged requirements across overlapping rules.
- Scanner enablement now comes exclusively from Policy; the scanner scans the
  resolved rule set it is given.
- Scan page DTOs record the policy preset versions used for each session.

### Rule-pack version diff

- Rollback dialogs now show added/removed/changed rules and exact changed
  fields; `dmctl presets diff` exposes the same comparison.
- Authored pack changelogs and atomic key replacement remain pending.

### Atomic trusted key replacement

- Community and `dmctl presets replace-key` can atomically replace a trusted
  publisher key under the same key ID; old signatures become unverifiable.
- Public release still awaits the project license decision.

### Trusted publisher removal

- Community can remove a trusted publisher key after confirmation; existing
  signatures using it become unverifiable until re-trusted.
- Added `dmctl presets untrust-key`; atomic key replacement and version-diff UI
  remain pending.

### User-pack version UI

- Community lists imported pack versions, supports pin/unpin and an explicit
  rollback confirmation; rollback reloads policy and makes old plans stale.
- Version diff and key rotation remain pending.

### User-pack version history

- Updating an imported pack archives the prior version; rollback reactivates a
  retained version.
- Packs can be pinned against updates/rollback via `dmctl presets pin`.
- Pin/rollback UI and version-diff views remain pending.

### Whole-pack rule toggles

- Regelwerk can enable/disable every rule in one pack while preserving existing
  risk overrides and keeping imported rules disabled by default until explicit
  action.
- Pack pin/rollback and update diffs remain pending.

### Trusted publisher key UI

- Community now lists locally trusted Ed25519 publisher keys with SHA-256
  fingerprints and registers keys from local files.
- No network key discovery; key removal/rotation remains pending.

### Per-user install and uninstall scripts

- Release bundles include `install.ps1`/`uninstall.ps1` for per-user installs with
  shortcuts; uninstall preserves user data and requires an install marker.
- Shortcut creation is not automated-tested; no MSIX/NSIS or signed installer.

### Portable release bundle

- Added `scripts/release.ps1` with verification, license gate, version-injected
  binaries, portable bundle assembly and SHA-256 checksums.
- Added `dist/` to `.gitignore`; public bundles require a `LICENSE` file.
- MSIX/NSIS installer and certificate signing remain pending.

### Preset signatures and trusted publishers

- Added optional Ed25519 preset signatures over canonical preset content.
- Added local trusted-key storage plus `dmctl presets trust-key/sign`.
- Unknown or invalid signatures block import; unsigned packs remain importable
  with warnings. Community preview displays signature/publisher state.

### Community pack preview/import UI

- Community page now previews a local preset JSON, shows validation warnings
  and per-rule details, and imports it explicitly.
- Import reloads the live policy and invalidates old plans; rules stay disabled
  by default and no network/signature flow exists.

### User rule-pack import

- Added user pack storage under `packs/`, validated loading, and `dmctl presets
  preview/import`.
- Imported packs require a license, reserve the builtin namespace and keep all
  rules disabled by default until local overrides enable them.
- Signing and UI import remain pending.

### Desktop elevation launch flow

- Added Wails/bridge methods to prepare and launch job-scoped elevation requests.
- Review now allows confirmation for elevation-required plans and exposes an
  explicit `Run elevated` action through UAC, with job ID and error feedback.
- No silent elevation; real UAC prompt remains a manual verification step.

### Job-scoped elevation helper

- Added elevation job files bound to plan hash/policy signature, a job
  authorizer, helper modes for `kustos.exe` and `dmctl`, and explicit UAC
  `runas` launch.
- Added `dmctl execute --elevate <planId>`; the helper consumes a one-shot job
  file and cannot execute arbitrary paths.
- Desktop elevation launch UI remains pending.

### CLI plan execution

- Added `dmctl plans list` and `dmctl execute <planId>`.
- CLI execution uses the existing challenge phrase, single-use token, policy
  signature, precondition revalidation and journal; no arbitrary-path or
  `--yes` bypass exists.
- Elevation-required plans are refused unless the CLI process is elevated.

### Elevation detection and gating

- Added Windows current-process elevation detection and Info reporting.
- Plans requiring elevation are refused before token consumption unless Kustos
  was explicitly started elevated; Review disables confirmation in that case.
- The separate UAC helper/job protocol is still pending.

### Quarantine cleanup UI

- Added Wails/bridge retention, preview and purge methods.
- Settings exposes retention, an expired-item preview and an exact-phrase
  permanent cleanup dialog.
- Recycle Bin items are never part of cleanup; no auto-cleanup exists.

### Quarantine retention and cleanup backend

- Settings schema v6 adds a quarantine retention window (0–365 days).
- Added backend preview/purge of expired Kustos quarantine items with a phrase
  bound to the exact item set, journal records and permanent-delete port.
- Recycle Bin items and normal plan execution remain unaffected.
- UI/Wails bindings for cleanup are not wired yet.

### Execution audit and history filters

- Execution detail now returns append-only journal events for audit display.
- History supports status, strategy and execution/plan ID filters and shows an
  audit event table in execution detail.

### Windows Recycle Bin strategy

- Settings schema v5 adds `quarantine` and `recycle-bin` execution strategies.
- Added Windows Shell `SHFileOperationW` recycle adapter and journal strategy
  records.
- Review and History distinguish Kustos quarantine from the Windows Recycle
  Bin; recycle-bin executions have no Kustos Restore action.
- Changing strategy invalidates plans and clears outstanding tokens.

### Confirmation levels

- Settings schema v4 adds risk-based (`standard`) and strict confirmation levels.
- Strict always requires the dangerous phrase; changing the level clears
  outstanding challenges and tokens without invalidating plans.
- Settings exposes the level and the current quarantine-only strategy.

### Confirmed Review execution

- Added `ExecutePlan` through Wails and the bridge, including
  `kustos:execution-progress` events.
- Review now supports confirm → explicit quarantine execution with a progress
  bar, error handling and an execution result summary.
- Quarantine-only wording is explicit; permanent deletion remains unavailable.

### Execution history UI

- Added Wails/bridge APIs for listing executions, reading execution detail and
  restoring quarantined items.
- History now shows execution summaries, a per-candidate detail dialog and a
  restore action for quarantined items.
- No execution trigger was added to Review or the CLI.

### Execution history and service APIs

- Added execution start/completion/failure journal records with plan risk and
  root requirement.
- Added service-level execute/list/detail/undo APIs backed by the journal.
- Added execution summary and per-candidate detail DTOs, including restore and
  rollback-failure counts.
- Execution remains unavailable in the desktop UI and CLI.

### Quarantine undo

- Added backend undo/restore from execution journals with rollback-intent,
  source-collision refusal, verification and idempotent reruns.
- Undo remains unreachable from Wails, UI and CLI.

### Quarantine executor

- Added a quarantine executor that verifies the plan, policy signature and
  single-use token, revalidates each candidate, journals intent before moving,
  and verifies the source/destination after the move.
- Item-level precondition changes are journaled and skipped; invalid tokens and
  plan/journal integrity failures stop execution.
- The executor is not exposed through Wails, UI or CLI yet.

### Execution journal foundation

- Added append-only JSONL execution journals under `executions/` with
  intent/applied/failed/rollback records.
- Added the narrow `FileActions` move port and a quarantine-style local move
  adapter that rejects unsafe destinations and cross-volume moves.
- No executor or destructive UI is enabled yet.

### Scan roots and protected extensions

- Settings schema v3 adds a scan-root allow-list and user-protected file
  extensions; older settings migrate automatically.
- Added scan-root filtering to the scanner and extension protection to the
  shared hard-protection policy.
- Scan roots and protected extensions participate in the plan policy signature;
  changing them marks old plans stale.
- Settings now exposes owned Textarea controls for both values.

### Profiles and risk-raise editing

- Settings schema v2 adds Office / Developer / Both profiles that select default
  scan packs; existing v1 settings migrate to Both.
- Added risk-raise editing in Regelwerk with ownership-safe Select control;
  lower-than-default risk is rejected and default risk removes the override.
- Settings now exposes profile selection; Wails methods and tests added.

### Durable scans, plans and history

- Added atomic local persistence for terminal scan sessions and plans under
  `%LOCALAPPDATA%\Kustos\scans` and `plans`.
- Plans now carry a policy signature, are hash-verified on load, and are
  rejected or hidden when the effective policy changes.
- Restored scans remain pageable; restored plans remain confirmable while their
  policy signature is current.
- History is now a real page with persisted scans and valid plans, including
  reopen actions. Running scans are not resumed after process exit.
- Added shared atomic JSON helpers with traversal protection and tests.

### Local settings persistence and rule overrides

- Added a versioned, atomically written local `settings.json` under
  `%LOCALAPPDATA%\Kustos`; `KUSTOS_DATA_DIR` can override the directory.
- Persisted rule enable/disable overrides and exposed them in Regelwerk with a
  reset action; Settings now shows the data folder, settings version and
  override count.
- Added a policy effective-rule view, app settings constructors, Wails/bridge
  methods and tests for reloading persisted overrides.
- `dmctl scan` now uses the same persisted rule overrides.

### Epic-inspired flat navigation and typography

- Flattened the sidebar surface and active navigation state; nav labels now use
  bold uppercase type and remaining panels lose their gradient/shadow treatment.
- Section titles use uppercase display rhythm while keeping Kustos gold/serif
  branding.
- Documented Epic Launcher's role as a surface/typography reference.

### Left-aligned navigation and editorial Overview

- Left-aligned sidebar labels and the logo block for the English interface;
  removed numeric indices while keeping larger labels and linear icons.
- Replaced Overview stat cards with an open metric band, and replaced pipeline
  status pills with plain semantic status dots; removed duplicate Local only
  pipeline badge.
- Documented the Kugou-inspired hierarchy mapping.

### Sidebar identity and clearer hierarchy

- Moved the Kustos logo into the sidebar, enlarged and centered navigation labels,
  added linear icons, and removed duplicate branding from the window title bar.
- Replaced the Overview management table with a compact preset snapshot and a
  single `Manage Regelwerk` link; removed the duplicate hero entry.
- Moved confirmation modal actions into a conventional footer with consistent
  Close / secondary / primary ordering.

### Checkbox focus-scroll fix

- Fixed candidate checkbox clicks jumping the page: the hidden native input was
  moved onto the visible checkbox box so Chromium focus scrolling no longer
  scrolls the document; document-level scrolling is also locked while `.main`
  owns scroll.

### Task pages and higher-level confirmation

- Removed Scan and Review from the sidebar; they are now task pages opened from
  Overview and navigated through the main-page Back stack.
- Added a pending-plan callout on Overview.
- Moved plan confirmation into a modal Dialog and added an app-level render error
  boundary with a Reload action.
- In-page transitions now push history, so Back works after Overview CTAs and
  task transitions; sidebar top-level navigation resets the stack.

### Page-level hierarchy

- Moved page Back navigation from the window title bar into the right-hand page
  topbar, next to the sidebar.
- Flattened Overview, Scan and Review into open sections; cards remain only for
  actual bounded objects such as tables and the confirmation box.
- Kept the sidebar as the workspace-navigation system and the title bar as
  global window chrome.

### Visual hierarchy refinement

- Raised the frameless title bar to 42px and removed button borders in favor of
  fill, hover and focus hierarchy.
- Widened the sidebar and increased navigation row size and spacing.
- Reduced panel/table line contrast and shadows, added restrained warm and
  semantic color accents, and increased main content spacing.
- Documented the Options-versus-direct-Settings decision in the UX plan.

### Faded title bar, back stack and persistent Options

- Moved the three-dot Options menu into the window title bar so it is available
  on every page; removed the duplicate topbar entry.
- Made the logo static; added a titlebar Back button driven by a small section
  history stack for nested pages.
- Faded the title bar visually and removed the duplicated Local-only status;
  the sidebar footer remains the single Local-only indicator.

### Owned frameless window title bar

- Replaced the native Windows title bar with a Kustos-owned frameless title bar,
  including brand/home, local status, drag region and minimize/maximize/close
  controls.
- Converted the topbar Options trigger to a visible three-dot icon button with
  an accessible label; the logo now returns to Overview instead of hiding a
  menu.

### Virtualized warnings and topbar Options menu

- Added an owned fixed-row-height VirtualList and applied it to plan/scan warning
  lists; candidate tables remain bounded and paginated.
- Added an owned Menu primitive and a topbar Options menu (Settings, Reload
  workspace data, About Kustos).
- Removed Settings from the sidebar; Settings now opens from Options and has a
  back-to-overview action.

### Scrollable result and warning lists

- Added the owned `ScrollBox` primitive with fixed-height scrolling, keyboard
  focus and styled thin scrollbars.
- Plan/scan warnings, scan candidates, plan candidates and preconditions now
  scroll inside bounded boxes with sticky table headers.
- Retained the page scrollbar as an overflow fallback rather than hiding it.

### UI density and overview pass

- Replaced the promotional Overview with a workspace dashboard (summary,
  pipeline status and installed presets table).
- Reduced scan table row density and page size to 20; added fixed column widths,
  rule summaries and explicit `Page X of Y`.
- Added whole-scan candidate/risk summary aggregated by the session.
- Themed the native Windows title bar dark with matching text/border colors.

### First runnable UI pages

- Wired Scan page to StartScan/GetScanPage/CancelScan/BuildPlan with preset
  selection, paging, polling, warnings, progress, row details and separate
  checkbox selection.
- Added a functional minimal Review page for plan metadata, candidates,
  preconditions, warnings and challenge/confirm.
- Added a reserved local-only Community window with no network or import
  capability.
- Added Overview navigation actions and page-level frontend tests.

### Plan preconditions and overlap checks

- Added file identity, hard-link counts and required/running application
  preconditions to plans.
- Plan building now rejects parent/child selection overlap, duplicate file
  identities, changed files, missing files, type changes, reparse points and
  hard-protected paths.
- Added warnings for hard-linked files and tree candidates whose inner hard
  links are not fully validated.
- Included preconditions and warnings in the canonical plan hash.

### Plan and authorization framework (minimal Stage B)

- Added immutable plan building from completed scan selections with canonical
  plan hashing, deterministic candidate ordering, protected-candidate rejection,
  risk/elevation computation and frozen scan/policy version metadata.
- Added an in-memory, hash-verifying PlanStore; duplicate IDs and tampered plans
  are rejected.
- Added confirmation challenges and single-use, expiring tokens bound to plan ID
  and plan hash, with atomic token consumption.
- Added Wails service and bridge methods for BuildPlan, GetPlan, PlanChallenge
  and ConfirmPlan. No executor or file-mutating method exists.

### Known limitations

- Scanner output is buffered/merged before emission; paging and streaming to the
  host are not implemented.
- Summary counters are traversal counts and may double-count across rules.
- Tree rules with `exclude` patterns are skipped with a warning until the plan
  layer can enforce excludes.
- Cross-pack/user override precedence and `requires` metadata surfaced to plans
  are still pending.

## [0.1.0] - 2026-12-19

### Added

- Wails v3 + React + TypeScript foundation for the Kustos desktop application.
- `Regelwerk` preset loader and validator with human-readable English rule files.
- Built-in `builtin.core`, `builtin.office` and `builtin.dev` presets.
- Headless `dmctl` entry point with `version`, `presets list` and
  `presets validate`.
- Foundation tests for preset loading, duration parsing, unsafe paths and
  duplicate rule/preset identifiers.
- Architecture, naming, versioning and ADR documentation.

### Not yet implemented

- Directory scanning candidates and progress events.
- Immutable plans, user confirmation challenges and authorization tokens.
- Quarantine/recycle-bin execution, journals, verification and undo.
- Windows platform adapters for volume discovery, file enumeration and elevation.

No destructive operation is exposed in this release.
