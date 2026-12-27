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

// OpenPowerShell opens a fresh interactive Windows PowerShell window without
// auto-executing any command so the user stays in full control.
func OpenPowerShell(dir string) error {
	cmd := exec.Command("cmd.exe", "/C", "start", "powershell.exe", "-NoExit")
	cleaned := filepath.Clean(strings.TrimSpace(dir))
	if cleaned != "" && cleaned != "." && filepath.IsAbs(cleaned) {
		cmd.Dir = cleaned
	}
	return cmd.Start()
}
