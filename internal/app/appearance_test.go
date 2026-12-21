package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"kustos/internal/store"
)

func TestAppearanceAndWindowPersistenceDoesNotAlterPolicySignature(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	svc, err := NewWithStore(st)
	if err != nil {
		t.Fatal(err)
	}

	sigBefore := svc.currentPolicySignature()

	tinyPNG := "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII="
	saved, err := svc.SetAppearance(AppearanceDTO{
		Mode:             "blush",
		FontSize:         "large",
		Accent:           "#d4547c",
		Language:         "de-DE",
		WallpaperDataURL: tinyPNG,
		WallpaperName:    "bg.png",
		WallpaperScrim:   0.65,
		WallpaperBlur:    4,
	})
	if err != nil {
		t.Fatalf("SetAppearance failed: %v", err)
	}
	if !saved.Persisted || saved.Mode != "blush" || saved.Language != "de-DE" {
		t.Fatalf("unexpected saved appearance: %+v", saved)
	}
	if svc.currentPolicySignature() != sigBefore {
		t.Fatal("SetAppearance must not change policy signature")
	}
	if _, err := os.Stat(filepath.Join(dir, "wallpaper.png")); err != nil {
		t.Fatalf("expected wallpaper.png on disk: %v", err)
	}

	if err := svc.SaveWindowState(1440, 900, true); err != nil {
		t.Fatalf("SaveWindowState failed: %v", err)
	}

	// Reload service from the same data directory and verify persistence.
	reloaded, err := NewWithStore(st)
	if err != nil {
		t.Fatalf("reload NewWithStore failed: %v", err)
	}
	gotApp := reloaded.GetAppearance()
	if !gotApp.Persisted || gotApp.Mode != "blush" || gotApp.FontSize != "large" || gotApp.Accent != "#d4547c" || gotApp.Language != "de-DE" {
		t.Fatalf("unexpected reloaded appearance: %+v", gotApp)
	}
	if !strings.HasPrefix(gotApp.WallpaperDataURL, "data:image/png;base64,") {
		t.Fatalf("expected reloaded wallpaper data URL, got %q", gotApp.WallpaperDataURL)
	}
	gotWin := reloaded.GetWindowState()
	if gotWin.Width != 1440 || gotWin.Height != 900 || !gotWin.Maximised {
		t.Fatalf("unexpected reloaded window state: %+v", gotWin)
	}
}
