package app

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCollectRelocationSuggestionsDetectsHeavyCaches(t *testing.T) {
	root := t.TempDir()
	npmDir := filepath.Join(root, "npm-cache")
	smallDir := filepath.Join(root, "pip-cache")
	if err := os.MkdirAll(npmDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(smallDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(npmDir, "tarball.tgz"), make([]byte, 4096), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(smallDir, "tiny.whl"), make([]byte, 100), 0o644); err != nil {
		t.Fatal(err)
	}

	specs := []relocationSpec{
		{
			id:        "reloc.npm",
			name:      "npm cache",
			pathFn:    func() string { return npmDir },
			targetSub: `Caches\npm-cache`,
			envVar:    "NPM_CONFIG_CACHE",
			cmdFn:     func(target string) string { return `npm config set cache "` + target + `"` },
			rationale: "Move npm cache.",
		},
		{
			id:        "reloc.pip",
			name:      "pip cache",
			pathFn:    func() string { return smallDir },
			targetSub: `Caches\pip`,
			envVar:    "PIP_CACHE_DIR",
			cmdFn:     func(target string) string { return "set " + target },
			rationale: "Move pip cache.",
		},
	}

	t.Setenv("USERPROFILE", t.TempDir())
	t.Setenv("NPM_CONFIG_CACHE", "")
	suggestions, err := collectRelocationSuggestions(context.Background(), specs, "D:", 1024)
	if err != nil {
		t.Fatalf("collectRelocationSuggestions failed: %v", err)
	}
	if len(suggestions) != 1 {
		t.Fatalf("expected 1 suggestion above threshold, got %d: %+v", len(suggestions), suggestions)
	}
	if suggestions[0].ID != "reloc.npm" || suggestions[0].Bytes != 4096 {
		t.Fatalf("unexpected suggestion: %+v", suggestions[0])
	}
	if !strings.Contains(suggestions[0].Command, `D:\Caches\npm-cache`) {
		t.Fatalf("expected D: target in command, got %q", suggestions[0].Command)
	}
}
