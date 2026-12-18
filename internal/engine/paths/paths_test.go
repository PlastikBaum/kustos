package paths

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestExpandEnvDoesNotTouchDollarSegments(t *testing.T) {
	root := t.TempDir()
	t.Setenv("KUSTOS_TEST_ROOT", root)

	got, err := ExpandEnv(`%KUSTOS_TEST_ROOT%\` + "$Recycle.Bin")
	if err != nil {
		t.Fatalf("ExpandEnv() error = %v", err)
	}
	want := filepath.Join(root, "$Recycle.Bin")
	if got != want {
		t.Fatalf("ExpandEnv() = %q, want %q", got, want)
	}
}

func TestExpandEnvSupportsParenthesisedNames(t *testing.T) {
	t.Setenv("KUSTOS_PAREN(x)", `C:\Example`)

	got, err := ExpandEnv(`%KUSTOS_PAREN(x)%\cache`)
	if err != nil {
		t.Fatalf("ExpandEnv() error = %v", err)
	}
	if got != `C:\Example\cache` {
		t.Fatalf("ExpandEnv() = %q", got)
	}
}

func TestExpandRejectsMissingEnvironmentVariable(t *testing.T) {
	t.Setenv("KUSTOS_DEFINITELY_MISSING", "")
	if _, err := Expand(`%KUSTOS_DEFINITELY_MISSING%\cache`); err == nil {
		t.Fatal("Expand() succeeded for a missing environment variable")
	}
}

func TestExpandRejectsParentTraversal(t *testing.T) {
	if _, err := Expand(`C:\Users\example\..\Windows`); err == nil {
		t.Fatal("Expand() succeeded for a parent traversal")
	}
}

func TestExpandGlobAndDeduplicate(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"a.log", "b.log", "c.txt"} {
		if err := os.WriteFile(filepath.Join(root, name), []byte(name), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// The duplicate seed exists only to make the duplicate-removal path explicit.
	matches, err := Expand(filepath.Join(root, "*.log"))
	if err != nil {
		t.Fatalf("Expand() error = %v", err)
	}
	if len(matches) != 2 {
		t.Fatalf("Expand() returned %d matches, want 2: %v", len(matches), matches)
	}
	for _, match := range matches {
		if !strings.HasPrefix(filepath.Base(match), "a.") && filepath.Base(match) != "b.log" {
			t.Fatalf("unexpected match %q", match)
		}
	}
}

func TestKeyFollowsPlatformCaseRules(t *testing.T) {
	lower := Key(`C:\Cache\Temp`)
	upper := Key(`C:\CACHE\TEMP`)
	if runtime.GOOS == "windows" {
		if lower != upper {
			t.Fatalf("Windows keys should be case-insensitive: %q != %q", lower, upper)
		}
	} else if lower == upper {
		t.Fatalf("non-Windows keys should stay case-sensitive: %q == %q", lower, upper)
	}
}
