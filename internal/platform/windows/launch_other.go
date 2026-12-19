//go:build !windows

package windows

import "errors"

// LaunchSelfElevated is only available on Windows.
func LaunchSelfElevated(string, string) error {
	return errors.New("elevated launch is only supported on Windows")
}
