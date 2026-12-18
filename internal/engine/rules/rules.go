// Package rules evaluates Regelwerk rule conditions against filesystem entries.
package rules

import (
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"kustos/internal/domain"
	"kustos/presets"
)

// Input is the metadata available to a rule condition.
type Input struct {
	Path    string
	Size    int64
	ModTime time.Time
}

// Excluded reports whether any exclude pattern matches the full path or the
// base name. Both forms are accepted because rules commonly exclude a file
// name such as "*.lock" as well as a path-shaped pattern.
func Excluded(rule domain.Rule, path string) bool {
	base := filepath.Base(path)
	for _, pattern := range rule.Exclude {
		if matched, _ := filepath.Match(pattern, path); matched {
			return true
		}
		if matched, _ := filepath.Match(pattern, base); matched {
			return true
		}
	}
	return false
}

// Matches evaluates the rule's include/exclude conditions. The caller is
// responsible for matching the rule's scope (file or tree) and for evaluating
// tree-level metadata after aggregation.
func Matches(rule domain.Rule, input Input, now time.Time) (bool, error) {
	if Excluded(rule, input.Path) {
		return false, nil
	}

	age := now.Sub(input.ModTime)
	if rule.Conditions.MinAge != "" {
		minAge, err := presets.ParseDuration(rule.Conditions.MinAge)
		if err != nil {
			return false, fmt.Errorf("minAge: %w", err)
		}
		if age < minAge {
			return false, nil
		}
	}
	if rule.Conditions.MaxAge != "" {
		maxAge, err := presets.ParseDuration(rule.Conditions.MaxAge)
		if err != nil {
			return false, fmt.Errorf("maxAge: %w", err)
		}
		if age > maxAge {
			return false, nil
		}
	}

	if rule.Conditions.MinSize > 0 && input.Size < rule.Conditions.MinSize {
		return false, nil
	}
	if rule.Conditions.MaxSize > 0 && input.Size > rule.Conditions.MaxSize {
		return false, nil
	}

	if len(rule.Conditions.Extensions) > 0 {
		extension := strings.ToLower(filepath.Ext(input.Path))
		matched := false
		for _, candidate := range rule.Conditions.Extensions {
			candidate = strings.ToLower(strings.TrimSpace(candidate))
			if candidate == "" {
				continue
			}
			if !strings.HasPrefix(candidate, ".") {
				candidate = "." + candidate
			}
			if extension == candidate {
				matched = true
				break
			}
		}
		if !matched {
			return false, nil
		}
	}
	return true, nil
}
