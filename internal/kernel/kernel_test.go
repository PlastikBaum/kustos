package kernel

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestCancelHubSupersedesAndCleansUp(t *testing.T) {
	hub := NewCancelHub()

	ctx1, cleanup1 := hub.Register(context.Background(), "op")
	ctx2, cleanup2 := hub.Register(context.Background(), "op")
	defer cleanup2()

	if !errors.Is(ctx1.Err(), context.Canceled) {
		t.Fatalf("expected superseded context to be cancelled, got %v", ctx1.Err())
	}
	if ctx2.Err() != nil {
		t.Fatalf("expected active context to remain open, got %v", ctx2.Err())
	}

	// Cleaning up the superseded run must not unregister ctx2.
	cleanup1()
	if !hub.Cancel("op") {
		t.Fatalf("expected active op to be cancelled")
	}
	if !errors.Is(ctx2.Err(), context.Canceled) {
		t.Fatalf("expected ctx2 to be cancelled, got %v", ctx2.Err())
	}
}

func TestEventSinkReceivesTopics(t *testing.T) {
	var gotTopic string
	var gotPayload any
	sink := FuncEventSink(func(topic string, payload any) {
		gotTopic = topic
		gotPayload = payload
	})
	sink.Emit("test:topic", 42)
	if gotTopic != "test:topic" || gotPayload != 42 {
		t.Fatalf("unexpected event: topic=%q payload=%v", gotTopic, gotPayload)
	}
}

func TestClassifyOSErrorMapsPermissionAndPreservesSentinels(t *testing.T) {
	if err := ClassifyOSError(os.ErrPermission); !errors.Is(err, ErrPermissionDenied) {
		t.Fatalf("expected ErrPermissionDenied, got %v", err)
	}
	if err := ClassifyOSError(ErrFileInUse); !errors.Is(err, ErrFileInUse) {
		t.Fatalf("expected ErrFileInUse preserved, got %v", err)
	}
	if err := ClassifyOSError(nil); err != nil {
		t.Fatalf("expected nil, got %v", err)
	}
}

func TestLocalDiskWalkerReadsDirectory(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "sample.txt"), []byte("ok"), 0o600); err != nil {
		t.Fatal(err)
	}
	entries, err := (LocalDiskWalker{}).ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "sample.txt" {
		t.Fatalf("unexpected entries: %+v", entries)
	}
}
