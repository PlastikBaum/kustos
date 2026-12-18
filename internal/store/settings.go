package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"kustos/internal/domain"
)

const (
	// SettingsVersion is the current on-disk settings schema version.
	SettingsVersion = 2
	settingsFile    = "settings.json"
	dataDirName     = "Kustos"

	// ProfileOffice selects the core and office packs by default.
	ProfileOffice = "office"
	// ProfileDeveloper selects the core and developer packs by default.
	ProfileDeveloper = "developer"
	// ProfileBoth selects all installed packs by default.
	ProfileBoth = "both"
)

// ErrSettingsCorrupt marks a settings file that cannot be parsed or validated.
var ErrSettingsCorrupt = errors.New("settings file is corrupt")

// Settings is the local, user-owned configuration. RuleOverrides are the
// complete policy overrides; unknown targets and risk lowers are validated by
// the policy resolver before SaveSettings is called.
type Settings struct {
	Version       int                   `json:"version"`
	Profile       string                `json:"profile,omitempty"`
	RuleOverrides []domain.RuleOverride `json:"ruleOverrides,omitempty"`
}

// DefaultSettings returns an empty user settings document.
func DefaultSettings() Settings {
	return Settings{Version: SettingsVersion, Profile: ProfileBoth}
}

// ValidProfile reports whether profile is one of the supported scan profiles.
func ValidProfile(profile string) bool {
	return profile == ProfileOffice || profile == ProfileDeveloper || profile == ProfileBoth
}

// Clone returns a deep copy so callers cannot mutate persisted state through
// pointer fields.
func (s Settings) Clone() Settings {
	cloned := s
	cloned.RuleOverrides = make([]domain.RuleOverride, len(s.RuleOverrides))
	for index, override := range s.RuleOverrides {
		cloned.RuleOverrides[index] = cloneOverride(override)
	}
	return cloned
}

// Validate checks the document shape. Effective rule constraints are checked by
// the policy resolver in the application layer.
func (s Settings) Validate() error {
	if s.Version < 1 || s.Version > SettingsVersion {
		return fmt.Errorf("unsupported settings version %d", s.Version)
	}
	if !ValidProfile(s.Profile) {
		return fmt.Errorf("invalid scan profile %q", s.Profile)
	}
	seen := make(map[string]bool, len(s.RuleOverrides))
	for _, override := range s.RuleOverrides {
		if override.PresetID == "" || override.RuleID == "" {
			return errors.New("rule override requires presetId and ruleId")
		}
		key := override.PresetID + "/" + override.RuleID
		if seen[key] {
			return fmt.Errorf("duplicate rule override for %s", key)
		}
		seen[key] = true
		if override.Risk != nil && !override.Risk.Valid() {
			return fmt.Errorf("rule override for %s has invalid risk %q", key, *override.Risk)
		}
	}
	return nil
}

// Store owns the local Kustos data directory. It does not create the directory
// until the first SaveSettings call.
type Store struct {
	dir string
}

// Open creates a Store rooted at dir.
func Open(dir string) (*Store, error) {
	dir = strings.TrimSpace(dir)
	if dir == "" {
		return nil, errors.New("settings directory is required")
	}
	absolute, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	return &Store{dir: absolute}, nil
}

// OpenDefault opens the user-local Kustos data directory.
func OpenDefault() (*Store, error) {
	dir, err := DefaultDataDir()
	if err != nil {
		return nil, err
	}
	return Open(dir)
}

// DefaultDataDir resolves %LOCALAPPDATA%\Kustos on Windows (os.UserCacheDir on
// other platforms). KUSTOS_DATA_DIR is an explicit test/support override.
func DefaultDataDir() (string, error) {
	if override := strings.TrimSpace(os.Getenv("KUSTOS_DATA_DIR")); override != "" {
		return filepath.Abs(override)
	}
	base, err := os.UserCacheDir()
	if err != nil {
		return "", fmt.Errorf("resolve local data directory: %w", err)
	}
	return filepath.Join(base, dataDirName), nil
}

// Dir returns the absolute data directory.
func (s *Store) Dir() string {
	return s.dir
}

// SettingsPath returns the full settings file path.
func (s *Store) SettingsPath() string {
	return filepath.Join(s.dir, settingsFile)
}

// LoadSettings reads settings.json. A missing file is not an error and yields
// DefaultSettings; a corrupt or future-version document fails loudly.
func (s *Store) LoadSettings() (Settings, error) {
	data, err := os.ReadFile(s.SettingsPath())
	if errors.Is(err, os.ErrNotExist) {
		return DefaultSettings(), nil
	}
	if err != nil {
		return Settings{}, fmt.Errorf("read settings: %w", err)
	}

	var settings Settings
	if err := json.Unmarshal(data, &settings); err != nil {
		return Settings{}, fmt.Errorf("%w: %v", ErrSettingsCorrupt, err)
	}
	settings = normalizeSettings(settings)
	if settings.Version > SettingsVersion {
		return Settings{}, fmt.Errorf("unsupported settings version %d", settings.Version)
	}
	if err := settings.Validate(); err != nil {
		return Settings{}, fmt.Errorf("%w: %v", ErrSettingsCorrupt, err)
	}
	return settings, nil
}

// SaveSettings validates settings and writes settings.json atomically.
func (s *Store) SaveSettings(settings Settings) error {
	settings = normalizeSettings(settings)
	settings.Version = SettingsVersion
	if err := settings.Validate(); err != nil {
		return err
	}
	if err := s.WriteJSON(settingsFile, settings); err != nil {
		return fmt.Errorf("write settings: %w", err)
	}
	return nil
}

func normalizeSettings(settings Settings) Settings {
	if settings.Version == 0 || settings.Version == 1 {
		settings.Version = SettingsVersion
	}
	if settings.Profile == "" {
		settings.Profile = ProfileBoth
	}
	return settings
}

func cloneOverride(override domain.RuleOverride) domain.RuleOverride {
	cloned := override
	if override.Enabled != nil {
		value := *override.Enabled
		cloned.Enabled = &value
	}
	if override.Risk != nil {
		value := *override.Risk
		cloned.Risk = &value
	}
	return cloned
}
