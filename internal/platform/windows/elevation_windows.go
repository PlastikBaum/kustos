//go:build windows

package windows

import "golang.org/x/sys/windows"

// IsElevated reports whether the current process token is elevated. Kustos
// never silently elevates itself; a plan that requires elevation is rejected
// unless the host was explicitly started elevated.
func IsElevated() bool {
	return windows.GetCurrentProcessToken().IsElevated()
}
