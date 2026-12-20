# Kustos Issues & Pitfalls Log

Continuously maintained record of bugs, UX issues, technical pitfalls, root causes, and fixes encountered during Kustos development. New issues are prepended or appended with an incremental ID so recurring patterns are caught early.

## Entry template

```markdown
### ISS-XXX — Short title
- **Date:** YYYY-MM-DD
- **Area:** Frontend / Backend / Build / UX
- **Status:** Resolved / Open / Monitoring
- **Symptom:** What went wrong from the user's or test's perspective.
- **Root cause:** Why it happened in code or design.
- **Fix:** What was changed to resolve it.
- **Prevention:** Guardrail or test added to stop it recurring.
```

---

## Logged issues

### ISS-015 — Nested `Windows` platform asset folder inside Unity games misclassified as `System & Windows`
- **Date:** 2026-12-20
- **Area:** Backend / Disk Storage Analysis
- **Status:** Resolved
- **Symptom:** Drilling into `E:\Games\Star Rail Game` classified 98.6% (95.7 GB) of `StarRail_Data` as `System & Windows` instead of `Games`.
- **Root cause:** Unity/HoYoverse games store platform assets under nested `Windows` directories (e.g. `StarRail_Data\StreamingAssets\Asb\Windows`), and `refineDirHint` unconditionally switched `currentHint` from `games` to `system` on any nested folder named `windows`.
- **Fix:** Kept `windows` / `programdata` / `recovery` / `perflogs` as top-level (`topDirHint`) system directories only, and made `refineDirHint` preserve `games` and `system` hints rather than letting nested platform subfolders override them (`internal/app/disk_analysis.go`).
- **Prevention:** Added regression case `Star Rail Game/StarRail_Data/StreamingAssets/Asb/Windows/chunk.blk` in `TestAnalyseVolumePathInheritsGamesRootHint`.

### ISS-014 — Drilling into a Games folder reclassified game assets as 'Other files' and bar fills ignored category colours
- **Date:** 2026-12-20
- **Area:** Backend & Frontend / Disk Storage Analysis
- **Status:** Resolved
- **Symptom:** Drilling into `E:\Games` (containing `Star Rail Game`, `GF2Exilium`, `Gal Games`, `ryujinx`, `NIKKE`, `HikariFieldGames`) classified 79.4% of files as `Other files` instead of `Games`, and all category bars rendered in the accent blue colour instead of matching their category dot.
- **Root cause:** `analyseVolumePath` only checked directory hints on children inside `root`, discarding the category hint of `root` itself (`E:\Games`), and `refineDirHint` only did exact name matches. In CSS, `.cat-bar-row__fill { background: var(--accent); }` appeared after `.disk-cat-seg--*` and overrode every category bar colour.
- **Fix:** Added `rootPathHint(root)` in `internal/app/disk_analysis.go` to inherit category context when drilling into subfolders (while skipping OS `temp`/`tmp` parent segments), added keyword/substring matching for game/emulator folders plus Unity/HoYo/VN asset extensions (`.blk`, `.asb`, `.bundle`, `.unity3d`, `.assets`, `.xp3`, `.cpk`, `.usm`, `.awb`, `.acb`, `.bnk`, `.nsz`, `.nca`), and removed the overriding `background: var(--accent)` from `.cat-bar-row__fill` in `frontend/src/styles.css`.
- **Prevention:** Verified with `go test ./internal/app/...` including subfolder drill-down classification.

### ISS-013 — Disk Storage Analysis left category list clipped, unanalysed tab switch, and missing Games category
- **Date:** 2026-12-20
- **Area:** Frontend & Backend / Disk Storage Analysis
- **Status:** Resolved
- **Symptom:** In the floating Disk Storage Analysis window, the left `File categories` list did not display cleanly (bars/labels clipped), switching to `Largest Files` or another drive before analysis ran left an empty view, and games/VM images/AI models fell into `Other files`.
- **Root cause:** `.cat-bar-row` had an outdated 5-column grid template (`minmax(170px, 1.3fr) ...`) that placed the tiny colour dot into the 170 px label column; `setActiveTab` did not check whether the selected drive had been analysed yet; `disk_analysis.go` lacked a `games` category and broader extension/folder hints.
- **Fix:** Nested the colour dot inside `.cat-bar-row__label` with a clean 4-column grid (`styles.css`, `StorageAnalysisWindow.tsx`); updated tab/drive selection to switch to `Categories & Folders` and start analysis whenever the drive is unanalysed; added a dedicated `Games` category (Steam, Epic, XboxGames, Riot, GOG, Ubisoft, EA, Battle.net, HoYoverse/miHoYo, WeGame, Unreal/Unity archives) and expanded Media/Docs/Archives/Dev/Apps extensions in `internal/app/disk_analysis.go`.
- **Prevention:** Keep grid column counts aligned with child elements and verify category coverage against common Windows/gaming/developer file types.

### ISS-012 — Candidate details drawer fields (such as Path) were not keyboard-focusable
- **Date:** 2026-12-20
- **Area:** Frontend / Scan Details Drawer
- **Status:** Resolved
- **Symptom:** Opening the Scan candidate details drawer via `Enter` did not allow focusing individual fields such as `Path`, `Rules`, or `Evidence`, and drawer scrolling targeted a non-scrolling body.
- **Root cause:** `.detail-list > div` rows lacked `tabIndex={0}` and keyboard navigation, and `.k-drawer` owned `overflow: auto` instead of `.k-drawer__body`.
- **Fix:** Made `.k-drawer__body` the flex scroll container (`ui.css`), added `tabIndex={0}` + focus styling to every field in `.detail-list`, set `initialFocusRef` to the `Path` row on drawer open, and added `j`/`k`/`ArrowDown`/`ArrowUp` field navigation plus `y`/`Enter` copy on the focused field (`ScanPage.tsx`).
- **Prevention:** Ensure every read-only detail drawer exposes focusable, copyable fields for keyboard users.

### ISS-011 — Scan warnings box scrollbar was nearly invisible and could not scroll with `j`/`k`
- **Date:** 2026-12-20
- **Area:** Frontend / Scan Warnings / ScrollBox
- **Status:** Resolved
- **Symptom:** The Scan warnings `VirtualList` appeared unscrollable on Light/Blush themes and ignored `j`/`k` when focused.
- **Root cause:** `.scroll-box` hardcoded a dark-mode-only scrollbar thumb (`rgba(232, 238, 245, 0.18)`), which is nearly invisible on light backgrounds, and `ScanPage`'s `kustos:vim-action` listener intercepted `j`/`k` even when the `VirtualList` had focus.
- **Fix:** Switched `.scroll-box` scrollbar colours to `var(--border-strong)` (`styles.css`), updated `scrollActiveTarget` (`keybindings.ts`) to scroll a focused `.scroll-box`, and let `ScanPage`'s `onVimAction` yield when `.virtual-list` is focused.
- **Prevention:** Always use theme tokens for scrollbars and yield table cursor shortcuts when an inner scrollable region has keyboard focus.

### ISS-010 — Sidebar collapsed into a topbar and Command Console tabs jumped
- **Date:** 2026-12-20
- **Area:** Frontend / CSS Layout
- **Status:** Resolved
- **Symptom:** On a normal Windows desktop window, the left sidebar collapsed into a horizontal topbar; opening the docked Command Console caused the layout to collide and tabs (`Console` / `Commands`) to shift unstably.
- **Root cause:** An older `@media (max-width: 980px)` rule collapsed `.sidebar` into a horizontal topbar whenever the CSS viewport fell below `980 px` (which occurs on standard desktop windows at 125%–150% Windows DPI scaling). A later `@media (max-width: 1080px)` rule then forced `.app-shell.has-console` back into 3 columns on top of that topbar layout. Additionally, `.cmd-console__body` lacked `scrollbar-gutter: stable`.
- **Fix:** Lowered the mobile collapse breakpoint to `720 px` (below Kustos's `960 px` desktop minimum), removed the conflicting `1080 px` override, locked `.app-shell` and `.app-shell.has-console` column tracks with `min-width: 0; overflow-x: hidden`, and added `overflow: hidden` on `.cmd-console` plus `scrollbar-gutter: stable` on `.cmd-console__body` (`frontend/src/styles.css`).
- **Prevention:** Never place a desktop sidebar collapse breakpoint near or above `MinWidth` (`960 px`), and always account for 125%–150% Windows DPI scaling when choosing CSS breakpoints.

### ISS-009 — Command Palette rendered with a fully transparent background
- **Date:** 2026-12-20
- **Area:** Frontend / CSS Tokens
- **Status:** Resolved
- **Symptom:** The initial Command Palette overlay had a transparent background, allowing text from the main window to bleed through and harm readability.
- **Root cause:** `styles.css` referenced `var(--surface)`, which does not exist in `frontend/src/styles/tokens.css` (Kustos defines `--panel` and `--ui-bg`). Undefined CSS variables fall back to `transparent`.
- **Fix:** Replaced `var(--surface)` with `var(--panel)` and subsequently replaced the floating modal palette with a slim bottom Vim command bar (`/`) and a docked right-side Command Console (`Ctrl+K`) that never overlay the main content.
- **Prevention:** Always verify CSS custom property names against `frontend/src/styles/tokens.css` before using them.

### ISS-008 — Appearance and window geometry not persisted in `settings.json`; dark startup flash
- **Date:** 2026-12-20
- **Area:** Backend / Persistence / Startup
- **Status:** Resolved
- **Symptom:** Theme/accent/wallpaper lived only in WebView2 `localStorage` (not in `%LOCALAPPDATA%\Kustos\settings.json`), window size/maximised state reset on restart, Light/Blush themes flashed dark during window creation, and old scan snapshots accumulated without bound.
- **Root cause:** `store.Settings` (v6) only persisted policy settings; `main.go` hardcoded startup window dimensions and dark background colour; `fileScanArchive.Save` never pruned old snapshots.
- **Fix:** Bumped `SettingsVersion` to 7 (`internal/store/settings.go`), added `internal/app/appearance.go` (storing wallpapers atomically as sibling `wallpaper.<ext>` files without altering `policySignature`), restored `appearance.mode` and `window` geometry in `main.go` before window creation, added one-time `localStorage` migration in `App.tsx`, and added 30-scan bounded retention in `internal/app/scan_persistence.go`.
- **Prevention:** Covered by `TestAppearanceAndWindowPersistenceDoesNotAlterPolicySignature` (`internal/app/appearance_test.go`).

### ISS-007 — Custom rule 'Auto-fill rule' ignored edited paths when editing an existing rule
- **Date:** 2026-12-20
- **Area:** Frontend / Regelwerk Custom Rules
- **Status:** Resolved
- **Symptom:** Opening an existing custom rule, modifying its target paths, and clicking 'Auto-fill rule' did not update inferred fields (name, scope, risk, extensions, age, description).
- **Root cause:** `openEditRule` in `RulesPage.tsx` marked every field as manually touched, causing the helper to treat all fields as locked against re-inference.
- **Fix:** Kept fields recorded in `source.autoTags` unlocked when opening a rule for editing, and allowed explicit 'Auto-fill rule' clicks to re-infer when all fields were previously locked.
- **Prevention:** Preserve persisted `source.autoTags` on custom rules so both the user and the editor can distinguish auto-generated fields from manual overrides.

### ISS-006 — Volume analyser test falsely categorised `t.TempDir()` contents as Temp
- **Date:** 2026-12-19
- **Area:** Backend / Disk Analysis
- **Status:** Resolved
- **Symptom:** `TestAnalyseVolumePathCategorisesFilesAndTopFolders` failed because files inside `t.TempDir()` were classified under `temp` / `dev` instead of their actual category.
- **Root cause:** `pathBaseHint(root)` matched the `Temp` segment in the Windows temporary test directory path itself.
- **Fix:** Restricted `topDirHint` to child directories inside the analysed root rather than the root path itself.
- **Prevention:** Covered by `TestAnalyseVolumePathCategorisesFilesAndTopFolders`.

### ISS-005 — Wails v3.1.0 dialog API mismatch and nullable Go slices in TypeScript bindings
- **Date:** 2026-12-19
- **Area:** Backend / Wails Bindings / Frontend
- **Status:** Resolved
- **Symptom:** `application.OpenFileDialog` failed to compile in Wails v3.1.0, and TypeScript strict checking failed on `analysis.categories` (`possibly null`).
- **Root cause:** Wails v3.1.0 exposes native file/folder pickers via `application.Get().Dialog.OpenFile()`, and Wails generates Go slices as `T[] | null` in TypeScript models.
- **Fix:** Switched native pickers to `application.Get().Dialog.OpenFile()` and consistently null-coalesced Go slice properties (`items ?? []`) in frontend components.
- **Prevention:** Run `.\scripts\wails.ps1 generate bindings -ts -clean=true` followed by `npm run typecheck` after every Go service signature change.

### ISS-004 — Scan page Risk and Rule filters conflicted with each other
- **Date:** 2026-12-19
- **Area:** Frontend / Scan Page
- **Status:** Resolved
- **Symptom:** Selecting a Risk filter and then a Rule filter from a different risk tier produced an empty result table with no obvious explanation.
- **Root cause:** Risk and Rule filters were applied independently without resolving cross-filter incompatibility.
- **Fix:** Added smart Risk × Rule resolution in `ScanPage.tsx` so selecting an incompatible filter automatically resets the conflicting axis, and added visible removable filter chips.
- **Prevention:** Covered by frontend page tests (`frontend/src/test/pages.test.tsx`).

### ISS-003 — Settings window section tabs did not update when scrolling
- **Date:** 2026-12-19
- **Area:** Frontend / Settings
- **Status:** Resolved
- **Symptom:** Inside the standalone Settings dialogue, scrolling across sections did not update the active section tab cleanly.
- **Root cause:** Continuous-scroll anchor tracking was fragile inside the modal container and unnecessary for 5 short, distinct settings categories.
- **Fix:** Converted Settings to true tabbed panes (`Appearance`, `Scan scope`, `Profile`, `Execution`, `Storage & build`) with clear active state.
- **Prevention:** Keep Settings panes discrete unless a section genuinely benefits from continuous search-across-all-settings.

### ISS-002 — Cluttered navigation and duplicated Settings / Community entry points
- **Date:** 2026-12-19
- **Area:** Frontend / Navigation UX
- **Status:** Resolved
- **Symptom:** Sidebar had redundant entries, Settings was buried inside the titlebar `⋮` menu, and Community overlapped with Regelwerk.
- **Root cause:** Incremental page additions created overlapping navigation paths.
- **Fix:** Simplified sidebar to 3 core views (`Overview`, `History`, `Regelwerk`), merged Community into Regelwerk (`User packs & trust`), placed a compact Settings (`⚙`) button at the bottom of the sidebar with `Ctrl+,`, and restricted titlebar `⋮` to rare utilities (`Reload workspace data`, `Open data folder`, `About Kustos`).
- **Prevention:** Verified by `frontend/src/test/app.test.tsx`.

### ISS-001 — Dark, card-heavy UI felt 'AI-ish' and fonts were too small
- **Date:** 2026-12-19
- **Area:** Frontend / Visual Design
- **Status:** Resolved
- **Symptom:** Default dark serif/gold theme with heavy card wrappers looked overly decorative/gloomy and had small fixed font sizes.
- **Root cause:** Early styling relied on dark card containers and fixed pixel font sizes.
- **Fix:** Redesigned around flat, native-desktop Light (default), Blush, and Dark themes; switched typography to scalable `rem` presets (`Compact`, `Default`, `Large`, `Extra large`); added custom accent colours and local wallpaper support with adaptive frosted scrims.
- **Prevention:** Keep future components flat, token-driven (`tokens.css`), and tested across Light, Blush, and Dark modes.
