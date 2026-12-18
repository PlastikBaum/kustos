//go:build !windows

package local

import "io/fs"

func isReparsePath(_ string, mode fs.FileMode) bool {
	return mode&fs.ModeSymlink != 0
}
