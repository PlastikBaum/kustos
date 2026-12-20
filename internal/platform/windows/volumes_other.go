//go:build !windows

package windows

// VolumeUsage describes storage capacity for one mounted volume.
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

// ListVolumeUsage is only implemented on Windows.
func ListVolumeUsage() ([]VolumeUsage, error) {
	return []VolumeUsage{}, nil
}

// VolumeFreeBytes is only implemented on Windows.
func VolumeFreeBytes(string) (uint64, error) {
	return 0, nil
}
