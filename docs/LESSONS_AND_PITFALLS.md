# Kustos — Engineering Pitfalls & Living Design Lessons

> A living reference documenting real bugs, performance traps, and desktop UX lessons encountered while building Kustos and its Go kernel (*Lichtjahr*). Update this document whenever a non-obvious pitfall is discovered and solved.

---

## 1. Backend Performance & Scale (Large Drives / 40k+ Candidates)

### 1.1 Never run `O(N²)` path comparisons on user selections
- **Pitfall**: `findOverlap(selected)` in `internal/app/plan.go` compared every pair of selected candidates (`i < j`), calling `paths.Key()` twice per pair. At `N = 44,273` candidates, that ran ~980 million comparisons and stalled plan building for several minutes.
- **Fix**: Replace pairwise loops with an `O(N)` hash-map exact-path check plus a parent-directory walk against a `treeRoots` map (`~2 ms` for 44k items).
- **Rule**: Any operation over scan candidates, plan items, or execution journals must be `O(N)` or `O(N log N)` — never `O(N²)`. Also watch out for lexicographical sort traps on Windows paths (`'-'` and `'.'` sort before `'\\'`, so prefix stacks fail on `C:\foo` vs `C:\foo-bar` vs `C:\foo\baz`; hash-map parent walks are immune).

### 1.2 Never block startup or run sequential syscalls across tens of thousands of items
- **Pitfall**:
  1. `NewLocal()` synchronously loaded multi-megabyte archived scan JSONs before Wails opened the window, and `App.tsx` blocked `Loading Kustos…` on `Promise.all` waiting for disk volumes, scans, appearance wallpapers, and quarantine journals.
  2. `freezePreconditions` ran sequential `FS.Stat` and repeated `Process.Running` calls 44,273 times.
- **Fix**:
  1. Use a `sync.Once` lazy loader pre-warmed in a background goroutine for scan archive restoration, and load only fast in-memory metadata (`info`, `presets`, `policy`) before unlocking the UI shell.
  2. Cache `Process.Running` by unique `AppClosed` list and parallelise `FS.Stat` across a bounded worker pool (4–8 workers) while preserving deterministic result ordering.

### 1.3 Never render unbounded lists into the DOM
- **Pitfall**: Rendering 44,000+ rows into a raw `<table>` inside `ReviewPage` or `HistoryPage`'s Execution dialog froze WebView2 and made `Open execution` appear broken.
- **Fix**: Paginate every potentially large table (`100 / page` default, selectable `50 / 100 / 200 / 500` on Scan) or virtualise (`VirtualList`).

### 1.4 Whole-scan batch selection must live on the backend
- **Pitfall**: Selecting by domain or rule on the frontend only sees the current page (e.g. 100 of 44,269 items).
- **Fix**: Expose a read-only `SelectScanCandidates` backend endpoint that filters across the entire scan session and returns matching IDs + byte totals.

---

## 2. Desktop Layout & Viewport Discipline

### 2.1 Ban nested scrollable controls on scrollable windows
- **Pitfall**: Stacking multiple `<ScrollBox>` / `<VirtualList>` widgets inside a scrolling page (`ScanPage`, `ReviewPage`, `HistoryPage`) forced users to fight nested scrollbars and made it hard to reach the bottom.
- **Fix**: Use viewport-locked flex layouts (`.main--locked` with `height: 100%; overflow: hidden`) where tabs, headers, filters, and footers are `flex-shrink: 0` and **only the primary data list/table scrolls** (`flex: 1; min-height: 0; overflow: auto`).

### 2.2 Modal dialogs must pin headers & footers — never scroll the whole dialog
- **Pitfall**: Putting `overflow: auto` on `.k-dialog` caused tall content to push `.k-dialog__footer` (`Close`, `Restore`, `Confirm`) completely out of view. Worse, leaving `.k-dialog__body > *` at default `flex-shrink: 1` squashed tables down to ~35px.
- **Fix**: Make `.k-dialog` a flex column (`overflow: hidden`) with `flex-shrink: 0` header/footer and a scrolling `.k-dialog__body`. For large data dialogs (`.k-dialog--lg`), give the dialog a fixed viewport height (`min(88vh, 780px)`) and let `.exec-table-scroll` take `flex: 1 1 0; min-height: 0; overflow: auto;` with sticky headers.

### 2.3 Watch out for `width: 100%` on flex siblings and column collapse
- **Pitfall**:
  1. `.subtabs { width: 100%; }` inside `.scan-topbar` squeezed right-hand action buttons (`Show breakdown`, `Scan warnings`) onto two lines, distorting the tab bar.
  2. Without `min-width` on `.data-table` inside a narrow split pane, `table-layout: fixed` collapsed the `Path` column to `0px`.
  3. Leaving `Time` cells un-guarded caused timestamps to wrap onto 4 lines.
- **Fix**: Set `width: auto; flex: 0 0 auto;` on inline tab groups, `min-width: 600px` on multi-column candidate tables, and `white-space: nowrap; font-variant-numeric: tabular-nums;` on timestamp/numeric columns.

---

## 3. Keyboard, Focus & Native PC Ergonomics

### 3.1 Modal initial focus must never land on the header `×` Close button
- **Pitfall**: `useModalFocus` focused `focusable()[0]`, which was `.k-dialog__close` (`×`). Pressing `Enter` in a newly opened dialog therefore closed it instead of confirming the primary action.
- **Fix**: Prioritise initial focus in order: (1) text input in dialog body, (2) enabled primary footer button (`.k-button--primary`), (3) first non-close element.

### 3.2 Hotkey hints (`<kbd>`) must be truthful and screen-reader hidden
- **Pitfall**: Adding `<kbd>Enter</kbd>` inside `<Button>Confirm plan</Button>` without `aria-hidden="true"` changed the accessible name to `"Confirm plan Enter"`, breaking screen readers and tests.
- **Fix**: Always add `aria-hidden="true"` to decorative `<kbd>` hints, and only display a key hint when that exact key actually triggers the action.

### 3.3 Respect standard desktop interaction patterns
- **Pitfall**: Printing 3–5 text buttons (`Inspect | Scan | Rule | Copy | Open`) on every list row created visual clutter; scrolling hid active selection context.
- **Fix**: Collapse secondary row actions into a single borderless `⋯` dropdown menu + right-click context menu with icons; use double-click to enter drives/folders/items; keep selected-state summaries pinned in view.

---

## 4. Internationalisation (i18n) Discipline

### 4.1 Route 100% of UI copy — including backend enums, categories, rules, and relocations — through i18n
- **Pitfall**: Even after translating static headings, untranslated English repeatedly leaked through from:
  1. Backend-provided strings (`onlineStatus.offlineNotice`, `cat.label`, `rule.ruleName`, `relocation.rationale`).
  2. Inline `titleCase(risk)` / `titleCase(status)` calls instead of `translateRisk` / `translateStatus`.
  3. Hardcoded drawer labels, filter options, and table headers.
- **Fix**: Keep typed translation maps (`en-GB`, `en-US`, `zh-CN`, `de-DE`, `ja-JP`) with automated Vitest parity + static-source guard tests, and map every backend ID (`risk`, `status`, `strategy`, `category`, `ruleId`, `relocation.id`) through dedicated translators in `frontend/src/lib/i18n/`.

---

## 5. Build, Bindings & Windows Tooling

### 5.1 Wails v3 bindings generation flags
- **Pitfall**: Running `wails3 generate bindings` without `-ts` generated `.js` files that conflicted with TypeScript imports (`unknown` types). Passing `-d frontend/bindings` as a positional arg caused Wails to treat it as a Go package name.
- **Fix**: Always run `.\scripts\wails.ps1 generate bindings -ts` (or let `.\scripts\wails.ps1 build` run it).

### 5.2 Inject build metadata (`Commit` and `BuildDate`) automatically
- **Pitfall**: `-buildvcs=false` in `Taskfile.yml` left `Commit = "dev"` and `BuildDate = "unknown"` in Settings → Application. YAML single-quoted strings also break on `'\''` escaping.
- **Fix**: Inject space-free UTC ISO timestamps (`date -u +%Y-%m-%dT%H:%MZ`) and short git SHA via `-ldflags -X` in `build/windows/Taskfile.yml`, plus a `debug.ReadBuildInfo()` + `os.Executable()` mod-time fallback in `internal/version/version.go`.

### 5.3 Quarantine & plan lifecycle completeness
- **Pitfall**: Plans were immutable with no way to discard an unreviewed plan after leaving Review; quarantine cleanup only purged items older than `QuarantineRetentionDays` (default `0 = Keep forever`), leaving no in-app way to empty quarantine immediately.
- **Fix**: Provide explicit, safe `DiscardPlan(planID)` (unexecuted plans only) and phrase-confirmed `PreviewAllQuarantineCleanup` / `PurgeAllQuarantine`.

---

## 6. Visual Craft (Avoiding 'AI-Generated' UI Tells)

- **Avoid**: Generic Tailwind `#2563eb` defaults, verbose multi-sentence SaaS hero blurbs, uppercase marketing eyebrows above headings, pastel pill badges on every table row, bubbly `999px` neon progress bars, and repeated text-button clusters on list rows.
- **Prefer**: A cohesive signature palette anchored to the brand mark (**Prussian Indigo `#274C77`** / **Night Sky**), sculpted tactile buttons, sleek rounded inputs with receding placeholders, slim `2px`-radius precision usage bars, `6px` semantic status dots in tables, borderless icon buttons, and subtle domain-relevant craft (e.g. the *Lichtjahr* constellation pulse while scanning).
