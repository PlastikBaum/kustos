# Kustos frontend framework plan

Status: F1 foundation in progress. Initial design tokens, the first owned
primitives, Vitest/RTL, a mock bridge, an import-boundary test and the first
runnable read-only scan/review UI are implemented. Providers, hash routing, the
command palette, visual review and execution UI remain.

The detailed page-by-page user flow, navigation map, control states and
confirmation matrix are in [docs/ux-plan.md](ux-plan.md).

## Goals

- Keep the UI local, fast and highly customisable without giving up a
  professional, information-dense layout.
- Make every consequence-bearing action visibly pass through the Go engine's
  plan and authorization state machine.
- Support very large candidate lists through paging and virtualization.
- Stay independent of Wails internals: feature code talks only to a typed bridge
  facade, which can be mocked in tests.

## Ownership principle (hard requirement)

Every atomic operation and every UI control is owned by Kustos. **Owned** means
Kustos defines the API, semantic states, accessibility, visual rendering and
tests. Third-party libraries may implement internals behind our contracts, but
feature code never imports them directly.

- Backend: OS/file/path/scan/plan/execute/store operations live in their own
  modules with consumer-owned ports; no raw `os`, `syscall`, Wails or Windows
  calls in features.
- Frontend: features import only `components/ui` and `lib` adapters. Radix,
  TanStack, router internals and Wails runtime stay inside primitive or
  infrastructure wrappers.
- Every primitive has variants/states (hover, focus-visible, disabled, loading,
  error, selected, read-only) and tests before a feature uses it.
- Changes to a theme, wallpaper, density policy or third-party widget library
  should not require edits in feature code.
- `lib/bridge.ts` is the only module importing generated Wails bindings.

The full decision is in [ADR 0002](adr/0002-owned-atomic-modules.md).

## Tech stack

| Concern | Choice | Reason |
|---|---|---|
| Language/UI | React + TypeScript + Vite | Existing shell; strong ecosystem; UI freedom |
| Desktop shell | Wails v3 bindings | Already in the project; no local HTTP server |
| Routing | `react-router-dom`, `HashRouter` | Stable under the embedded asset server; deep-linkable views |
| Async data | `@tanstack/react-query` | Cache, invalidation and pagination around binding calls |
| UI-only state | `zustand` | Small, explicit state for selection/filters/panels |
| Large tables | `@tanstack/react-table` + `@tanstack/react-virtual` | Sorting/filtering/virtualized rows for scan results |
| Primitives | Radix UI, wrapped by Kustos primitives | Accessible behaviour inside our API; visual language stays ours |
| Styling | CSS variables + CSS Modules | Design tokens and isolated feature styles; no component-kit look |
| Commands/keyboard | custom command registry + `cmdk` | Command palette and keyboard-first workflows |
| Icons | `lucide-react` | Consistent small icon set |
| Forms later | `react-hook-form` + `zod` | Settings/preset editing with schema validation |
| Tests | Vitest + Testing Library + Playwright | Unit, component and browser-smoke coverage |

Deliberately avoided in the first frontend phase: Next.js/SSR, Redux, a
component kit with a fixed visual theme (MUI/Ant), Electron, a local HTTP server,
and arbitrary in-app plugin code.

## Directory plan

```text
frontend/src/
  app/                 bootstrap, providers, router, shell, command registry
  features/
    overview/
    scan/
    review/
    execute/
    history/
    rules/
    settings/
  components/ui/       design-system primitives and shared patterns
  lib/                 bridge facade, event client, errors, formatting
  stores/              UI-only Zustand stores
  hooks/
  styles/              tokens.css, globals.css
  test/                mock bridge, render helpers, fixtures
```

Feature rules:

- A feature owns its views, hooks and local components. Cross-feature imports go
  through `app` or `lib`, not directly into another feature's internals.
- `lib/bridge.ts` is the only module importing generated Wails bindings. Feature
  code receives typed DTOs and calls the facade.
- Feature code does not import `@radix-ui/*`, `@tanstack/*`, React Router
  internals or `@wailsio/runtime`; those stay in `components/ui` or `lib/*`.
- The UI never imports presets or filesystem code. The Go layer remains the
  source of truth.
- Names shared between layers are owned too: route helpers, query keys, command
  IDs and event names are defined once in owned modules, not duplicated as
  strings.

## State model

- **Backend state**: plans, authorization status, execution progress, scan
  sessions and audit history live in Go. The UI caches projections of it and
  re-fetches after reconnect/invalidation.
- **Query state**: TanStack Query for scans, presets and history; Wails events
  invalidate the relevant query keys or update a job projection.
- **UI state**: selected rows, open dialogs, filters and layout preferences in
  Zustand. Selection never becomes authorization.
- **Workflow state**: derived from backend DTOs; do not duplicate the
  authorization state machine in the frontend. A React state machine is used
  only for non-domain UI sequences such as a wizard.
- **Destructive actions**: never optimistic. The button is disabled until the
  backend returns a confirmed plan token; error responses are shown with typed
  error codes.

## Mature-project patterns to borrow

| Project | Pattern to borrow | What not to copy blindly |
|---|---|---|
| VS Code | Feature isolation, command registry, keybindings, lazy feature views | Its extension host and arbitrary code plugins |
| Obsidian | Local-first workspace, user-owned configuration, pane/view model | Unrestricted community plugin execution |
| Linear | Dense layout, keyboard-first flows, restrained visual hierarchy | Its hosted backend assumptions |
| Raycast | Command-first discovery and short action paths | Command semantics that bypass confirmation |
| SillyTavern | Versioned community presets, user overrides and import/export | Running arbitrary scripts from preset packs |

Kustos should borrow the **structure** of those tools, not their exact visual
style or trust model. For a tool that can delete files, "command first" must
still mean "plan and confirm first".

## Delivery phases

### Phase F1 — frontend foundation

- Add Vitest/RTL/user-event and a mock bridge.
- Add providers: QueryClient, error boundary, theme/tokens, command palette.
- Add routing and feature directories; move the current shell into `app`.
- Add design tokens for colour, spacing, typography, risk levels and density.
- Define the owned primitive contracts and implement the first set with keyboard,
  focus and state tests: Button, Checkbox, Dialog, Field/Input, Select, Textarea,
  Badge, Tooltip, Drawer, Progress, EmptyState, Alert, Kbd and PathDisplay.
- Add the command registry and keyboard shortcut help.
- Keep all pages read-only.

### Phase F2 — P0 scan UI

- Wire `StartScan`, progress events, `GetScanPage` and cancellation.
- Virtualized candidate table with stable IDs, filters and rule/evidence
  details.
- Warnings panel and progress batching; no destructive controls.
- Unit/component tests for paging, empty states, warnings and errors.

### Phase F3 — P1 review and execution UI

- Plan review with risk, evidence, estimated freed space and preconditions.
- Explicit confirmation challenge UI; disabled until backend token returned.
- Execution progress, cancellation, verification, history and undo views.
- Error/partial-failure states; no optimistic destructive actions.
- Browser tests with a fake bridge; Go integration tests cover real temp
  directories.

### Phase F4 — Regelwerk management

- Installed/user preset lists, import preview, validation report and diff view.
- Enable/disable and pin/rollback; untrusted-pack warnings.
- No preset content is trusted until validation and explicit user action.

### Phase F5 — settings and product polish

- Profiles, scan roots, protection lists, confirmation levels and retention.
- Theme/mascot is decorative only and stays out of safety-critical dialogs.
- Optional Storybook or visual regression suite for the design system.

## Testing plan

1. Pure helpers: paths formatting, error mapping, risk labels, pagination math.
2. Component tests: shell/navigation, empty/loading/error states, table
   selection, confirmation challenge state.
3. Feature tests with a mock bridge: scan paging, review gating, execution
   progress and history.
4. Playwright browser tests against Vite with the mock bridge; no real file
   operations.
5. Go tests remain authoritative for scanning/planning/execution safety; Wails
   smoke tests cover shell launch and binding connectivity.
6. Accessibility checks: keyboard paths, focus restoration and accessible names
   are part of each feature's done criteria.

Every feature phase updates `docs/process-log.md`, `docs/roadmap.md` and
`CHANGELOG.md` when user-visible.
