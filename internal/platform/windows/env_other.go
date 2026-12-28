//go:build !windows

package windows

import (
	"os"
	"strings"
)

// ReadUserEnvVar reads the environment variable from the current process.
func ReadUserEnvVar(name string) string {
	return strings.TrimSpace(os.Getenv(name))
}
