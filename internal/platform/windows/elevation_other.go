//go:build !windows

package windows

// IsElevated reports false on non-Windows hosts.
func IsElevated() bool {
	return false
}
