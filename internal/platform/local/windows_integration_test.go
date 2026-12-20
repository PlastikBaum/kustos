//go:build windows

package local

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestToExtendedPath(t *testing.T) {
	short := `C:\Users\alice\temp.txt`
	if got := toExtendedPath(short); got != short {
		t.Fatalf("short path modified: got %q, want %q", got, short)
	}

	long := `C:\` + strings.Repeat("segment\\", 35) + "file.txt"
	got := toExtendedPath(long)
	if !strings.HasPrefix(got, `\\?\C:\`) {
		t.Fatalf("expected \\\\?\\ prefix for long path, got %q", got)
	}
	if again := toExtendedPath(got); again != got {
		t.Fatalf("already-prefixed path should remain unchanged: got %q", again)
	}

	longUNC := `\\server\share\` + strings.Repeat("dir\\", 65) + "file.txt"
	gotUNC := toExtendedPath(longUNC)
	if !strings.HasPrefix(gotUNC, `\\?\UNC\server\share\`) {
		t.Fatalf("expected \\\\?\\UNC\\ prefix for long UNC path, got %q", gotUNC)
	}
}

func TestWindowsProcessDetectionFindsCurrentProcess(t *testing.T) {
	exeName := filepath.Base(os.Args[0])
	missing := "kustos_definitely_not_running_99999.exe"

	found, err := (Process{}).Running(context.Background(), []string{missing, exeName})
	if err != nil {
		t.Fatalf("Process.Running failed: %v", err)
	}
	if len(found) != 1 || !strings.EqualFold(found[0], exeName) {
		t.Fatalf("expected [%s], got %v", exeName, found)
	}
}

func TestWindowsJunctionRejectedByWalkAndActions(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "real-dir")
	junction := filepath.Join(root, "junction-dir")
	if err := os.MkdirAll(target, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "secret.txt"), []byte("keep"), 0o644); err != nil {
		t.Fatal(err)
	}

	cmd := exec.Command("cmd", "/C", "mklink", "/J", junction, target)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Skipf("mklink /J unavailable in test environment: %v (%s)", err, string(output))
	}

	info, err := os.Lstat(junction)
	if err != nil {
		t.Fatal(err)
	}
	if !isReparsePath(junction, info.Mode()) {
		t.Fatalf("expected %s to be detected as a reparse point", junction)
	}

	actions := FileActions{}
	if err := actions.Move(context.Background(), junction, filepath.Join(root, "dest")); err == nil {
		t.Fatal("expected Move to reject NTFS junction")
	}
	if err := actions.PermanentDelete(context.Background(), junction); err == nil {
		t.Fatal("expected PermanentDelete to reject NTFS junction")
	}
}
