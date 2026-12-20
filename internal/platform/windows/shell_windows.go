//go:build windows

package windows

import (
	"errors"
	"os/exec"
	"path/filepath"
	"strings"
)

// OpenFolder opens a local directory in Windows Explorer.
func OpenFolder(path string) error {
	cleaned := filepath.Clean(strings.TrimSpace(path))
	if cleaned == "" || cleaned == "." || !filepath.IsAbs(cleaned) {
		return errors.New("an absolute folder path is required")
	}
	return exec.Command("explorer.exe", cleaned).Start()
}

// RevealPath opens Windows Explorer with the specified file or folder selected.
func RevealPath(path string) error {
	cleaned := filepath.Clean(strings.TrimSpace(path))
	if cleaned == "" || cleaned == "." || !filepath.IsAbs(cleaned) {
		return errors.New("an absolute path is required")
	}
	return exec.Command("explorer.exe", "/select,"+cleaned).Start()
}
