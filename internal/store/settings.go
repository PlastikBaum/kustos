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
	SettingsVersion = 7
	settingsFile    = "settings.json"
	dataDirName     = "Kustos"

	// ProfileOffice selects the core and office packs by default.
	ProfileOffice = "office"
	// ProfileDeveloper selects the core and developer packs by default.
	ProfileDeveloper = "developer"
	// ProfileBoth selects all installed packs by default.
	ProfileBoth = "both"

	// ConfirmationStandard uses the risk-based confirmation phrase rules.
	ConfirmationStandard = "standard"
	// ConfirmationStrict requires the dangerous phrase for every risk level.
	ConfirmationStrict = "strict"

	// ExecutionStrategyQuarantine moves items into Kustos' own quarantine.
	ExecutionStrategyQuarantine = "quarantine"
	// ExecutionStrategyRecycleBin hands items to the Windows Recycle Bin.
	ExecutionStrategyRecycleBin = "recycle-bin"
)

// ErrSettingsCorrupt marks a settings file that cannot be parsed or validated.
var ErrSettingsCorrupt = errors.New("settings file is corrupt")

// AppearanceSettings persists user theme, font scale, accent colour, and
// optional local wallpaper metadata. The wallpaper image bytes live in a
// sibling file under the Kustos data directory rather than inside settings.json.
type AppearanceSettings struct {
	Mode            string  `json:"mode,omitempty"`
	FontSize        string  `json:"fontSize,omitempty"`
	Accent          string  `json:"accent,omitempty"`
	Language        string  `json:"language,omitempty"`
	WallpaperFile   string  `json:"wallpaperFile,omitempty"`
	WallpaperName   string  `json:"wallpaperName,omitempty"`
	WallpaperScrim  float64 `json:"wallpaperScrim,omitempty"`
	WallpaperBlur   int     `json:"wallpaperBlur,omitempty"`
	UIMode          string  `json:"uiMode,omitempty"`
	ModeChosen      bool    `json:"modeChosen,omitempty"`
	ControlStyle    string  `json:"controlStyle,omitempty"`
	Density         string  `json:"density,omitempty"`
	SafeCleanupMode   string  `json:"safeCleanupMode,omitempty"`
	DockLayout        string  `json:"dockLayout,omitempty"`
	Shortcuts         string  `json:"shortcuts,omitempty"`
	ActivityBarHidden bool    `json:"activityBarHidden,omitempty"`
}

// WindowSettings persists desktop window dimensions and maximised state.
type WindowSettings struct {
	Width     int  `json:"width,omitempty"`
	Height    int  `json:"height,omitempty"`
	Maximised bool `json:"maximised,omitempty"`
}

// UpdateSettings persists in-app update preferences.
type UpdateSettings struct {
	AutoCheck          bool   `json:"autoCheck"`
	IncludePrereleases bool   `json:"includePrereleases"`
	MirrorURL          string `json:"mirrorUrl,omitempty"`
}

// DefaultAppearanceSettings returns the default refreshing Light theme.
func DefaultAppearanceSettings() AppearanceSettings {
	return AppearanceSettings{
		Mode:            "light",
		FontSize:        "default",
		Accent:          "#2563eb",
		Language:        "en-GB",
		WallpaperScrim:  0.72,
		WallpaperBlur:   0,
		UIMode:          "everyday",
		ModeChosen:      false,
		ControlStyle:    "sharp",
		Density:         "compact",
		SafeCleanupMode: "direct",
		DockLayout:      "",
	}
}

// ValidUIMode reports whether uiMode is a supported workspace experience mode.
func ValidUIMode(uiMode string) bool {
	return uiMode == "everyday" || uiMode == "power"
}

// ValidControlStyle reports whether style is a supported control corner preset.
func ValidControlStyle(style string) bool {
	return style == "sharp" || style == "soft" || style == "flat"
}

// ValidDensity reports whether density is a supported list density preset.
func ValidDensity(density string) bool {
	return density == "compact" || density == "standard"
}

// ValidSafeCleanupMode reports whether mode is a supported Everyday safe-cache cleanup mode.
func ValidSafeCleanupMode(mode string) bool {
	return mode == "direct" || mode == "quarantine"
}

// ValidLanguage reports whether lang is a supported UI locale tag.
func ValidLanguage(lang string) bool {
	switch lang {
	case "en-GB", "en-US", "zh-CN", "de-DE", "ja-JP":
		return true
	default:
		return false
	}
}

// ValidThemeMode reports whether mode is a supported surface theme.
func ValidThemeMode(mode string) bool {
	return mode == "light" || mode == "blush" || mode == "dark"
}

// ValidFontSize reports whether size is a supported UI text scale preset.
func ValidFontSize(size string) bool {
	return size == "compact" || size == "default" || size == "large" || size == "xlarge"
}

// Settings is the local, user-owned configuration. RuleOverrides are the
// complete policy overrides; unknown targets and risk lowers are validated by
// the policy resolver before SaveSettings is called.
type Settings struct {
	Version                 int                   `json:"version"`
	Profile                 string                `json:"profile,omitempty"`
	ConfirmationLevel       string                `json:"confirmationLevel,omitempty"`
	ExecutionStrategy       string                `json:"executionStrategy,omitempty"`
	QuarantineRetentionDays int                   `json:"quarantineRetentionDays,omitempty"`
	ScanRoots               []string              `json:"scanRoots,omitempty"`
	ProtectedExtensions     []string              `json:"protectedExtensions,omitempty"`
	RuleOverrides           []domain.RuleOverride `json:"ruleOverrides,omitempty"`
	Appearance              *AppearanceSettings   `json:"appearance,omitempty"`
	Window                  *WindowSettings       `json:"window,omitempty"`
	Updates                 *UpdateSettings       `json:"updates,omitempty"`
}

// DefaultSettings returns an empty user settings document.
func DefaultSettings() Settings {
	return Settings{
		Version:           SettingsVersion,
		Profile:           ProfileBoth,
		ConfirmationLevel: ConfirmationStandard,
		ExecutionStrategy: ExecutionStrategyQuarantine,
	}
}

// ValidProfile reports whether profile is one of the supported scan profiles.
func ValidProfile(profile string) bool {
	return profile == ProfileOffice || profile == ProfileDeveloper || profile == ProfileBoth
}

// ValidConfirmationLevel reports whether level is a supported confirmation mode.
func ValidConfirmationLevel(level string) bool {
	return level == ConfirmationStandard || level == ConfirmationStrict
}

// ValidExecutionStrategy reports whether strategy is a supported execution mode.
func ValidExecutionStrategy(strategy string) bool {
	return strategy == ExecutionStrategyQuarantine || strategy == ExecutionStrategyRecycleBin
}

// Clone returns a deep copy so callers cannot mutate persisted state through
// pointer fields.
func (s Settings) Clone() Settings {
	cloned := s
	cloned.ScanRoots = append([]string(nil), s.ScanRoots...)
	cloned.ProtectedExtensions = append([]string(nil), s.ProtectedExtensions...)
	cloned.RuleOverrides = make([]domain.RuleOverride, len(s.RuleOverrides))
	for index, override := range s.RuleOverrides {
		cloned.RuleOverrides[index] = cloneOverride(override)
	}
	if s.Appearance != nil {
		cp := *s.Appearance
		cloned.Appearance = &cp
	}
	if s.Window != nil {
		cp := *s.Window
		cloned.Window = &cp
	}
	if s.Updates != nil {
		cp := *s.Updates
		cloned.Updates = &cp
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
	if !ValidConfirmationLevel(s.ConfirmationLevel) {
		return fmt.Errorf("invalid confirmation level %q", s.ConfirmationLevel)
	}
	if !ValidExecutionStrategy(s.ExecutionStrategy) {
		return fmt.Errorf("invalid execution strategy %q", s.ExecutionStrategy)
	}
	if s.QuarantineRetentionDays < 0 || s.QuarantineRetentionDays > 365 {
		return fmt.Errorf("invalid quarantine retention days %d", s.QuarantineRetentionDays)
	}
	for _, root := range s.ScanRoots {
		if strings.TrimSpace(root) == "" {
			return errors.New("scan roots must not be empty")
		}
	}
	seenExtension := make(map[string]bool, len(s.ProtectedExtensions))
	for _, extension := range s.ProtectedExtensions {
		if extension == "" || extension[0] != '.' || len(extension) < 2 {
			return fmt.Errorf("invalid protected extension %q", extension)
		}
		if strings.ContainsAny(extension, `\/*?[]`) {
			return fmt.Errorf("invalid protected extension %q", extension)
		}
		if seenExtension[extension] {
			return fmt.Errorf("duplicate protected extension %q", extension)
		}
		seenExtension[extension] = true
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
	if s.Appearance != nil {
		if s.Appearance.Mode != "" && !ValidThemeMode(s.Appearance.Mode) {
			return fmt.Errorf("invalid appearance mode %q", s.Appearance.Mode)
		}
		if s.Appearance.FontSize != "" && !ValidFontSize(s.Appearance.FontSize) {
			return fmt.Errorf("invalid appearance fontSize %q", s.Appearance.FontSize)
		}
		if s.Appearance.WallpaperFile != "" && (strings.ContainsAny(s.Appearance.WallpaperFile, `/\`) || s.Appearance.WallpaperFile == "..") {
			return fmt.Errorf("invalid wallpaper file name %q", s.Appearance.WallpaperFile)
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

// NormalizeSettings fills defaults, migrates older versions and normalizes
// user-entered roots/extensions without discarding meaningful data.
func NormalizeSettings(settings Settings) Settings {
	if settings.Version <= 6 {
		settings.Version = SettingsVersion
	}
	if settings.Profile == "" {
		settings.Profile = ProfileBoth
	}
	if settings.ConfirmationLevel == "" {
		settings.ConfirmationLevel = ConfirmationStandard
	}
	if settings.ExecutionStrategy == "" {
		settings.ExecutionStrategy = ExecutionStrategyQuarantine
	}
	settings.ScanRoots = normalizeStrings(settings.ScanRoots, false)
	settings.ProtectedExtensions = normalizeStrings(settings.ProtectedExtensions, true)
	return settings
}

func normalizeSettings(settings Settings) Settings {
	return NormalizeSettings(settings)
}

func normalizeStrings(values []string, extensions bool) []string {
	result := make([]string, 0, len(values))
	seen := make(map[string]bool, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		if extensions {
			value = strings.ToLower(value)
			if value[0] != '.' {
				value = "." + value
			}
		}
		if seen[value] {
			continue
		}
		seen[value] = true
		result = append(result, value)
	}
	return result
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
