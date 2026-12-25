package app

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	windowsplatform "kustos/internal/platform/windows"
)

const (
	diskCacheVersion     = 1
	diskCacheSoftTTL     = 12 * time.Hour
	diskCacheHardTTL     = 48 * time.Hour
	diskCacheDriftBytes  = int64(1 << 30) // 1 GiB
	diskCacheDriftRatio  = 0.02           // 2%
	diskCacheDirRel      = "cache"
)

type diskAnalysisCacheRecord struct {
	Version    int          `json:"version"`
	MountPoint string       `json:"mountPoint"`
	UsedBytes  int64        `json:"usedBytes"`
	TotalBytes int64        `json:"totalBytes"`
	AnalysedAt time.Time    `json:"analysedAt"`
	Analysis   DiskAnalysis `json:"analysis"`
}

// CachedDiskAnalysis describes a persisted drive breakdown and its freshness.
type CachedDiskAnalysis struct {
	Found       bool         `json:"found"`
	Stale       bool         `json:"stale"`
	StaleReason string       `json:"staleReason,omitempty"` // "age" | "drift"
	AnalysedAt  time.Time    `json:"analysedAt,omitempty"`
	Analysis    DiskAnalysis `json:"analysis"`
}

func isVolumeRootPath(cleaned string) bool {
	vol := filepath.VolumeName(cleaned)
	if vol == "" {
		return false
	}
	return strings.EqualFold(cleaned, vol+string(os.PathSeparator))
}

func diskCacheRelPath(mountPoint string) string {
	vol := strings.ToUpper(strings.TrimSuffix(filepath.VolumeName(filepath.Clean(mountPoint)), ":"))
	if vol == "" {
		return ""
	}
	return fmt.Sprintf("%s/disk_%s.json", diskCacheDirRel, vol)
}

func currentVolumeUsage(mountPoint string) (usedBytes, totalBytes int64, ok bool) {
	volumes, err := windowsplatform.ListVolumeUsage()
	if err != nil {
		return 0, 0, false
	}
	target := strings.ToUpper(filepath.Clean(mountPoint))
	for _, v := range volumes {
		if strings.ToUpper(filepath.Clean(v.MountPoint)) == target {
			return int64(v.UsedBytes), int64(v.TotalBytes), true
		}
	}
	return 0, 0, false
}

func (s *Service) saveDiskAnalysisCache(mountPoint string, analysis DiskAnalysis) {
	if s.settingsStore == nil || !isVolumeRootPath(mountPoint) {
		return
	}
	rel := diskCacheRelPath(mountPoint)
	if rel == "" {
		return
	}
	used, total, _ := currentVolumeUsage(mountPoint)
	_ = s.settingsStore.WriteJSON(rel, diskAnalysisCacheRecord{
		Version:    diskCacheVersion,
		MountPoint: mountPoint,
		UsedBytes:  used,
		TotalBytes: total,
		AnalysedAt: time.Now().UTC(),
		Analysis:   analysis,
	})
}

// GetCachedVolumeAnalysis returns a persisted root-drive analysis if present
// and within the 48-hour hard TTL, flagging it as stale after 12 hours or when
// drive usage drifts by >= 1 GiB (or >= 2%).
func (s *Service) GetCachedVolumeAnalysis(mountPoint string) (CachedDiskAnalysis, error) {
	if s.settingsStore == nil {
		return CachedDiskAnalysis{Found: false}, nil
	}
	cleaned := filepath.Clean(strings.TrimSpace(mountPoint))
	if len(cleaned) == 2 && cleaned[1] == ':' {
		cleaned += string(os.PathSeparator)
	}
	if !isVolumeRootPath(cleaned) {
		return CachedDiskAnalysis{Found: false}, nil
	}
	rel := diskCacheRelPath(cleaned)
	if rel == "" {
		return CachedDiskAnalysis{Found: false}, nil
	}
	var rec diskAnalysisCacheRecord
	found, err := s.settingsStore.ReadJSON(rel, &rec)
	if err != nil || !found || rec.Version != diskCacheVersion {
		return CachedDiskAnalysis{Found: false}, nil
	}
	age := time.Since(rec.AnalysedAt)
	if age > diskCacheHardTTL {
		_ = os.Remove(filepath.Join(s.settingsStore.Dir(), filepath.FromSlash(rel)))
		return CachedDiskAnalysis{Found: false}, nil
	}

	stale := false
	reason := ""
	if age > diskCacheSoftTTL {
		stale = true
		reason = "age"
	} else if rec.UsedBytes > 0 {
		if curUsed, curTotal, ok := currentVolumeUsage(cleaned); ok {
			diff := curUsed - rec.UsedBytes
			if diff < 0 {
				diff = -diff
			}
			ratio := float64(0)
			if curTotal > 0 {
				ratio = float64(diff) / float64(curTotal)
			}
			if diff >= diskCacheDriftBytes || ratio >= diskCacheDriftRatio {
				stale = true
				reason = "drift"
			}
		}
	}

	return CachedDiskAnalysis{
		Found:       true,
		Stale:       stale,
		StaleReason: reason,
		AnalysedAt:  rec.AnalysedAt,
		Analysis:    rec.Analysis,
	}, nil
}

// InvalidateDiskAnalysisCache deletes cached drive analyses immediately after
// any Kustos cleanup, restore, or quarantine purge so stale pre-cleanup
// numbers are never shown to the user.
func (s *Service) InvalidateDiskAnalysisCache(paths ...string) {
	if s.settingsStore == nil {
		return
	}
	cacheDir := filepath.Join(s.settingsStore.Dir(), diskCacheDirRel)
	if len(paths) == 0 {
		entries, err := os.ReadDir(cacheDir)
		if err != nil {
			return
		}
		for _, entry := range entries {
			if !entry.IsDir() && strings.HasPrefix(entry.Name(), "disk_") && strings.HasSuffix(entry.Name(), ".json") {
				_ = os.Remove(filepath.Join(cacheDir, entry.Name()))
			}
		}
		return
	}
	seen := make(map[string]bool)
	for _, p := range paths {
		rel := diskCacheRelPath(p)
		if rel == "" || seen[rel] {
			continue
		}
		seen[rel] = true
		_ = os.Remove(filepath.Join(s.settingsStore.Dir(), filepath.FromSlash(rel)))
	}
}
