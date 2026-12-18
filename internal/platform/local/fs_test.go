package local

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"kustos/internal/domain"
)

func TestWalkReadsRegularTree(t *testing.T) {
	root := t.TempDir()
	file := filepath.Join(root, "cache.bin")
	if err := os.WriteFile(file, []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}

	var entries []domain.FileEntry
	result, err := (FileSystem{}).Walk(context.Background(), root, func(entry domain.FileEntry) error {
		entries = append(entries, entry)
		return nil
	})
	if err != nil {
		t.Fatalf("Walk() error = %v", err)
	}
	if len(result.Warnings) != 0 {
		t.Fatalf("Walk() warnings = %v", result.Warnings)
	}

	var found bool
	for _, entry := range entries {
		if entry.Path == filepath.Clean(file) {
			found = true
			if entry.Size != int64(len("hello")) {
				t.Errorf("file size = %d, want 5", entry.Size)
			}
		}
	}
	if !found {
		t.Fatalf("Walk() did not visit %q", file)
	}
}

func TestStatAndSystemClock(t *testing.T) {
	root := t.TempDir()
	file := filepath.Join(root, "cache.bin")
	if err := os.WriteFile(file, []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	entry, err := (FileSystem{}).Stat(context.Background(), file)
	if err != nil {
		t.Fatalf("Stat() error = %v", err)
	}
	if entry.IsDir || entry.Size != 5 || entry.IsReparse {
		t.Fatalf("Stat() = %+v", entry)
	}
	if runtime.GOOS == "windows" {
		if entry.FileID == "" || entry.LinkCount == 0 {
			t.Fatalf("Windows Stat() did not read file identity: %+v", entry)
		}
	}
	if time.Since((SystemClock{}).Now()) >= time.Minute {
		t.Fatal("SystemClock.Now() is not near the current time")
	}
}

func TestProcessAdapterHonoursCancelledContext(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("native process enumeration is Windows-only in this cut")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := (Process{}).Running(ctx, []string{"explorer.exe"}); err == nil {
		t.Fatal("Process.Running() ignored a cancelled context")
	}
}

func TestStatMissingAndCancelledWalk(t *testing.T) {
	if _, err := (FileSystem{}).Stat(context.Background(), filepath.Join(t.TempDir(), "missing")); err == nil {
		t.Fatal("Stat() succeeded for a missing path")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := (FileSystem{}).Walk(ctx, t.TempDir(), func(domain.FileEntry) error { return nil }); err == nil {
		t.Fatal("Walk() ignored a cancelled context")
	}
}

func TestWalkSkipsSymlink(t *testing.T) {
	if runtime.GOOS == "windows" {
		// Creating symlinks on Windows normally requires Developer Mode or elevation.
		t.Skip("symlink creation is not guaranteed on Windows")
	}
	root := t.TempDir()
	target := t.TempDir()
	if err := os.WriteFile(filepath.Join(target, "secret.bin"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, filepath.Join(root, "link")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}

	_, err := (FileSystem{}).Walk(context.Background(), root, func(entry domain.FileEntry) error {
		if entry.Name == "secret.bin" {
			t.Errorf("Walk() followed a symlink into %s", target)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("Walk() error = %v", err)
	}
}
