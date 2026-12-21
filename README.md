<p align="left">
  <img src="build/appicon.png" width="64" height="64" alt="Kustos icon" />
</p>

# Kustos

[![CI](https://github.com/PlastikBaum/kustos/actions/workflows/ci.yml/badge.svg)](https://github.com/PlastikBaum/kustos/actions/workflows/ci.yml)

**A careful custodian for your disk.**

Kustos is a Windows-first, local-only disk cleanup and storage-inspection desktop app for power users, office workers, and developers. Built on top of the zero-dependency [**Lichtjahr**](https://github.com/PlastikBaum/lichtjahr) Go atomic kernel, it enforces a strict safety contract: identify candidates, build an immutable plan, ask the user to approve it explicitly, execute only that plan, verify the result, and support undo where the chosen strategy allows it.

## Highlights

- **Read-only scanning & immutable plans:** Scanning never modifies files; cleanup executes strictly against a policy-pinned, user-confirmed plan token (Kustos Quarantine or Windows Recycle Bin, with optional job-scoped UAC helper for elevated items).
- **Floating Disk Storage Analysis:** Parallel multi-drive analyser (`min(NumCPU, 8)` workers, bounded `30 s / 1,000,000 files` safety budget, live progress & cancellation) with a 3-mode deterministic breakdown (`Type` · `Extension` · `Domain`), `Largest Files` single-file inspector, and direct `Scan` / `Create rule` handoffs.
- **Regelwerk & Dry-Run Rule Tester:** Built-in Core, Developer, and Office packs plus a custom rule builder with live read-only dry-run previews (`Test rule`), auto-fill transparency badges, and signed local community pack verification.
- **Vim-inspired keyboard controls & Command Console:** Slim bottom Vim command bar (`/` or `:`), global Normal-mode navigation (`g o/s/r/h/v/,`, `j`/`k`, `Ctrl+W`), and a Chrome DevTools-style docked right-side Command Console (`Ctrl+K`) that drives scans, filters, sorting, row inspection, and settings.
- **Quarantine management & offline profiles:** Live quarantine storage summary, single-file quarantine restore from History Execution Detail, and offline JSON Profile Export / Import without any server or account.
- **Zero telemetry, local-only:** All state persists atomically under `%LOCALAPPDATA%\Kustos` with bounded scan retention and persisted appearance/window geometry.

## Stack

- **Go 1.27** + [**Lichtjahr**](https://github.com/PlastikBaum/lichtjahr) — atomic kernel, application service, Regelwerk engine, and headless `dmctl` CLI.
- **Wails v3.1.x** — native desktop shell and generated TypeScript bindings.
- **React 18 + TypeScript + Vite** — local UI (`frontend/`).
- **WebView2** — Windows webview runtime.

## Safety contract

1. Scanning and rule matching never delete anything.
2. A cleanup requires an immutable plan with an explicit user confirmation.
3. Rule files are declarative and cannot contain commands or scripts.
4. Execution is the only layer allowed to perform file actions; it accepts a
   confirmed plan token rather than arbitrary paths.
5. Privileged work belongs in a separate, job-scoped helper process.
6. No telemetry and no default network access.

The built-in presets are authored in the same format intended for community
presets. `Regelwerk` is the rule-set layer: presets carry rules, versions,
risk levels, source metadata and validation tests.

## Project layout

```text
cmd/dmctl/                 headless CLI
internal/kernel/           Lichtjahr kernel re-exports + import-boundary architecture tests
internal/domain/           pure models and enums
internal/app/              application use cases, disk analysis, custom rules, profile bundles
internal/engine/           scan, rules, policy, protection, and path matching packages
internal/platform/         Windows, local FS, and fake test platform adapters
internal/store/            local persistence (settings, plans, scans)
internal/version/          version/build metadata
presets/                   embedded Regelwerk presets + loader/validator
frontend/                  React + TypeScript UI (Overview, Scan, Storage Analysis, Console)
docs/                      architecture, conventions, issues log, versioning and ADRs
build/                     Wails platform build assets
```

## Development

Prerequisites: Go 1.27, Node 24, npm 11, Wails v3.1.x, WebView2 Runtime on
Windows.

```powershell
# Install the pinned Wails CLI (once)
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0

# Run the desktop app with hot reload
.\scripts\wails.ps1 dev

# Build the desktop app
.\scripts\wails.ps1 build

# Frontend only
cd frontend
npm install
npm run build
npm test
npm run typecheck

# Go checks (build the frontend first so frontend/dist exists for embedding)
go test ./...
go vet ./...

# Headless checks
go run ./cmd/dmctl version
go run ./cmd/dmctl presets list
go run ./cmd/dmctl presets validate
go run ./cmd/dmctl presets preview <file>
go run ./cmd/dmctl presets import <file>       # licensed pack; rules start disabled
go run ./cmd/dmctl presets trust-key <keyId> <publisher> <publicKeyFile>
go run ./cmd/dmctl presets replace-key <keyId> <publisher> <publicKeyFile>
go run ./cmd/dmctl presets untrust-key <keyId>
go run ./cmd/dmctl presets sign <file> <keyId> <privateKeyFile> <output>
go run ./cmd/dmctl presets versions <presetId>
go run ./cmd/dmctl presets diff <presetId> <fromVersion> <toVersion>
go run ./cmd/dmctl presets rollback <presetId> <version>
go run ./cmd/dmctl presets pin <presetId> on|off
go run ./cmd/dmctl scan --preset builtin.core --limit 20
go run ./cmd/dmctl scan --preset builtin.office --json
go run ./cmd/dmctl plans list
go run ./cmd/dmctl execute <planId>          # requires the exact confirmation phrase
go run ./cmd/dmctl execute --elevate <planId> # job-scoped UAC helper for elevated plans

# Full local verification (frontend build + Go vet/test + CLI validation)
.\scripts\verify.ps1
```

Local data is stored under `%LOCALAPPDATA%\Kustos`:
`settings.json`, `scans/<scanId>.json` and `plans/<planId>.json`. Set
`KUSTOS_DATA_DIR` to use an explicit data directory for testing or portable
support sessions. Profiles select default scan packs; scan roots and protected
extensions are editable from Settings; rule enable/disable and risk-raise
overrides are editable from Regelwerk and apply to future scans. Existing scans
keep the policy they started with, and plans built under an older policy
signature are not listed or confirmable.

`scripts/wails.ps1` adds `$(go env GOPATH)/bin` and Git's `usr/bin` to PATH for
the current process, because Wails' generated Taskfile calls `wails3`, `uname`,
`tail` and other Unix-style helpers. The wrapper does not change the machine's
persistent PATH.

Wails bindings are generated into `frontend/bindings` and are kept in the
repository so the frontend can be type-checked and built without regenerating
them first. Regenerate them after changing a bound service:

```powershell
wails3 generate bindings -ts -clean=true
```

## Roadmap

The working checklist is [docs/roadmap.md](docs/roadmap.md). Completed items are
marked there as work lands; the foundation (0.1.0) state is recorded in section 0.

The proposed frontend architecture, libraries, state model and testing plan are
in [docs/frontend-plan.md](docs/frontend-plan.md). The page-level user flow,
navigation map, control rules and confirmation matrix are in
[docs/ux-plan.md](docs/ux-plan.md).

**Ownership rule:** every atomic operation and UI control is Kustos-owned;
third-party libraries stay behind our adapters. See
[docs/adr/0002-owned-atomic-modules.md](docs/adr/0002-owned-atomic-modules.md).

## Versioning

Application releases use Semantic Versioning. Version information is centralised
in `internal/version/version.go`; keep it aligned with `VERSION`,
`build/config.yml` and `CHANGELOG.md`. Presets have their own semver and a
separate `schemaVersion`. See [docs/versioning.md](docs/versioning.md).

## Release bundle

`scripts/release.ps1` verifies the tree, builds the Wails desktop app and the
headless CLI with version metadata, then writes a portable Windows bundle and
SHA-256 checksums under `dist/`.

```powershell
./scripts/release.ps1              # uses the MIT LICENSE file
./scripts/release.ps1 -SkipVerify  # reuse the most recent verification
```

The script refuses to cut a public bundle without a `LICENSE` file. A
`-AllowUnlicensed` switch exists only for an internal local test bundle.
The generated bundle contains `kustos.exe`, `dmctl.exe`, `install.ps1`,
`uninstall.ps1`, README/CHANGELOG, docs, `PRESET_SCHEMA.md`, `BUILDINFO.txt`
and `SHA256SUMS.txt`.

To install for the current user without administrator rights:

```powershell
./install.ps1
```

It copies Kustos to `%LOCALAPPDATA%\Programs\Kustos` and creates Start Menu
and desktop shortcuts. `-NoStartMenu` and `-NoDesktopShortcut` are available.
The uninstaller removes the install directory and shortcuts but leaves
`%LOCALAPPDATA%\Kustos` user data untouched. This is still not an MSIX/NSIS
installer and is unsigned; installer signing is pending.

## Licence

Kustos is released under the MIT License. See [LICENSE](LICENSE).
Community presets must declare their own license; imported packs require a
non-empty `license` field. `scripts/release.ps1` still enforces the presence of
`LICENSE` for public bundles.
