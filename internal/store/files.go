package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// ErrCorrupt marks a stored JSON document that cannot be decoded. Callers can
// decide whether to quarantine or ignore the affected record.
var ErrCorrupt = errors.New("stored file is corrupt")

// WriteJSON writes value atomically under the data directory. relative is
// resolved inside the data directory; parent directories are created with
// owner-only permissions.
func (s *Store) WriteJSON(relative string, value any) error {
	path, err := s.resolve(relative)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return fmt.Errorf("create data directory: %w", err)
	}

	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return fmt.Errorf("encode stored file: %w", err)
	}
	data = append(data, '\n')

	temp, err := os.CreateTemp(filepath.Dir(path), "*.tmp")
	if err != nil {
		return fmt.Errorf("create temp file: %w", err)
	}
	tempPath := temp.Name()
	removeTemp := true
	defer func() {
		if removeTemp {
			_ = os.Remove(tempPath)
		}
	}()

	if _, err := temp.Write(data); err != nil {
		_ = temp.Close()
		return fmt.Errorf("write stored file: %w", err)
	}
	if err := temp.Sync(); err != nil {
		_ = temp.Close()
		return fmt.Errorf("sync stored file: %w", err)
	}
	if err := temp.Close(); err != nil {
		return fmt.Errorf("close stored file: %w", err)
	}
	if err := os.Rename(tempPath, path); err != nil {
		return fmt.Errorf("replace stored file: %w", err)
	}
	removeTemp = false
	return nil
}

// ReadJSON reads a JSON document from the data directory. It returns found =
// false when the file does not exist.
func (s *Store) ReadJSON(relative string, target any) (bool, error) {
	path, err := s.resolve(relative)
	if err != nil {
		return false, err
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("read stored file: %w", err)
	}
	if err := json.Unmarshal(data, target); err != nil {
		return false, fmt.Errorf("%w: %v", ErrCorrupt, err)
	}
	return true, nil
}

// ListFiles returns sorted file names directly inside a data subdirectory.
// Missing directories yield an empty list.
func (s *Store) ListFiles(relativeDir string) ([]string, error) {
	dir, err := s.resolve(relativeDir)
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("list stored files: %w", err)
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		names = append(names, entry.Name())
	}
	return names, nil
}

func (s *Store) resolve(relative string) (string, error) {
	relative = strings.TrimSpace(relative)
	if relative == "" || filepath.IsAbs(relative) {
		return "", fmt.Errorf("invalid data path %q", relative)
	}
	cleaned := filepath.Clean(relative)
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("invalid data path %q", relative)
	}
	full := filepath.Join(s.dir, cleaned)
	rel, err := filepath.Rel(s.dir, full)
	if err != nil {
		return "", err
	}
	if rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("data path escapes root: %q", relative)
	}
	return full, nil
}
