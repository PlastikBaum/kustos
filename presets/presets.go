// Package presets loads and validates Kustos Regelwerk (rule set) files.
package presets

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"kustos/internal/domain"
)

//go:embed builtin/core/preset.json builtin/office/preset.json builtin/dev/preset.json
var builtinFS embed.FS

var (
	idPattern      = regexp.MustCompile(`^[a-z0-9]+(?:[.-][a-z0-9]+)*$`)
	versionPattern = regexp.MustCompile(`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$`)
)

// LoadBuiltin loads the presets embedded in the Kustos binary.
func LoadBuiltin() ([]domain.Preset, error) {
	return loadFS(builtinFS, "builtin")
}

// LoadDir loads all preset.json files under dir, or a single JSON file.
func LoadDir(dir string) ([]domain.Preset, error) {
	info, err := os.Stat(dir)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return LoadFile(dir)
	}

	var paths []string
	err = filepath.WalkDir(dir, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !entry.IsDir() && entry.Name() == "preset.json" {
			paths = append(paths, path)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.Strings(paths)
	return loadPaths(paths, os.ReadFile)
}

// LoadFile loads and validates one preset JSON file.
func LoadFile(path string) ([]domain.Preset, error) {
	preset, err := decodePresetFile(path, os.ReadFile)
	if err != nil {
		return nil, err
	}
	return []domain.Preset{preset}, nil
}

func loadFS(fsys fs.FS, root string) ([]domain.Preset, error) {
	var paths []string
	err := fs.WalkDir(fsys, root, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !entry.IsDir() && entry.Name() == "preset.json" {
			paths = append(paths, path)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.Strings(paths)
	return loadPaths(paths, func(name string) ([]byte, error) {
		return fs.ReadFile(fsys, name)
	})
}

func loadPaths(paths []string, read func(string) ([]byte, error)) ([]domain.Preset, error) {
	result := make([]domain.Preset, 0, len(paths))
	seen := make(map[string]string, len(paths))
	for _, path := range paths {
		data, err := read(path)
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", path, err)
		}
		preset, err := DecodePreset(data)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", path, err)
		}
		if previous, ok := seen[preset.ID]; ok {
			return nil, fmt.Errorf("duplicate preset id %q in %s and %s", preset.ID, previous, path)
		}
		seen[preset.ID] = path
		result = append(result, preset)
	}
	if len(result) == 0 {
		return nil, errors.New("no preset.json files found")
	}
	return result, nil
}

func decodePresetFile(path string, read func(string) ([]byte, error)) (domain.Preset, error) {
	data, err := read(path)
	if err != nil {
		return domain.Preset{}, err
	}
	return DecodePreset(data)
}

// DecodePreset parses and validates a preset JSON document.
func DecodePreset(data []byte) (domain.Preset, error) {
	var preset domain.Preset
	if err := json.Unmarshal(data, &preset); err != nil {
		return domain.Preset{}, fmt.Errorf("invalid JSON: %w", err)
	}
	if err := Validate(preset); err != nil {
		return domain.Preset{}, err
	}
	return preset, nil
}

// Validate checks one preset against the Regelwerk schema and safety rules.
func Validate(preset domain.Preset) error {
	var problems []string
	add := func(format string, args ...any) {
		problems = append(problems, fmt.Sprintf(format, args...))
	}

	if preset.SchemaVersion != 1 {
		add("schemaVersion must be 1")
	}
	if preset.ID == "" {
		add("id is required")
	} else if !idPattern.MatchString(preset.ID) {
		add("id %q must be lower-case kebab/dot notation", preset.ID)
	}
	if strings.TrimSpace(preset.Name) == "" {
		add("name is required")
	}
	if preset.Version == "" {
		add("version is required")
	} else if !versionPattern.MatchString(preset.Version) {
		add("version %q must be semantic versioning", preset.Version)
	}
	if preset.MinEngineVersion != "" && !versionPattern.MatchString(preset.MinEngineVersion) {
		add("minEngineVersion %q must be semantic versioning", preset.MinEngineVersion)
	}
	if len(preset.Rules) == 0 {
		add("at least one rule is required")
	}
	if preset.Signature != nil {
		if preset.Signature.Algorithm == "" {
			add("signature.algorithm is required")
		}
		if preset.Signature.KeyID == "" {
			add("signature.keyId is required")
		}
		if preset.Signature.Value == "" {
			add("signature.value is required")
		}
	}

	seen := make(map[string]bool, len(preset.Rules))
	for index, rule := range preset.Rules {
		prefix := fmt.Sprintf("rules[%d]", index)
		if rule.ID == "" {
			add("%s: id is required", prefix)
		} else {
			prefix = rule.ID
			if !idPattern.MatchString(rule.ID) {
				add("%s: id must be lower-case kebab/dot notation", prefix)
			}
			if seen[rule.ID] {
				add("%s: duplicate rule id", prefix)
			}
			seen[rule.ID] = true
		}
		if rule.Revision < 1 {
			add("%s: revision must be >= 1", prefix)
		}
		if strings.TrimSpace(rule.Name) == "" {
			add("%s: name is required", prefix)
		}
		if !rule.Scope.Valid() {
			add("%s: scope must be file or tree", prefix)
		}
		if !rule.Risk.Valid() {
			add("%s: risk must be safe, caution, dangerous or protected", prefix)
		}
		if !rule.SuggestedAction.Valid() {
			add("%s: suggestedAction must be recycle, quarantine, delete or tool", prefix)
		}
		if rule.Source.Kind == "" {
			add("%s: source.kind is required", prefix)
		}
		if len(rule.Paths) == 0 {
			add("%s: at least one path is required", prefix)
		}
		for _, path := range rule.Paths {
			if err := validatePathPattern(path); err != nil {
				add("%s: path %q: %v", prefix, path, err)
			}
		}
		for _, path := range rule.Exclude {
			if err := validatePathPattern(path); err != nil {
				add("%s: exclude %q: %v", prefix, path, err)
			}
		}
		if err := validateConditions(rule.Conditions); err != nil {
			add("%s: conditions: %v", prefix, err)
		}
		for _, app := range rule.Requires.AppClosed {
			if strings.TrimSpace(app) == "" {
				add("%s: appClosed entries must not be empty", prefix)
			}
		}
	}

	if len(problems) > 0 {
		return fmt.Errorf("preset %q is invalid: %s", preset.ID, strings.Join(problems, "; "))
	}
	return nil
}

func validatePathPattern(pattern string) error {
	if strings.TrimSpace(pattern) == "" {
		return errors.New("path is empty")
	}
	normalized := strings.ReplaceAll(pattern, "\\", "/")
	for _, segment := range strings.Split(normalized, "/") {
		if segment == ".." {
			return errors.New("parent directory traversal is not allowed")
		}
	}
	return nil
}

func validateConditions(conditions domain.Conditions) error {
	if conditions.MinAge != "" {
		if _, err := ParseDuration(conditions.MinAge); err != nil {
			return fmt.Errorf("minAge: %w", err)
		}
	}
	if conditions.MaxAge != "" {
		if _, err := ParseDuration(conditions.MaxAge); err != nil {
			return fmt.Errorf("maxAge: %w", err)
		}
	}
	if conditions.MinAge != "" && conditions.MaxAge != "" {
		minAge, _ := ParseDuration(conditions.MinAge)
		maxAge, _ := ParseDuration(conditions.MaxAge)
		if minAge > maxAge {
			return errors.New("minAge must not exceed maxAge")
		}
	}
	if conditions.MinSize < 0 || conditions.MaxSize < 0 {
		return errors.New("sizes must not be negative")
	}
	if conditions.MinSize > 0 && conditions.MaxSize > 0 && conditions.MinSize > conditions.MaxSize {
		return errors.New("minSize must not exceed maxSize")
	}
	for _, extension := range conditions.Extensions {
		if strings.TrimSpace(extension) == "" {
			return errors.New("extensions must not contain empty values")
		}
	}
	return nil
}

// ParseDuration parses durations such as 24h, 7d and 2w. Days and weeks are
// convenient for rules; Go's standard time package does not accept them.
func ParseDuration(value string) (time.Duration, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0, errors.New("duration is empty")
	}
	if strings.HasPrefix(value, "-") {
		return 0, errors.New("duration must not be negative")
	}

	multiplier := time.Duration(0)
	suffix := value[len(value)-1]
	switch suffix {
	case 'd':
		multiplier = 24 * time.Hour
	case 'w':
		multiplier = 7 * 24 * time.Hour
	}
	if multiplier != 0 {
		number, err := strconv.ParseFloat(value[:len(value)-1], 64)
		if err != nil || number < 0 {
			return 0, fmt.Errorf("invalid duration %q", value)
		}
		return time.Duration(number * float64(multiplier)), nil
	}
	return time.ParseDuration(value)
}
