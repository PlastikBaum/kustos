package local

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"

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
