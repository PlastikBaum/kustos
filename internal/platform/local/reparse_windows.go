//go:build windows

package local

import (
	"io/fs"

	"golang.org/x/sys/windows"
)

// isReparsePath checks the Windows file attributes because junctions and some
// other reparse points are not represented as ModeSymlink by DirEntry.Type.
func isReparsePath(path string, mode fs.FileMode) bool {
	if mode&fs.ModeSymlink != 0 {
		return true
	}
	name, err := windows.UTF16PtrFromString(toExtendedPath(path))
	if err != nil {
		return false
	}
	attributes, err := windows.GetFileAttributes(name)
	if err != nil {
		return false
	}
	return attributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0
}
