# Versioning and releases

## Application versioning

Kustos uses Semantic Versioning:

- **MAJOR** — incompatible changes for users, preset formats or saved plans.
- **MINOR** — backward-compatible features, new rule capabilities, new
  presets.
- **PATCH** — backward-compatible fixes, copy changes and non-behavioural
  updates.

Sources that must agree for a release:

1. `internal/version/version.go` (`Version`)
2. `VERSION`
3. `build/config.yml` (`info.version` and product metadata)
4. `CHANGELOG.md` (new section for the version)
5. Git tag `v<version>` and release notes

`Commit` and `BuildDate` are build-time metadata. Release builds should inject
them with Go linker flags:

```text
-ldflags "-X kustos/internal/version.Version=1.2.3 -X kustos/internal/version.Commit=<sha> -X kustos/internal/version.BuildDate=2026-12-19T00:00:00Z"
```

The CLI and host can then expose the exact build through `Info`.

## Preset (Regelwerk) versioning

Each preset has:

- `schemaVersion` — the JSON schema generation; the engine rejects versions it
  does not understand.
- `version` — the preset's own semantic version.
- `minEngineVersion` — oldest engine version expected to understand it.
- per-rule `revision` — increments when the rule's paths or behaviour change.
- `source.kind` / `source.url` / `source.reviewed` — provenance and review
  state.

Breaking rule changes should use a new rule ID and mark the old one deprecated
rather than silently reusing an ID. A plan records the pack and rule versions it
was built from; old plans are not silently re-run with new rules.

## Release checklist

1. Update the version in the five sources listed above.
2. Add a dated `CHANGELOG.md` section (Added / Changed / Fixed / Security).
3. Keep the project license (`MIT`, see `LICENSE`) current; the public release
   script refuses to run without `LICENSE`.
4. Run `go test ./...` and `go vet ./...` after building the frontend.
5. Run `./scripts/release.ps1` (or the platform-specific release task). It
   builds `kustos.exe`/`dmctl.exe` with version metadata, writes
   `dist/kustos-<version>-windows-amd64/` and a SHA-256 checksum.
6. Sign the binary/installer where applicable and publish checksums.
7. Tag the commit with the version. A `v*` tag triggers the release workflow,
   which rebuilds the Windows app, writes a SHA-256 checksum and publishes both
   as GitHub release assets.

The release workflow intentionally publishes an unsigned build until signing
credentials are configured. Add signing before treating a release as
production-ready. The local release script currently produces a portable
bundle, not an MSIX/NSIS installer.
