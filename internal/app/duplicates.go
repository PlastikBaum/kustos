package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// DuplicateScanRequest configures a read-only 3-stage duplicate scan.
type DuplicateScanRequest struct {
	RootPath  string `json:"rootPath"`
	MinBytes  int64  `json:"minBytes"`
	MaxGroups int    `json:"maxGroups"`
}

// DuplicateFile describes one file inside an identical-content group.
type DuplicateFile struct {
	Path    string    `json:"path"`
	Size    int64     `json:"size"`
	ModTime time.Time `json:"modTime"`
}

// DuplicateGroup represents two or more files with identical SHA-256 content.
type DuplicateGroup struct {
	Hash             string          `json:"hash"`
	Size             int64           `json:"size"`
	ReclaimableBytes int64           `json:"reclaimableBytes"`
	Files            []DuplicateFile `json:"files"`
}

// DuplicateScanResult summarises a completed read-only duplicate scan.
type DuplicateScanResult struct {
	RootPath         string           `json:"rootPath"`
	ScannedFiles     int              `json:"scannedFiles"`
	DuplicateGroups  int              `json:"duplicateGroups"`
	DuplicateFiles   int              `json:"duplicateFiles"`
	ReclaimableBytes int64            `json:"reclaimableBytes"`
	DurationMs       int64            `json:"durationMs"`
	Groups           []DuplicateGroup `json:"groups"`
}

// CancelDuplicateScan requests cancellation of an active duplicate file scan.
func (s *Service) CancelDuplicateScan() {
	if s.cancels != nil {
		s.cancels.Cancel("duplicates")
	}
}

// FindDuplicates performs a fast, read-only 3-stage duplicate file search:
// Stage 1: exact byte size grouping (>= MinBytes)
// Stage 2: 64 KB partial SHA-256 (head 32 KB + tail 32 KB) across 8 workers
// Stage 3: full SHA-256 only for partial-hash collisions
func (s *Service) FindDuplicates(req DuplicateScanRequest) (DuplicateScanResult, error) {
	root := strings.TrimSpace(req.RootPath)
	if root == "" {
		return DuplicateScanResult{}, errors.New("root path is required")
	}
	minBytes := req.MinBytes
	if minBytes <= 0 {
		minBytes = 1 << 20 // 1 MiB default
	}
	maxGroups := req.MaxGroups
	if maxGroups <= 0 || maxGroups > 200 {
		maxGroups = 100
	}

	started := time.Now()
	ctx := context.Background()
	if s.cancels != nil {
		var cleanup func()
		ctx, cleanup = s.cancels.Register(ctx, "duplicates")
		defer cleanup()
	}

	// Stage 1: walk & group by exact file size.
	bySize := make(map[int64][]DuplicateFile)
	scannedFiles := 0
	skipDirs := map[string]bool{
		"$recycle.bin":              true,
		"system volume information": true,
		"windows":                   true,
		"winsxs":                    true,
		".git":                      true,
	}

	_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if d.Type()&os.ModeSymlink != 0 {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			if path != root && skipDirs[strings.ToLower(d.Name())] {
				return filepath.SkipDir
			}
			return nil
		}
		info, statErr := d.Info()
		if statErr != nil || !info.Mode().IsRegular() {
			return nil
		}
		scannedFiles++
		if info.Size() < minBytes {
			return nil
		}
		bySize[info.Size()] = append(bySize[info.Size()], DuplicateFile{
			Path:    path,
			Size:    info.Size(),
			ModTime: info.ModTime().UTC(),
		})
		return nil
	})

	// Collect candidate files from size buckets with >= 2 files.
	var stage2Candidates []DuplicateFile
	for _, list := range bySize {
		if len(list) >= 2 {
			stage2Candidates = append(stage2Candidates, list...)
		}
	}

	// Stage 2: partial 64 KB hash (32 KB head + 32 KB tail).
	partialHashes := hashFilesParallel(ctx, stage2Candidates, true)
	byPartial := make(map[string][]DuplicateFile)
	for i, h := range partialHashes {
		if h == "" {
			continue
		}
		key := h
		byPartial[key] = append(byPartial[key], stage2Candidates[i])
	}

	var stage3Candidates []DuplicateFile
	for _, list := range byPartial {
		if len(list) >= 2 {
			stage3Candidates = append(stage3Candidates, list...)
		}
	}

	// Stage 3: full SHA-256 only on partial-hash collisions.
	fullHashes := hashFilesParallel(ctx, stage3Candidates, false)
	byFull := make(map[string][]DuplicateFile)
	for i, h := range fullHashes {
		if h == "" {
			continue
		}
		byFull[h] = append(byFull[h], stage3Candidates[i])
	}

	groups := make([]DuplicateGroup, 0)
	var totalReclaimable int64
	totalDupFiles := 0
	for h, files := range byFull {
		if len(files) < 2 {
			continue
		}
		sort.Slice(files, func(i, j int) bool {
			if !files[i].ModTime.Equal(files[j].ModTime) {
				return files[i].ModTime.After(files[j].ModTime)
			}
			return len(files[i].Path) < len(files[j].Path)
		})
		reclaimable := int64(len(files)-1) * files[0].Size
		totalReclaimable += reclaimable
		totalDupFiles += len(files)
		groups = append(groups, DuplicateGroup{
			Hash:             h,
			Size:             files[0].Size,
			ReclaimableBytes: reclaimable,
			Files:            files,
		})
	}

	sort.Slice(groups, func(i, j int) bool {
		if groups[i].ReclaimableBytes != groups[j].ReclaimableBytes {
			return groups[i].ReclaimableBytes > groups[j].ReclaimableBytes
		}
		return groups[i].Hash < groups[j].Hash
	})

	totalGroups := len(groups)
	if len(groups) > maxGroups {
		groups = groups[:maxGroups]
	}

	return DuplicateScanResult{
		RootPath:         root,
		ScannedFiles:     scannedFiles,
		DuplicateGroups:  totalGroups,
		DuplicateFiles:   totalDupFiles,
		ReclaimableBytes: totalReclaimable,
		DurationMs:       time.Since(started).Milliseconds(),
		Groups:           groups,
	}, nil
}

func hashFilesParallel(ctx context.Context, files []DuplicateFile, partial bool) []string {
	results := make([]string, len(files))
	if len(files) == 0 {
		return results
	}
	workers := 8
	if len(files) < workers {
		workers = len(files)
	}
	jobs := make(chan int, len(files))
	for i := range files {
		jobs <- i
	}
	close(jobs)
	var wg sync.WaitGroup
	wg.Add(workers)
	for w := 0; w < workers; w++ {
		go func() {
			defer wg.Done()
			buf := make([]byte, 32*1024)
			for idx := range jobs {
				if ctx.Err() != nil {
					return
				}
				h, err := hashOneFile(files[idx].Path, files[idx].Size, partial, buf)
				if err == nil {
					results[idx] = h
				}
			}
		}()
	}
	wg.Wait()
	return results
}

func hashOneFile(path string, size int64, partial bool, buf []byte) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()

	h := sha256.New()
	if partial && size > 64*1024 {
		n, err := io.ReadFull(f, buf)
		if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
			return "", err
		}
		h.Write(buf[:n])
		if _, err := f.Seek(-int64(len(buf)), io.SeekEnd); err == nil {
			n2, err2 := io.ReadFull(f, buf)
			if err2 == nil || errors.Is(err2, io.ErrUnexpectedEOF) {
				h.Write(buf[:n2])
			}
		}
		return hex.EncodeToString(h.Sum(nil)), nil
	}
	if _, err := io.CopyBuffer(h, f, buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
