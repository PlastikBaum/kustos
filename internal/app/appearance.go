package app

import (
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"kustos/internal/store"
)

// AppearanceDTO is the frontend-facing representation of persisted appearance
// preferences, including an optional base64 data URL loaded from the local
// wallpaper file under the Kustos data directory.
type AppearanceDTO struct {
	Mode             string  `json:"mode"`
	FontSize         string  `json:"fontSize"`
	Accent           string  `json:"accent"`
	Language         string  `json:"language,omitempty"`
	WallpaperDataURL string  `json:"wallpaperDataUrl,omitempty"`
	WallpaperName    string  `json:"wallpaperName,omitempty"`
	WallpaperScrim   float64 `json:"wallpaperScrim"`
	WallpaperBlur    int     `json:"wallpaperBlur"`
	Persisted        bool    `json:"persisted"`
}

// GetAppearance returns the user's persisted appearance settings (or defaults).
func (s *Service) GetAppearance() AppearanceDTO {
	s.settingsMu.RLock()
	st := s.settingsStore
	var saved *store.AppearanceSettings
	if s.settings.Appearance != nil {
		cp := *s.settings.Appearance
		saved = &cp
	}
	s.settingsMu.RUnlock()

	def := store.DefaultAppearanceSettings()
	if saved == nil {
		return AppearanceDTO{
			Mode:           def.Mode,
			FontSize:       def.FontSize,
			Accent:         def.Accent,
			Language:       def.Language,
			WallpaperScrim: def.WallpaperScrim,
			WallpaperBlur:  def.WallpaperBlur,
			Persisted:      false,
		}
	}

	mode := saved.Mode
	if !store.ValidThemeMode(mode) {
		mode = def.Mode
	}
	fontSize := saved.FontSize
	if !store.ValidFontSize(fontSize) {
		fontSize = def.FontSize
	}
	accent := saved.Accent
	if !isValidHexColor(accent) {
		accent = def.Accent
	}
	language := saved.Language
	if !store.ValidLanguage(language) {
		language = def.Language
	}
	scrim := saved.WallpaperScrim
	if scrim < 0.4 || scrim > 0.92 {
		scrim = def.WallpaperScrim
	}
	blur := saved.WallpaperBlur
	if blur < 0 {
		blur = 0
	}
	if blur > 18 {
		blur = 18
	}

	dataURL := ""
	if st != nil && saved.WallpaperFile != "" {
		if encoded, err := readWallpaperDataURL(filepath.Join(st.Dir(), saved.WallpaperFile)); err == nil {
			dataURL = encoded
		}
	}

	return AppearanceDTO{
		Mode:             mode,
		FontSize:         fontSize,
		Accent:           accent,
		Language:         language,
		WallpaperDataURL: dataURL,
		WallpaperName:    saved.WallpaperName,
		WallpaperScrim:   scrim,
		WallpaperBlur:    blur,
		Persisted:        true,
	}
}

// SetAppearance validates and persists appearance preferences to settings.json
// and writes/removes the local wallpaper file. It deliberately does NOT alter
// the policy signature or invalidate plans/tokens.
func (s *Service) SetAppearance(input AppearanceDTO) (AppearanceDTO, error) {
	def := store.DefaultAppearanceSettings()
	mode := strings.TrimSpace(input.Mode)
	if !store.ValidThemeMode(mode) {
		return AppearanceDTO{}, fmt.Errorf("invalid theme mode %q", mode)
	}
	fontSize := strings.TrimSpace(input.FontSize)
	if !store.ValidFontSize(fontSize) {
		return AppearanceDTO{}, fmt.Errorf("invalid font size %q", fontSize)
	}
	accent := strings.TrimSpace(input.Accent)
	if !isValidHexColor(accent) {
		accent = def.Accent
	}
	language := strings.TrimSpace(input.Language)
	if !store.ValidLanguage(language) {
		language = def.Language
	}
	scrim := input.WallpaperScrim
	if scrim < 0.4 {
		scrim = 0.4
	}
	if scrim > 0.92 {
		scrim = 0.92
	}
	blur := input.WallpaperBlur
	if blur < 0 {
		blur = 0
	}
	if blur > 18 {
		blur = 18
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	var oldFile string
	if s.settings.Appearance != nil {
		oldFile = s.settings.Appearance.WallpaperFile
	}

	wallpaperFile := ""
	wallpaperName := strings.TrimSpace(input.WallpaperName)
	if strings.TrimSpace(input.WallpaperDataURL) != "" {
		if s.settingsStore != nil {
			writtenFile, err := writeWallpaperDataURL(s.settingsStore.Dir(), input.WallpaperDataURL)
			if err != nil {
				return AppearanceDTO{}, err
			}
			wallpaperFile = writtenFile
			if oldFile != "" && oldFile != writtenFile {
				_ = os.Remove(filepath.Join(s.settingsStore.Dir(), oldFile))
			}
		}
	} else {
		wallpaperName = ""
		if s.settingsStore != nil && oldFile != "" {
			_ = os.Remove(filepath.Join(s.settingsStore.Dir(), oldFile))
		}
	}

	s.settings.Appearance = &store.AppearanceSettings{
		Mode:           mode,
		FontSize:       fontSize,
		Accent:         accent,
		Language:       language,
		WallpaperFile:  wallpaperFile,
		WallpaperName:  wallpaperName,
		WallpaperScrim: scrim,
		WallpaperBlur:  blur,
	}

	if s.settingsStore != nil {
		if err := s.settingsStore.SaveSettings(s.settings); err != nil {
			return AppearanceDTO{}, err
		}
	}

	return AppearanceDTO{
		Mode:             mode,
		FontSize:         fontSize,
		Accent:           accent,
		Language:         language,
		WallpaperDataURL: input.WallpaperDataURL,
		WallpaperName:    wallpaperName,
		WallpaperScrim:   scrim,
		WallpaperBlur:    blur,
		Persisted:        true,
	}, nil
}

// GetWindowState returns the persisted window dimensions and maximised flag,
// clamped to safe desktop minimums.
func (s *Service) GetWindowState() store.WindowSettings {
	s.settingsMu.RLock()
	defer s.settingsMu.RUnlock()

	state := store.WindowSettings{Width: 1280, Height: 820, Maximised: false}
	if s.settings.Window != nil {
		if s.settings.Window.Width >= 960 {
			state.Width = s.settings.Window.Width
		}
		if s.settings.Window.Height >= 640 {
			state.Height = s.settings.Window.Height
		}
		state.Maximised = s.settings.Window.Maximised
	}
	return state
}

// SaveWindowState persists window geometry to settings.json without affecting
// policy or active plans.
func (s *Service) SaveWindowState(width, height int, maximised bool) error {
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	if width < 960 {
		width = 960
	}
	if height < 640 {
		height = 640
	}
	s.settings.Window = &store.WindowSettings{
		Width:     width,
		Height:    height,
		Maximised: maximised,
	}
	if s.settingsStore == nil {
		return nil
	}
	return s.settingsStore.SaveSettings(s.settings)
}

func isValidHexColor(hex string) bool {
	if len(hex) != 4 && len(hex) != 7 {
		return false
	}
	if hex[0] != '#' {
		return false
	}
	for i := 1; i < len(hex); i++ {
		c := hex[i]
		isHex := (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
		if !isHex {
			return false
		}
	}
	return true
}

func writeWallpaperDataURL(dir, dataURL string) (string, error) {
	if !strings.HasPrefix(dataURL, "data:image/") {
		return "", errors.New("wallpaper must be a valid image data URL")
	}
	comma := strings.IndexByte(dataURL, ',')
	if comma < 0 {
		return "", errors.New("malformed wallpaper data URL")
	}
	meta := dataURL[len("data:"):comma]
	rawB64 := dataURL[comma+1:]
	if !strings.Contains(meta, ";base64") {
		return "", errors.New("wallpaper data URL must be base64-encoded")
	}
	mime := strings.Split(meta, ";")[0]
	ext := ".img"
	switch strings.ToLower(mime) {
	case "image/png":
		ext = ".png"
	case "image/jpeg", "image/jpg":
		ext = ".jpg"
	case "image/webp":
		ext = ".webp"
	case "image/gif":
		ext = ".gif"
	}

	decoded, err := base64.StdEncoding.DecodeString(rawB64)
	if err != nil {
		return "", fmt.Errorf("decode wallpaper image: %w", err)
	}
	if len(decoded) == 0 {
		return "", errors.New("wallpaper image is empty")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	fileName := "wallpaper" + ext
	target := filepath.Join(dir, fileName)
	tmp := target + ".tmp"
	if err := os.WriteFile(tmp, decoded, 0o600); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return fileName, nil
}

func readWallpaperDataURL(path string) (string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	mime := "image/jpeg"
	switch strings.ToLower(filepath.Ext(path)) {
	case ".png":
		mime = "image/png"
	case ".webp":
		mime = "image/webp"
	case ".gif":
		mime = "image/gif"
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data), nil
}
