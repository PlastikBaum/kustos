//go:build windows

package local

import (
	"context"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Process is the Windows running-process adapter used by plan preconditions.
type Process struct{}

// Running returns requested executable names that are currently running,
// matched case-insensitively. The result preserves the requested order.
func (Process) Running(ctx context.Context, names []string) ([]string, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if len(names) == 0 {
		return nil, nil
	}
	wanted := make(map[string]bool, len(names))
	for _, name := range names {
		wanted[strings.ToLower(name)] = true
	}

	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, err
	}
	defer windows.CloseHandle(snapshot)

	var entry windows.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))
	if err := windows.Process32First(snapshot, &entry); err != nil {
		return nil, err
	}
	running := make(map[string]bool)
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		name := windows.UTF16ToString(entry.ExeFile[:])
		if wanted[strings.ToLower(name)] {
			running[strings.ToLower(name)] = true
		}
		if err := windows.Process32Next(snapshot, &entry); err != nil {
			break
		}
	}

	result := make([]string, 0, len(running))
	for _, name := range names {
		if running[strings.ToLower(name)] {
			result = append(result, name)
		}
	}
	return result, nil
}
