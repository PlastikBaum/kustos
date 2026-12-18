# ADR 0001: Foundation stack and safety boundary

- Status: accepted
- Date: 2026-12-19

## Context

Kustos is a local Windows disk cleanup tool aimed at people who use office
software and developer tools. The product needs substantial UI freedom, detailed
review flows and a strict consent boundary around file actions.

## Decision

- Use Go for the application/engine layer.
- Use Wails v3 as the desktop shell instead of a local HTTP server or Electron.
- Use React, TypeScript and Vite for the UI.
- Keep all destructive behaviour out of the foundation release.
- Name the rule-set subsystem **Regelwerk** and make built-in presets use the
  same declarative format intended for community presets.
- Isolate Windows-specific APIs and elevation in `internal/platform/windows`.

## Consequences

- The UI can iterate independently from the Go engine through typed bindings.
- No local port, browser process or single-tenant HTTP server is needed.
- The foundation can be tested on any platform until Windows adapters are added.
  The portable local filesystem adapter already skips Windows reparse points via
  `GetFileAttributes`; a raw Windows adapter can replace it later.
- Scanning, planning, execution and Windows integration must be added behind the
  documented safety contract; they are intentionally absent from 0.1.0.
