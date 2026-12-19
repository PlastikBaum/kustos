//go:build windows

package local

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	foDelete          = 0x0003
	fofSilent         = 0x0004
	fofNoConfirmation = 0x0010
	fofAllowUndo      = 0x0040
	fofNoErrorUI      = 0x0400
)

var (
	shell32             = windows.NewLazySystemDLL("shell32.dll")
	shFileOperationProc = shell32.NewProc("SHFileOperationW")
)

// shFileOperation mirrors the Windows SHFILEOPSTRUCTW layout.
type shFileOperation struct {
	hwnd                  windows.HWND
	wFunc                 uint32
	pFrom                 *uint16
	pTo                   *uint16
	fFlags                uint16
	fAnyOperationsAborted int32
	hNameMappings         uintptr
	lpszProgressTitle     *uint16
}

// Recycle sends source to the Windows Recycle Bin. It validates the source
// before invoking the shell and verifies that the source disappeared. Kustos
// cannot restore a recycle-bin item itself; Windows Explorer owns that action.
func (FileActions) Recycle(ctx context.Context, source string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	source = filepath.Clean(strings.TrimSpace(source))
	if source == "" {
		return errors.New("recycle requires a source path")
	}
	info, err := os.Lstat(source)
	if err != nil {
		return fmt.Errorf("stat recycle source: %w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 || isReparsePath(source, info.Mode()) {
		return fmt.Errorf("recycle source is a reparse point: %s", source)
	}
	if info.IsDir() && filepath.Dir(source) == source {
		return errors.New("recycle refuses a volume root")
	}

	// SHFileOperation expects a double-NUL-terminated list.
	from, err := windows.UTF16FromString(source)
	if err != nil {
		return fmt.Errorf("encode recycle path: %w", err)
	}
	from = append(from, 0)
	operation := shFileOperation{
		wFunc:  foDelete,
		pFrom:  &from[0],
		fFlags: fofAllowUndo | fofSilent | fofNoConfirmation | fofNoErrorUI,
	}
	result, _, _ := shFileOperationProc.Call(uintptr(unsafe.Pointer(&operation)))
	if result != 0 {
		return fmt.Errorf("recycle %s: SHFileOperation failed with code %d", source, result)
	}
	if operation.fAnyOperationsAborted != 0 {
		return fmt.Errorf("recycle %s: operation was aborted", source)
	}
	if _, err := os.Lstat(source); err == nil {
		return fmt.Errorf("recycle %s: source still exists after shell operation", source)
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("recycle %s: verify source removal: %w", source, err)
	}
	return nil
}
