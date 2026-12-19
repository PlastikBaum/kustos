package local

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestFileActionsMovesFileAndDirectory(t *testing.T) {
	root := t.TempDir()
	sourceFile := filepath.Join(root, "file.txt")
	if err := os.WriteFile(sourceFile, []byte("data"), 0o600); err != nil {
		t.Fatal(err)
	}
	destinationFile := filepath.Join(root, "quarantine", "file.txt")
	if err := (FileActions{}).Move(context.Background(), sourceFile, destinationFile); err != nil {
		t.Fatalf("Move(file) error = %v", err)
	}
	if _, err := os.Stat(sourceFile); !os.IsNotExist(err) {
		t.Fatalf("source file still exists: %v", err)
	}
	if data, err := os.ReadFile(destinationFile); err != nil || string(data) != "data" {
		t.Fatalf("destination file data = %q, error = %v", data, err)
	}

	sourceDir := filepath.Join(root, "tree")
	if err := os.MkdirAll(filepath.Join(sourceDir, "nested"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(sourceDir, "nested", "child.txt"), []byte("child"), 0o600); err != nil {
		t.Fatal(err)
	}
	destinationDir := filepath.Join(root, "quarantine", "tree")
	if err := (FileActions{}).Move(context.Background(), sourceDir, destinationDir); err != nil {
		t.Fatalf("Move(directory) error = %v", err)
	}
	if _, err := os.Stat(filepath.Join(destinationDir, "nested", "child.txt")); err != nil {
		t.Fatalf("moved tree is incomplete: %v", err)
	}
}

func TestFileActionsRejectsExistingDestinationAndUnsafeDestination(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "source")
	if err := os.MkdirAll(source, 0o700); err != nil {
		t.Fatal(err)
	}
	existing := filepath.Join(root, "existing")
	if err := os.WriteFile(existing, []byte("keep"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := (FileActions{}).Move(context.Background(), source, existing); err == nil {
		t.Fatal("Move() accepted an existing destination")
	}
	if err := (FileActions{}).Move(context.Background(), source, filepath.Join(source, "inside")); err == nil {
		t.Fatal("Move() accepted a destination inside the source tree")
	}
	if err := (FileActions{}).Move(context.Background(), filepath.Join(root, "missing"), filepath.Join(root, "dest")); err == nil {
		t.Fatal("Move() accepted a missing source")
	}
}
