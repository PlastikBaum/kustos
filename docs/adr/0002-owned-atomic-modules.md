# ADR 0002: Own every atomic module and UI primitive

- Status: accepted
- Date: 2026-12-19

## Context

Kustos must support changing requirements, community presets, multiple themes
and a future replacement of UI libraries or platform adapters without rewriting
feature code. A direct dependency on a component kit's public API would make
visual experiments, accessibility fixes and theme changes leak into every page.
The same applies to filesystem and OS operations: product features must not call
raw OS APIs outside a small, testable module.

"Owned" does not mean reimplementing the browser, Win32 or a rendering engine. It
means that Kustos defines the contract, semantics, accessibility, visual states
and tests; third-party libraries may implement the hard parts behind that
contract.

## Decision

### Backend

Every atomic operation is a Kustos module with its own type, interface, errors
and tests:

- engine: paths, protection, rule conditions, scan, plan, authorization,
  execution, verification, undo;
- platform: filesystem, volume, process and clock adapters;
- persistence: store, journal and audit;
- application: scan session, job management and use cases.

Rules for backend code:

- Features and domain types never depend on Wails, React or OS-specific types.
- `os`, `syscall`, `golang.org/x/sys/windows` and COM calls live only in platform
  adapters.
- Ports are defined by the consumer; platform implementations are injected at
  the composition root.
- Each module exposes a small operation surface and typed errors. Tests use
  fakes or temporary fixtures, not the real user profile.
- New third-party libraries are allowed only inside one adapter/module and must
  not change public domain types.

### Frontend

Frontend code has three owned layers:

1. **Design tokens**: colour, typography, spacing, radius, elevation, motion,
   density, risk semantics and wallpaper/theme variables.
2. **Primitives** in `components/ui`: Button, IconButton, Checkbox, Radio,
   Switch, Input, Select, Dialog, Drawer, Tooltip, Popover, Menu, Table,
   VirtualList, Tabs, Badge, Progress, Spinner, EmptyState, Alert, Toast,
   CommandPalette, Kbd, PathDisplay, RiskBadge, Skeleton and similar atoms.
3. **Composite patterns** in `components/ui` or feature folders: ConfirmDialog,
   DataTable, CandidateTable, PresetCard, ImportReview, RiskSummary and
   page-level workflows.

Rules for frontend code:

- Feature code imports only Kustos-owned components and hooks. It must not import
  `@radix-ui/*`, TanStack UI packages, router internals or Wails runtime
  directly.
- Third-party libraries are implementation details inside primitives or
  `lib/*`: Radix supplies accessible behaviour, TanStack supplies table/query
  logic, Wails supplies bindings. Visual rendering, variants, density, focus
  styling and tokens remain Kustos-owned.
- Every primitive exposes variants and states consistently: default, hover,
  focus-visible, active, disabled, loading, error, selected and read-only where
  applicable. Its API is typed and documented before feature use.
- Every primitive has a unit test and a visual/accessibility check; changing a
  library implementation must not require changing feature components.
- `lib/bridge.ts` is the only module importing generated Wails bindings. The
  runtime/query/router adapters live in `lib/` and expose Kustos-owned hooks.
- Destructive actions are composed from `ConfirmDialog` and plan/token
  components; they are never a property of a generic Button.
- A component is not "owned" until its tests cover keyboard, focus and error
  states.

## Non-goals

- Reimplementing the browser engine, OS APIs or a full design-system framework.
- Building every possible widget before a feature needs it.
- Allowing arbitrary scripts or code execution from presets, themes or plugins.
- Letting visual experiments bypass Kustos-owned risk and confirmation
  semantics.

## Consequences

- More wrapper code and contract tests upfront.
- A visual, theme or library change is contained in primitives and tokens.
- Feature work becomes independent from third-party component APIs.
- The team must keep the primitive API small and documented to avoid an
  unbounded internal framework.
