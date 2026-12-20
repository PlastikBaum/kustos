package kernel

import (
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strings"
	"testing"
)

// TestArchitectureImportBoundaries enforces the inward-only dependency rules of
// the Atomic Operations Kernel across the Go workspace so lower layers never
// accidentally couple to domain logic, platform adapters, or the Wails host.
func TestArchitectureImportBoundaries(t *testing.T) {
	repoRoot, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatalf("resolve repo root: %v", err)
	}

	rules := []struct {
		dir       string
		forbidden []string
	}{
		{
			dir: "internal/kernel",
			forbidden: []string{
				"kustos/internal/app",
				"kustos/internal/domain",
				"kustos/internal/engine",
				"kustos/internal/platform",
				"kustos/presets",
				"github.com/wailsapp/wails",
			},
		},
		{
			dir: "internal/domain",
			forbidden: []string{
				"kustos/internal/app",
				"kustos/internal/engine",
				"kustos/internal/platform",
				"kustos/internal/store",
				"github.com/wailsapp/wails",
			},
		},
		{
			dir: "internal/engine",
			forbidden: []string{
				"kustos/internal/app",
				"kustos/internal/platform/local",
				"kustos/internal/platform/windows",
				"github.com/wailsapp/wails",
			},
		},
		{
			dir: "internal/app",
			forbidden: []string{
				"github.com/wailsapp/wails",
			},
		},
	}

	fset := token.NewFileSet()
	for _, rule := range rules {
		targetDir := filepath.Join(repoRoot, filepath.FromSlash(rule.dir))
		err := filepath.WalkDir(targetDir, func(path string, d fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
				return nil
			}
			file, parseErr := parser.ParseFile(fset, path, nil, parser.ImportsOnly)
			if parseErr != nil {
				return parseErr
			}
			for _, imp := range file.Imports {
				impPath := strings.Trim(imp.Path.Value, `"`)
				for _, bad := range rule.forbidden {
					if impPath == bad || strings.HasPrefix(impPath, bad+"/") {
						rel, _ := filepath.Rel(repoRoot, path)
						t.Errorf("architecture boundary violation: %s imports forbidden package %q", filepath.ToSlash(rel), impPath)
					}
				}
			}
			return nil
		})
		if err != nil {
			t.Fatalf("walk %s: %v", rule.dir, err)
		}
	}
}
