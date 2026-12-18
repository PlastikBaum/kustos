// Package paths resolves Regelwerk path patterns safely.
//
// Only Windows-style %VAR% environment references are expanded. Go's
// os.ExpandEnv is deliberately not used because it treats literal '$' in paths
// such as $Recycle.Bin as a variable reference.
package paths

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
)

// Key returns a stable comparison key for a path. Windows comparisons are
// case-insensitive; other platforms remain case-sensitive.
func Key(path string) string {
	cleaned := filepath.Clean(path)
	if runtime.GOOS == "windows" {
		return strings.ToLower(cleaned)
	}
	return cleaned
}

// ContainsParentTraversal reports whether any path segment is "..".
func ContainsParentTraversal(pattern string) bool {
	normalized := strings.ReplaceAll(pattern, "\\", "/")
	for _, segment := range strings.Split(normalized, "/") {
		if segment == ".." {
			return true
		}
	}
	return false
}

// Expand turns one Regelwerk path pattern into concrete filesystem paths.
// Missing environment variables, parent traversal and malformed globs are
// errors; an unmatched glob is not an error and returns no paths.
func Expand(pattern string) ([]string, error) {
	if strings.TrimSpace(pattern) == "" {
		return nil, errors.New("path pattern is empty")
	}
	if ContainsParentTraversal(pattern) {
		return nil, errors.New("parent directory traversal is not allowed")
	}

	expanded, err := ExpandEnv(pattern)
	if err != nil {
		return nil, err
	}
	if ContainsParentTraversal(expanded) {
		return nil, errors.New("expanded path contains parent directory traversal")
	}

	var matches []string
	if strings.ContainsAny(expanded, "*?[") {
		matches, err = filepath.Glob(expanded)
		if err != nil {
			return nil, fmt.Errorf("invalid glob %q: %w", expanded, err)
		}
	} else {
		matches = []string{expanded}
	}

	result := make([]string, 0, len(matches))
	seen := make(map[string]bool, len(matches))
	for _, match := range matches {
		cleaned := filepath.Clean(match)
		key := Key(cleaned)
		if seen[key] {
			continue
		}
		seen[key] = true
		result = append(result, cleaned)
	}
	sort.Strings(result)
	return result, nil
}

// ExpandEnv expands %VAR% references without touching literal '$' segments.
func ExpandEnv(pattern string) (string, error) {
	var builder strings.Builder
	for index := 0; index < len(pattern); {
		if pattern[index] != '%' {
			builder.WriteByte(pattern[index])
			index++
			continue
		}
		end := strings.IndexByte(pattern[index+1:], '%')
		if end < 0 {
			builder.WriteString(pattern[index:])
			break
		}
		end += index + 1
		name := pattern[index+1 : end]
		if name == "" {
			return "", fmt.Errorf("empty environment variable reference in %q", pattern)
		}
		value, ok := os.LookupEnv(name)
		if !ok || value == "" {
			return "", fmt.Errorf("environment variable %%%s%% is not set", name)
		}
		builder.WriteString(value)
		index = end + 1
	}
	return builder.String(), nil
}
