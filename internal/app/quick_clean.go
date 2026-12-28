package app

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"kustos/internal/domain"
	"kustos/internal/engine/protect"
	windowsplatform "kustos/internal/platform/windows"
)

// SystemGiant describes a large Windows system file or folder on Drive C
// (such as pagefile.sys or hiberfil.sys) that commonly explains missing space.
type SystemGiant struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Path     string `json:"path"`
	Bytes    int64  `json:"bytes"`
	Kind     string `json:"kind"` // "virtual-memory" | "hibernation" | "windows-update" | "previous-os"
	Guidance string `json:"guidance"`
}

// QuickCleanResult reports the outcome of a direct Safe-cache clean or
// duplicate-file quarantine action.
type QuickCleanResult struct {
	Cleaned      int      `json:"cleaned"`
	Failed       int      `json:"failed"`
	Bytes        int64    `json:"bytes"`
	Mode         string   `json:"mode"` // "direct" | "quarantine"
	CleanedPaths []string `json:"cleanedPaths,omitempty"`
	Errors       []string `json:"errors,omitempty"`
}

// SystemGiants inspects well-known Drive C system space consumers (virtual
// memory pagefile.sys, hiberfil.sys, swapfile.sys, Windows Update cache, and
// Windows.old) read-only so users understand why Drive C shrinks.
func (s *Service) SystemGiants() []SystemGiant {
	out := make([]SystemGiant, 0, 5)

	addFile := func(id, name, path, kind, guidance string) {
		info, err := os.Stat(path)
		if err != nil || info.IsDir() || info.Size() <= 0 {
			return
		}
		out = append(out, SystemGiant{
			ID:       id,
			Name:     name,
			Path:     path,
			Bytes:    info.Size(),
			Kind:     kind,
			Guidance: guidance,
		})
	}

	addFile(
		"giant.pagefile",
		"Virtual memory (pagefile.sys)",
		`C:\pagefile.sys`,
		"virtual-memory",
		"Managed by Windows. Move it to D:/E: via System Properties → Advanced → Performance → Virtual Memory.",
	)
	addFile(
		"giant.hiberfil",
		"Hibernation file (hiberfil.sys)",
		`C:\hiberfil.sys`,
		"hibernation",
		"If you do not use Hibernate, run `powercfg /h off` in an elevated PowerShell to reclaim this space immediately.",
	)
	addFile(
		"giant.swapfile",
		"UWP swap file (swapfile.sys)",
		`C:\swapfile.sys`,
		"virtual-memory",
		"Windows Store app swap file; managed alongside pagefile.sys.",
	)

	ctx, cancel := context.WithTimeout(context.Background(), relocationTimeout)
	defer cancel()
	for _, spec := range []struct {
		id, name, path, kind, guidance string
	}{
		{
			id:       "giant.wu-download",
			name:     "Windows Update download cache",
			path:     `C:\Windows\SoftwareDistribution\Download`,
			kind:     "windows-update",
			guidance: "Downloaded update installers; safe to clean via Windows Disk Cleanup or after updates finish.",
		},
		{
			id:       "giant.windows-old",
			name:     "Previous Windows installation (Windows.old)",
			path:     `C:\Windows.old`,
			kind:     "previous-os",
			guidance: "Kept for 10 days after a Windows feature upgrade so you can roll back; remove via Windows Storage Sense.",
		},
	} {
		info, err := os.Stat(spec.path)
		if err != nil || !info.IsDir() {
			continue
		}
		bytes, _ := measureDirBounded(ctx, spec.path, relocationMaxFiles)
		if bytes > 0 {
			out = append(out, SystemGiant{
				ID:       spec.id,
				Name:     spec.name,
				Path:     spec.path,
				Bytes:    bytes,
				Kind:     spec.kind,
				Guidance: spec.guidance,
			})
		}
	}
	return out
}

// OpenPowerShell opens an interactive Windows PowerShell window in dir without
// auto-executing any command.
func (s *Service) OpenPowerShell(dir string) error {
	return windowsplatform.OpenPowerShell(dir)
}

// QuickCleanSafeCandidates cleans strictly verified Safe candidates from an
// existing scan. When directDelete is true (Everyday Mode Direct Free), Safe
// caches are removed immediately so Windows 'This PC' reflects the freed space
// straight away; otherwise they are moved to Kustos Quarantine.
func (s *Service) QuickCleanSafeCandidates(ctx context.Context, scanID string, candidateIDs []string, directDelete bool) (QuickCleanResult, error) {
	if strings.TrimSpace(scanID) == "" || len(candidateIDs) == 0 {
		return QuickCleanResult{}, errors.New("select at least one safe item to clean")
	}
	snapshot, err := s.scans.Snapshot(scanID)
	if err != nil {
		return QuickCleanResult{}, err
	}
	byID := make(map[string]domain.Candidate, len(snapshot.Candidates))
	for _, c := range snapshot.Candidates {
		byID[c.ID] = c
	}

	policy := protect.Default()
	targets := make([]domain.Candidate, 0, len(candidateIDs))
	for _, id := range candidateIDs {
		c, ok := byID[id]
		if !ok {
			continue
		}
		// Never allow Caution, Dangerous, or Protected items through low-friction quick-clean.
		if c.Risk != domain.RiskSafe {
			continue
		}
		if policy.IsProtected(c.Path) {
			continue
		}
		targets = append(targets, c)
	}
	if len(targets) == 0 {
		return QuickCleanResult{}, errors.New("no eligible safe items found to clean")
	}

	res := QuickCleanResult{Mode: "quarantine"}
	if directDelete {
		res.Mode = "direct"
	}

	qDir := ""
	if !directDelete {
		root := ""
		if s.settingsStore != nil {
			root = filepath.Join(s.settingsStore.Dir(), "quarantine")
		}
		if root == "" {
			return res, errors.New("quarantine directory is not configured")
		}
		qDir = filepath.Join(root, "quick_"+shortRandomID())
		if err := os.MkdirAll(qDir, 0o700); err != nil {
			return res, fmt.Errorf("prepare quarantine folder: %w", err)
		}
	}

	cleanedIDs := make([]string, 0, len(targets))
	for _, c := range targets {
		if err := ctx.Err(); err != nil {
			if len(cleanedIDs) > 0 {
				s.scans.RemoveCandidates(scanID, cleanedIDs)
			}
			return res, err
		}
		if _, statErr := os.Lstat(c.Path); errors.Is(statErr, os.ErrNotExist) {
			// Path was already removed earlier; drop from snapshot without double-counting.
			cleanedIDs = append(cleanedIDs, c.ID)
			continue
		}
		if directDelete {
			if err := os.RemoveAll(c.Path); err != nil {
				res.Failed++
				if len(res.Errors) < 10 {
					res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", c.Path, err))
				}
				continue
			}
			res.Cleaned++
			res.Bytes += c.Size
			cleanedIDs = append(cleanedIDs, c.ID)
			res.CleanedPaths = append(res.CleanedPaths, c.Path)
		} else {
			dest := filepath.Join(qDir, c.ID+"_"+filepath.Base(c.Path))
			if err := movePathSafe(c.Path, dest); err != nil {
				res.Failed++
				if len(res.Errors) < 10 {
					res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", c.Path, err))
				}
				continue
			}
			res.Cleaned++
			res.Bytes += c.Size
			cleanedIDs = append(cleanedIDs, c.ID)
			res.CleanedPaths = append(res.CleanedPaths, c.Path)
		}
	}

	if len(cleanedIDs) > 0 {
		s.scans.RemoveCandidates(scanID, cleanedIDs)
	}
	if res.Cleaned > 0 {
		s.InvalidateDiskAnalysisCache()
	}
	return res, nil
}

// QuarantineDuplicatePaths safely moves user-selected duplicate files into a
// timestamped folder inside Kustos Quarantine so space is reclaimed safely.
func (s *Service) QuarantineDuplicatePaths(ctx context.Context, paths []string) (QuickCleanResult, error) {
	if len(paths) == 0 {
		return QuickCleanResult{}, errors.New("select at least one duplicate file")
	}
	root := ""
	if s.settingsStore != nil {
		root = filepath.Join(s.settingsStore.Dir(), "quarantine")
	}
	if root == "" {
		return QuickCleanResult{}, errors.New("quarantine directory is not configured")
	}
	policy := protect.Default()
	qDir := filepath.Join(root, "duplicates_"+shortRandomID())
	if err := os.MkdirAll(qDir, 0o700); err != nil {
		return QuickCleanResult{}, fmt.Errorf("prepare quarantine folder: %w", err)
	}

	res := QuickCleanResult{Mode: "quarantine"}
	seen := make(map[string]bool, len(paths))
	for i, raw := range paths {
		if err := ctx.Err(); err != nil {
			return res, err
		}
		cleaned := filepath.Clean(strings.TrimSpace(raw))
		if cleaned == "" || !filepath.IsAbs(cleaned) || seen[strings.ToLower(cleaned)] {
			continue
		}
		seen[strings.ToLower(cleaned)] = true
		if policy.IsProtected(cleaned) {
			res.Failed++
			if len(res.Errors) < 10 {
				res.Errors = append(res.Errors, fmt.Sprintf("%s: protected path", cleaned))
			}
			continue
		}
		info, err := os.Lstat(cleaned)
		if err != nil {
			res.Failed++
			if len(res.Errors) < 10 {
				res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", cleaned, err))
			}
			continue
		}
		if info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			res.Failed++
			continue
		}
		dest := filepath.Join(qDir, fmt.Sprintf("%03d_%s", i+1, filepath.Base(cleaned)))
		if err := movePathSafe(cleaned, dest); err != nil {
			res.Failed++
			if len(res.Errors) < 10 {
				res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", cleaned, err))
			}
			continue
		}
		res.Cleaned++
		res.Bytes += info.Size()
		res.CleanedPaths = append(res.CleanedPaths, cleaned)
	}

	if res.Cleaned > 0 {
		s.InvalidateDiskAnalysisCache()
	}
	return res, nil
}

func movePathSafe(src, dst string) error {
	if err := os.Rename(src, dst); err == nil {
		return nil
	}
	// Cross-volume fallback for regular files.
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		_ = in.Close()
		return err
	}
	_, copyErr := io.Copy(out, in)
	closeIn := in.Close()
	closeOut := out.Close()
	if copyErr != nil || closeIn != nil || closeOut != nil {
		_ = os.Remove(dst)
		if copyErr != nil {
			return copyErr
		}
		if closeOut != nil {
			return closeOut
		}
		return closeIn
	}
	return os.Remove(src)
}

func shortRandomID() string {
	var b [4]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}
