# Regelwerk presets

`Regelwerk` is Kustos' declarative rule-set layer. A preset is a versioned JSON
file (`preset.json`) containing metadata and rules. Built-in presets use the
same schema intended for community presets.

## Layout

```text
presets/
  builtin/
    core/preset.json
    office/preset.json
    dev/preset.json
  README.md
```

## Schema v1

Top-level fields:

- `schemaVersion` (integer, currently `1`)
- `id` (lower-case kebab/dot identifier)
- `name`, `version` (semver), `description`, optional `minEngineVersion`
- `rules` (non-empty array)

Rule fields:

- `id`, `revision` (integer >= 1), `name`, `description`, `category`
- `scope`: `file` or `tree`
- `paths`: non-empty list of environment-variable/glob patterns
- `exclude`: optional path patterns
- `conditions`: `minAge`, `maxAge`, `minSize`, `maxSize`, `extensions`
- `risk`: `safe`, `caution`, `dangerous` or `protected`
- `requires`: `elevation` and optional `appClosed`
- `suggestedAction`: `recycle`, `quarantine`, `delete` or `tool`
- `enabledByDefault` (boolean)
- `source`: `{ "kind": "...", "url": "...", "reviewed": true|false }`

Rules are data. They cannot contain commands or scripts. Paths containing `..`
are rejected; the future engine will also enforce protected roots independently
of any preset.

## Naming and versioning

- Built-in packs use the `builtin.*` namespace. Community packs should use a
  distinct namespace and include their own licence/provenance metadata. Kustos
  itself is MIT-licensed; that does not replace each pack's license.
- Rule IDs must remain stable. Changing a rule's behaviour requires a revision
  bump; a breaking semantic change should create a new rule ID and deprecate the
  old one.
- Duration values accept Go durations plus `d` (days) and `w` (weeks), e.g.
  `24h`, `7d`, `2w`.

## Validation

```powershell
go run ./cmd/dmctl presets validate
go run ./cmd/dmctl presets validate path\to\presets
```
