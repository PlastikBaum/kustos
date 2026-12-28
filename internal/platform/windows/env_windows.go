//go:build windows

package windows

import (
	"os"
	"strings"

	"golang.org/x/sys/windows/registry"
)

// ReadUserEnvVar reads the live Windows user environment variable directly from
// HKCU\Environment (falling back to process os.Getenv), so changes made in an
// external PowerShell window are detected immediately on Refresh without restart.
func ReadUserEnvVar(name string) string {
	key, err := registry.OpenKey(registry.CURRENT_USER, `Environment`, registry.QUERY_VALUE)
	if err == nil {
		defer key.Close()
		if val, _, err := key.GetStringValue(name); err == nil && strings.TrimSpace(val) != "" {
			return strings.TrimSpace(val)
		}
	}
	return strings.TrimSpace(os.Getenv(name))
}
