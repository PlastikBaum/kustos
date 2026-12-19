//go:build windows

package windows

import (
	"errors"
	"fmt"
	"os"

	"golang.org/x/sys/windows"
)

// LaunchSelfElevated asks Windows to run the current executable elevated with
// exactly one marker and one job ID argument. It never launches arbitrary
// commands. The UAC prompt is mandatory; cancellation is reported by the Shell.
func LaunchSelfElevated(marker, jobID string) error {
	if marker == "" || jobID == "" {
		return errors.New("elevated launch requires a marker and job id")
	}
	exe, err := os.Executable()
	if err != nil {
		return fmt.Errorf("resolve executable: %w", err)
	}
	verb, err := windows.UTF16PtrFromString("runas")
	if err != nil {
		return err
	}
	file, err := windows.UTF16PtrFromString(exe)
	if err != nil {
		return err
	}
	args, err := windows.UTF16PtrFromString(marker + " " + jobID)
	if err != nil {
		return err
	}
	if err := windows.ShellExecute(0, verb, file, args, nil, windows.SW_SHOWNORMAL); err != nil {
		return fmt.Errorf("request elevated helper: %w", err)
	}
	return nil
}
