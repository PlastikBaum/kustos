//go:build !windows

package windows

import "errors"

// OpenFolder is only supported on Windows.
func OpenFolder(string) error {
	return errors.New("opening folders in Explorer is only supported on Windows")
}

// RevealPath is only supported on Windows.
func RevealPath(string) error {
	return errors.New("revealing paths in Explorer is only supported on Windows")
}

// OpenPowerShell is only supported on Windows.
func OpenPowerShell(string) error {
	return errors.New("opening PowerShell is only supported on Windows")
}
