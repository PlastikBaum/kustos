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
