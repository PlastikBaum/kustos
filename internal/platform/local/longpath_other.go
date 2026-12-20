//go:build !windows

package local

import "path/filepath"

func toExtendedPath(path string) string {
	return filepath.Clean(path)
}
