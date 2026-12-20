package app

import (
	"context"
	"errors"
	"testing"
)

type stubOnlineProvider struct {
	status OnlineStatus
}

func (p stubOnlineProvider) Status(context.Context) OnlineStatus { return p.status }
func (p stubOnlineProvider) SignIn(context.Context) (OnlineStatus, error) {
	return p.status, nil
}
func (p stubOnlineProvider) SignOut(context.Context) error                       { return nil }
func (p stubOnlineProvider) PushPreferences(context.Context, SyncPayload) error  { return nil }
func (p stubOnlineProvider) PullPreferences(context.Context) (SyncPayload, error) {
	return SyncPayload{SchemaVersion: 1, Profile: "developer"}, nil
}
func (p stubOnlineProvider) SearchRemotePacks(context.Context, string) ([]RemotePackEntry, error) {
	return []RemotePackEntry{{ID: "community.example", Name: "Example", Version: "1.0.0", License: "MIT"}}, nil
}

func TestServiceDefaultsToOfflineOnlineProvider(t *testing.T) {
	svc, err := New()
	if err != nil {
		t.Fatalf("New failed: %v", err)
	}
	status := svc.OnlineStatus()
	if status.Available || status.Mode != OnlineModeOffline {
		t.Fatalf("expected offline status by default, got %+v", status)
	}
	if _, err := (OfflineProvider{}).SignIn(context.Background()); !errors.Is(err, ErrOnlineUnavailable) {
		t.Fatalf("expected ErrOnlineUnavailable, got %v", err)
	}

	svc.SetOnlineProvider(stubOnlineProvider{
		status: OnlineStatus{
			Available:       true,
			Mode:            OnlineModeSignedIn,
			ProviderName:    "Custom Hub",
			AccountLabel:    "alice@example.org",
			SupportsSync:    true,
			SupportsPackHub: true,
		},
	})
	connected := svc.OnlineStatus()
	if !connected.Available || connected.Mode != OnlineModeSignedIn || connected.AccountLabel != "alice@example.org" {
		t.Fatalf("expected injected provider status, got %+v", connected)
	}
}
