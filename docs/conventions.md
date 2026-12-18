# Naming and language conventions

## Product and subsystem names

- Product: **Kustos** (German/Latin *Kustos*: curator, keeper, custodian).
- Rule-set layer: **Regelwerk** (German: rulebook, ruleset).
- Future mascot/community persona: **Heinzel**, inspired by the Cologne
  *Heinzelmännchen*. It is not part of destructive confirmation flows.

## English variant

- Identifiers, JSON keys, enum values, pack IDs, rule IDs and file names use
  **US English** (`license`, `organize`, `canceled`, `behavior`, `color`).
- User-facing copy and documentation may use British English, but should not
  mix variants inside the same string or file.
- Do not localise identifiers. A UI label may show a different word from the
  JSON field it represents.

## Identifiers

- Preset IDs: lower-case kebab/dot notation, e.g. `builtin.core`.
- Rule IDs: lower-case kebab/dot notation, stable forever, e.g. `office.teams-cache`.
- JSON fields: camelCase, e.g. `suggestedAction`, `minEngineVersion`.
- Go exported identifiers: standard Go naming; internal packages live under
  `internal/`.
- File names: ASCII, lower-case, dots/hyphens only. Preset entry file is
  always `preset.json`.

## Rule text

- Built-in rule metadata is written in English.
- If localisation is added later, translations live in separate locale files
  keyed by rule ID; they must not change rule IDs or JSON fields.
- A rule name should describe the item being cleaned, not promise that deletion
  is safe. Risk is a separate field.

## Version formatting

- App and preset versions: `MAJOR.MINOR.PATCH` with optional prerelease/build
  metadata.
- Schema version: integer, independent from the pack version.
- A rule's `revision` increases when its behaviour changes.
