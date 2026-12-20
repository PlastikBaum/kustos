package app

import (
	"context"
	"errors"
)

// ErrOnlineUnavailable is returned when an online operation is invoked while
// Kustos is running with the default local-only OfflineProvider.
var ErrOnlineUnavailable = errors.New("online services are not configured in this local-only build")

// OnlineMode describes the current state of the optional online extension.
type OnlineMode string

const (
	OnlineModeOffline   OnlineMode = "offline"
	OnlineModeSignedOut OnlineMode = "signed-out"
	OnlineModeSignedIn  OnlineMode = "signed-in"
)

// OnlineStatus is the UI-facing status of optional online capabilities.
type OnlineStatus struct {
	Available       bool       `json:"available"`
	Mode            OnlineMode `json:"mode"`
	ProviderName    string     `json:"providerName"`
	AccountLabel    string     `json:"accountLabel,omitempty"`
	LastSyncedAt    string     `json:"lastSyncedAt,omitempty"`
	SupportsSync    bool       `json:"supportsSync"`
	SupportsPackHub bool       `json:"supportsPackHub"`
	OfflineNotice   string     `json:"offlineNotice,omitempty"`
}

// SyncPayload is the strict, privacy-bounded preference bundle allowed to cross
// a future network boundary. Scan results, file paths, execution journals, and
// quarantined files are intentionally excluded by type.
type SyncPayload struct {
	SchemaVersion int            `json:"schemaVersion"`
	Profile       string         `json:"profile"`
	Appearance    map[string]any `json:"appearance,omitempty"`
	RuleOverrides map[string]any `json:"ruleOverrides,omitempty"`
	SubscribedIDs []string       `json:"subscribedPackIds,omitempty"`
}

// RemotePackEntry describes a declarative Regelwerk pack advertised by a future
// online community registry. Downloaded packs must still pass local schema,
// licence, and Ed25519 signature validation before import.
type RemotePackEntry struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Version     string `json:"version"`
	Publisher   string `json:"publisher"`
	KeyID       string `json:"keyId,omitempty"`
	License     string `json:"license"`
	Description string `json:"description"`
	Signed      bool   `json:"signed"`
}

// OnlineProvider is the optional consumer-owned port for future account sign-in,
// preference sync, and remote community pack discovery. The default
// implementation is OfflineProvider, which performs zero network access.
type OnlineProvider interface {
	Status(ctx context.Context) OnlineStatus
	SignIn(ctx context.Context) (OnlineStatus, error)
	SignOut(ctx context.Context) error
	PushPreferences(ctx context.Context, payload SyncPayload) error
	PullPreferences(ctx context.Context) (SyncPayload, error)
	SearchRemotePacks(ctx context.Context, query string) ([]RemotePackEntry, error)
}

// OfflineProvider is the default zero-network implementation of OnlineProvider.
type OfflineProvider struct{}

func (OfflineProvider) Status(context.Context) OnlineStatus {
	return OnlineStatus{
		Available:       false,
		Mode:            OnlineModeOffline,
		ProviderName:    "Local only",
		SupportsSync:    false,
		SupportsPackHub: false,
		OfflineNotice:   "No online provider is configured. Kustos runs entirely offline on this device.",
	}
}

func (OfflineProvider) SignIn(context.Context) (OnlineStatus, error) {
	return OfflineProvider{}.Status(context.Background()), ErrOnlineUnavailable
}

func (OfflineProvider) SignOut(context.Context) error {
	return nil
}

func (OfflineProvider) PushPreferences(context.Context, SyncPayload) error {
	return ErrOnlineUnavailable
}

func (OfflineProvider) PullPreferences(context.Context) (SyncPayload, error) {
	return SyncPayload{}, ErrOnlineUnavailable
}

func (OfflineProvider) SearchRemotePacks(context.Context, string) ([]RemotePackEntry, error) {
	return nil, ErrOnlineUnavailable
}
