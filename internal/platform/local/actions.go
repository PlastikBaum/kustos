package local

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// FileActions is the local move implementation used for quarantine-style
// execution. It never overwrites an existing destination and never follows a
// reparse point. Cross-volume moves are rejected rather than simulated by a
// copy/delete sequence.
type FileActions struct{}

// Move renames source to destination, creating the destination parent. The
// caller must have completed policy, token and precondition validation.
func (FileActions) Move(ctx context.Context, source, destination string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	source = filepath.Clean(strings.TrimSpace(source))
	destination = filepath.Clean(strings.TrimSpace(destination))
	if source == "" || destination == "" {
		return errors.New("move requires source and destination")
	}
	if source == destination {
		return errors.New("move source and destination are identical")
	}
	info, err := os.Lstat(source)
	if err != nil {
		return fmt.Errorf("stat move source: %w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 || isReparsePath(source, info.Mode()) {
		return fmt.Errorf("move source is a reparse point: %s", source)
	}
	if info.IsDir() {
		if rel, err := filepath.Rel(source, destination); err == nil && rel != "." && rel != "" && rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
			return errors.New("move destination is inside the source directory")
		}
	}
	if _, err := os.Lstat(destination); err == nil {
		return fmt.Errorf("move destination already exists: %s", destination)
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("stat move destination: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(destination), 0o700); err != nil {
		return fmt.Errorf("create move destination parent: %w", err)
	}
	if err := os.Rename(source, destination); err != nil {
		return fmt.Errorf("move %s to %s: %w", source, destination, err)
	}
	return nil
}
