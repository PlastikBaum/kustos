# Changelog

All notable changes to Kustos are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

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
