# Online Extension Interface

Kustos is **local-first and offline by default**. No network requests are made unless an `OnlineProvider` implementation is explicitly injected into `app.Service`.

## Architecture

- **Port:** `app.OnlineProvider` in `internal/app/online.go`
- **Default adapter:** `app.OfflineProvider` (zero network access; returns `ErrOnlineUnavailable` for online operations)
- **Injection point:** `service.SetOnlineProvider(provider)` in `main.go` (or a future plugin/adapter package)
- **UI surface:** `Settings → Profile → Account & sync` reads `bridge.onlineStatus()` and displays provider capabilities cleanly without assuming a server exists.

## Interface Contract

```go
type OnlineProvider interface {
    Status(ctx context.Context) OnlineStatus
    SignIn(ctx context.Context) (OnlineStatus, error)
    SignOut(ctx context.Context) error
    PushPreferences(ctx context.Context, payload SyncPayload) error
    PullPreferences(ctx context.Context) (SyncPayload, error)
    SearchRemotePacks(ctx context.Context, query string) ([]RemotePackEntry, error)
}
```

## Privacy & Safety Boundaries

1. **Offline remains first-class:** Core scanning, immutable planning, confirmation, quarantine, and undo must never depend on `OnlineProvider`.
2. **Typed privacy boundary (`SyncPayload`):** Only appearance settings, profile selection, rule overrides, and subscribed pack IDs may be synced. Scan results, file paths, execution journals, and quarantined files are excluded by type.
3. **Zero silent execution or rule activation:** Remote packs discovered via `SearchRemotePacks` must still pass local schema, licence, and Ed25519 signature verification before import, and imported rules remain disabled until explicitly enabled in Regelwerk.
