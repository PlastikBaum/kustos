//go:build !windows

package local

import "context"

// Process is the portable fallback process adapter. It cannot inspect native
// process lists in this foundation cut and returns no running apps.
type Process struct{}

// Running returns no running apps on non-Windows platforms.
func (Process) Running(_ context.Context, _ []string) ([]string, error) {
	return nil, nil
}
