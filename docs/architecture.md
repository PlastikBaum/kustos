# Architecture

## Layers

| Layer | Location | Responsibility |
|---|---|---|
| Shell | `main.go`, `app.go` | Wails bootstrap and thin binding facade |
| Application | `internal/app` | Use cases, jobs, DTOs, orchestration |
| Engine | `internal/engine` | Scan, rule evaluation, immutable plan, execute, verify, undo |
| Domain | `internal/domain` | Pure types and invariants; no UI or OS imports |
| Platform | `internal/platform` | OS adapters behind consumer-owned ports |
| Store | `internal/store` | Settings, plans, execution journals and audit records |
| Regelwerk | `presets` | Embedded/user preset files, schema validation and loading |
| UI | `frontend` | React/TypeScript views; talks to the app only through bindings |

Dependency direction:

```text
shell -> app -> engine -> domain
                   -> presets (rule evaluation)
engine -> platform ports <- platform/windows
engine -> store ports
ui -> generated bindings -> shell service -> app
```

`internal/domain` must stay free of Wails, React, Wails runtime and Windows
imports. Platform adapters must not own UI or policy decisions.

## Required cleanup flow

```text
Scan -> candidate list
     -> user selection
     -> immutable Plan (hash, risk, warnings, elevation need)
     -> explicit review and challenge
     -> confirmation token
     -> Execute (journal first, one plan item at a time)
     -> Verify
     -> Undo (when the chosen trash strategy supports it)
```

Invariants:

- Scanning and matching are read-only.
- A plan is immutable; changing selection creates a new plan.
- Execution accepts a confirmed plan token, never an arbitrary path list.
- Protected system paths are enforced by the engine, not only by rules.
- Rules are data; they cannot execute commands; actions come from a capability
  whitelist.
- A rule pack update invalidates old plans; users see a diff and can pin or roll
  back a pack.
- File actions are journaled before they happen and verified afterwards.
- Elevation is job-scoped through a separate helper process.

## Current foundation state

Implemented in 0.1.0:

- Wails shell and one bound `KustosService` (Info, ListPresets).
- Regelwerk loader/validator and embedded built-in presets.
- CLI `dmctl` for version and preset validation.
- Application/domain/version packages and tests.

Not implemented yet:

- Engine scanning and candidate aggregation.
- Plan builder and authorization state machine.
- Trash/quarantine/recycle-bin execution, journals and undo.
- Windows native adapters and elevation helper.
- Store and audit files.
- User-defined preset import UI and signing.

Nothing in the current build can delete or move files.
