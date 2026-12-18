package fake

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
)

// FileSystem is an in-memory filesystem for engine tests.
type FileSystem struct {
	Entries  []domain.FileEntry
	Warnings []string
}

// Walk returns entries at or below root in the order supplied.
func (f *FileSystem) Walk(ctx context.Context, root string, visit func(domain.FileEntry) error) (domain.WalkResult, error) {
	root = filepath.Clean(root)
	prefix := root + string(os.PathSeparator)
	var matches []domain.FileEntry
	for _, entry := range f.Entries {
		if err := ctx.Err(); err != nil {
			return domain.WalkResult{Warnings: f.Warnings}, err
		}
		cleaned := filepath.Clean(entry.Path)
		if cleaned == root || strings.HasPrefix(cleaned, prefix) {
			matches = append(matches, entry)
		}
	}
	sort.SliceStable(matches, func(i, j int) bool { return matches[i].Path < matches[j].Path })
	for _, entry := range matches {
		if err := ctx.Err(); err != nil {
			return domain.WalkResult{Warnings: f.Warnings}, err
		}
		if err := visit(entry); err != nil {
			return domain.WalkResult{Warnings: f.Warnings}, err
		}
	}
	return domain.WalkResult{Warnings: f.Warnings}, nil
}

// Stat returns the exact entry, if present.
func (f *FileSystem) Stat(ctx context.Context, path string) (domain.FileEntry, error) {
	if err := ctx.Err(); err != nil {
		return domain.FileEntry{}, err
	}
	cleaned := filepath.Clean(path)
	for _, entry := range f.Entries {
		if filepath.Clean(entry.Path) == cleaned {
			return entry, nil
		}
	}
	return domain.FileEntry{}, errors.New("not found: " + cleaned)
}

// Clock is a fixed-clock implementation for tests.
type Clock struct {
	NowTime time.Time
}

// Now returns the configured time.
func (c Clock) Now() time.Time {
	return c.NowTime
}

// Volumes is a fixed volume list for tests.
type Volumes struct {
	Items []engine.VolumeInfo
}

// List returns the configured volumes.
func (v Volumes) List(context.Context) ([]engine.VolumeInfo, error) {
	return v.Items, nil
}

// Processes is a fixed running-process set for tests.
type Processes struct {
	Names []string
}

// Running returns the names that were requested and are configured as running.
func (p Processes) Running(_ context.Context, requested []string) ([]string, error) {
	running := make(map[string]bool, len(p.Names))
	for _, name := range p.Names {
		running[strings.ToLower(name)] = true
	}
	var result []string
	for _, name := range requested {
		if running[strings.ToLower(name)] {
			result = append(result, name)
		}
	}
	return result, nil
}
