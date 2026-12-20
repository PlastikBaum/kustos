//go:build windows

package local

import (
	"path/filepath"
	"strings"
)

// toExtendedPath adds the Win32 extended-length prefix (\\?\) to absolute
// Windows paths approaching or exceeding MAX_PATH (260 chars).
func toExtendedPath(path string) string {
	cleaned := filepath.Clean(path)
	if len(cleaned) < 240 {
		return cleaned
	}
	if strings.HasPrefix(cleaned, `\\?\`) || strings.HasPrefix(cleaned, `\\.\`) {
		return cleaned
	}
	if strings.HasPrefix(cleaned, `\\`) {
		return `\\?\UNC\` + strings.TrimPrefix(cleaned, `\\`)
	}
	if filepath.IsAbs(cleaned) {
		return `\\?\` + cleaned
	}
	return cleaned
}
