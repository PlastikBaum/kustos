//go:build windows

package windows

import (
	"fmt"
	"path/filepath"
	"syscall"
	"unsafe"
)

var (
	kernel32               = syscall.NewLazyDLL("kernel32.dll")
	procGetLogicalDrives   = kernel32.NewProc("GetLogicalDrives")
	procGetDriveTypeW      = kernel32.NewProc("GetDriveTypeW")
	procGetDiskFreeSpaceEx = kernel32.NewProc("GetDiskFreeSpaceExW")
	procGetVolumeInfoW     = kernel32.NewProc("GetVolumeInformationW")
)

const (
	driveUnknown   = 0
	driveNoRootDir = 1
	driveRemovable = 2
	driveFixed     = 3
	driveRemote    = 4
	driveCDROM     = 5
	driveRAMDisk   = 6
)

// VolumeUsage describes storage capacity for one mounted Windows drive.
type VolumeUsage struct {
	MountPoint  string  `json:"mountPoint"`
	Label       string  `json:"label,omitempty"`
	FileSystem  string  `json:"fileSystem,omitempty"`
	DriveType   string  `json:"driveType"`
	TotalBytes  uint64  `json:"totalBytes"`
	UsedBytes   uint64  `json:"usedBytes"`
	FreeBytes   uint64  `json:"freeBytes"`
	UsedPercent float64 `json:"usedPercent"`
}

// ListVolumeUsage enumerates ready logical drives with capacity metrics.
func ListVolumeUsage() ([]VolumeUsage, error) {
	mask, _, err := procGetLogicalDrives.Call()
	if mask == 0 {
		return nil, fmt.Errorf("get logical drives: %w", err)
	}

	volumes := make([]VolumeUsage, 0, 8)
	for i := 0; i < 26; i++ {
		if mask&(1<<uint(i)) == 0 {
			continue
		}
		root := fmt.Sprintf("%c:\\", 'A'+i)
		rootPtr, ptrErr := syscall.UTF16PtrFromString(root)
		if ptrErr != nil {
			continue
		}
		driveTypeCode, _, _ := procGetDriveTypeW.Call(uintptr(unsafe.Pointer(rootPtr)))
		if driveTypeCode == driveUnknown || driveTypeCode == driveNoRootDir || driveTypeCode == driveCDROM {
			continue
		}

		var freeBytesAvailable, totalBytes, totalFreeBytes uint64
		ok, _, _ := procGetDiskFreeSpaceEx.Call(
			uintptr(unsafe.Pointer(rootPtr)),
			uintptr(unsafe.Pointer(&freeBytesAvailable)),
			uintptr(unsafe.Pointer(&totalBytes)),
			uintptr(unsafe.Pointer(&totalFreeBytes)),
		)
		if ok == 0 || totalBytes == 0 {
			continue
		}

		var labelBuf [261]uint16
		var fsBuf [261]uint16
		procGetVolumeInfoW.Call(
			uintptr(unsafe.Pointer(rootPtr)),
			uintptr(unsafe.Pointer(&labelBuf[0])),
			uintptr(len(labelBuf)),
			0, 0, 0,
			uintptr(unsafe.Pointer(&fsBuf[0])),
			uintptr(len(fsBuf)),
		)

		used := uint64(0)
		if totalBytes >= totalFreeBytes {
			used = totalBytes - totalFreeBytes
		}
		usedPct := (float64(used) / float64(totalBytes)) * 100

		volumes = append(volumes, VolumeUsage{
			MountPoint:  filepath.Clean(root),
			Label:       syscall.UTF16ToString(labelBuf[:]),
			FileSystem:  syscall.UTF16ToString(fsBuf[:]),
			DriveType:   driveTypeName(driveTypeCode),
			TotalBytes:  totalBytes,
			UsedBytes:   used,
			FreeBytes:   totalFreeBytes,
			UsedPercent: usedPct,
		})
	}
	return volumes, nil
}

func driveTypeName(code uintptr) string {
	switch code {
	case driveFixed:
		return "Fixed"
	case driveRemovable:
		return "Removable"
	case driveRemote:
		return "Network"
	case driveRAMDisk:
		return "RAM Disk"
	default:
		return "Other"
	}
}

// VolumeFreeBytes returns the currently available free bytes on the volume
// containing path.
func VolumeFreeBytes(path string) (uint64, error) {
	vol := filepath.VolumeName(filepath.Clean(path))
	if vol == "" {
		return 0, fmt.Errorf("path %q has no volume name", path)
	}
	root := vol + `\`
	rootPtr, err := syscall.UTF16PtrFromString(root)
	if err != nil {
		return 0, err
	}
	var freeBytesAvailable, totalBytes, totalFreeBytes uint64
	ok, _, callErr := procGetDiskFreeSpaceEx.Call(
		uintptr(unsafe.Pointer(rootPtr)),
		uintptr(unsafe.Pointer(&freeBytesAvailable)),
		uintptr(unsafe.Pointer(&totalBytes)),
		uintptr(unsafe.Pointer(&totalFreeBytes)),
	)
	if ok == 0 {
		return 0, fmt.Errorf("get disk free space for %s: %w", root, callErr)
	}
	return totalFreeBytes, nil
}
