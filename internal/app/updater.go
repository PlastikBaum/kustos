package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"kustos/internal/store"
	"kustos/internal/version"
)

const (
	defaultGitHubReleasesAPI = "https://api.github.com/repos/PlastikBaum/kustos/releases?per_page=10"
	maxUpdaterBinaryBytes    = 128 * 1024 * 1024 // 128 MiB safety ceiling
)

// UpdateSettingsDTO represents persisted in-app update preferences.
type UpdateSettingsDTO struct {
	AutoCheck          bool   `json:"autoCheck"`
	IncludePrereleases bool   `json:"includePrereleases"`
	MirrorURL          string `json:"mirrorUrl,omitempty"`
}

// UpdateCheckResult reports whether a newer Kustos release is available.
type UpdateCheckResult struct {
	CurrentVersion string `json:"currentVersion"`
	LatestVersion  string `json:"latestVersion"`
	Available      bool   `json:"available"`
	Prerelease     bool   `json:"prerelease"`
	ReleaseURL     string `json:"releaseUrl,omitempty"`
	Notes          string `json:"notes,omitempty"`
	AssetName      string `json:"assetName,omitempty"`
	AssetSize      int64  `json:"assetSize,omitempty"`
	DownloadURL    string `json:"downloadUrl,omitempty"`
	ChecksumURL    string `json:"checksumUrl,omitempty"`
	PublishedAt    string `json:"publishedAt,omitempty"`
}

// UpdateApplyResult reports the outcome of an atomic self-update.
type UpdateApplyResult struct {
	Applied    bool   `json:"applied"`
	Restarting bool   `json:"restarting"`
	SHA256     string `json:"sha256,omitempty"`
	Message    string `json:"message,omitempty"`
}

type githubRelease struct {
	TagName     string        `json:"tag_name"`
	Name        string        `json:"name"`
	Body        string        `json:"body"`
	HTMLURL     string        `json:"html_url"`
	Draft       bool          `json:"draft"`
	Prerelease  bool          `json:"prerelease"`
	PublishedAt string        `json:"published_at"`
	Assets      []githubAsset `json:"assets"`
}

type githubAsset struct {
	Name               string `json:"name"`
	Size               int64  `json:"size"`
	BrowserDownloadURL string `json:"browser_download_url"`
}

// CleanupPreviousExecutable removes any leftover *.old binary created during
// a previous atomic Windows self-update. Safe to call on every startup.
func CleanupPreviousExecutable() {
	exe, err := os.Executable()
	if err != nil || exe == "" {
		return
	}
	oldPath := exe + ".old"
	_ = os.Remove(oldPath)
}

// GetUpdateSettings returns the user's update preferences (defaulting to
// automatic silent version checks when online).
func (s *Service) GetUpdateSettings() UpdateSettingsDTO {
	s.settingsMu.RLock()
	var saved *store.UpdateSettings
	if s.settings.Updates != nil {
		cp := *s.settings.Updates
		saved = &cp
	}
	s.settingsMu.RUnlock()

	if saved == nil {
		return UpdateSettingsDTO{
			AutoCheck:          true,
			IncludePrereleases: strings.Contains(version.Version, "-"),
			MirrorURL:          "",
		}
	}
	return UpdateSettingsDTO{
		AutoCheck:          saved.AutoCheck,
		IncludePrereleases: saved.IncludePrereleases,
		MirrorURL:          strings.TrimSpace(saved.MirrorURL),
	}
}

// SetUpdateSettings persists in-app update preferences.
func (s *Service) SetUpdateSettings(input UpdateSettingsDTO) (UpdateSettingsDTO, error) {
	mirror := strings.TrimSpace(input.MirrorURL)
	if mirror != "" {
		parsed, err := url.Parse(mirror)
		if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.Host == "" {
			return UpdateSettingsDTO{}, fmt.Errorf("invalid mirror URL %q", mirror)
		}
		mirror = strings.TrimRight(mirror, "/")
	}

	next := &store.UpdateSettings{
		AutoCheck:          input.AutoCheck,
		IncludePrereleases: input.IncludePrereleases,
		MirrorURL:          mirror,
	}

	s.settingsMu.Lock()
	st := s.settingsStore
	updated := s.settings.Clone()
	updated.Updates = next
	if st != nil {
		if err := st.SaveSettings(updated); err != nil {
			s.settingsMu.Unlock()
			return UpdateSettingsDTO{}, err
		}
	}
	s.settings = updated
	s.settingsMu.Unlock()

	return UpdateSettingsDTO{
		AutoCheck:          next.AutoCheck,
		IncludePrereleases: next.IncludePrereleases,
		MirrorURL:          next.MirrorURL,
	}, nil
}

// CheckForUpdate queries public GitHub Releases over anonymous HTTPS (zero Git
// or user credentials required) and reports whether a newer binary is available.
func (s *Service) CheckForUpdate(includePrereleases bool) (UpdateCheckResult, error) {
	prefs := s.GetUpdateSettings()
	client := &http.Client{Timeout: 8 * time.Second}
	return checkForUpdateWithClient(client, defaultGitHubReleasesAPI, prefs.MirrorURL, version.Version, includePrereleases)
}

func checkForUpdateWithClient(
	client *http.Client,
	releasesAPIURL string,
	mirrorBase string,
	currentVersion string,
	includePrereleases bool,
) (UpdateCheckResult, error) {
	res := UpdateCheckResult{CurrentVersion: currentVersion}

	req, err := http.NewRequest(http.MethodGet, releasesAPIURL, nil)
	if err != nil {
		return res, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Kustos/"+currentVersion)

	resp, err := client.Do(req)
	if err != nil {
		return res, fmt.Errorf("check for updates: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return res, fmt.Errorf("update server returned HTTP %d", resp.StatusCode)
	}

	var releases []githubRelease
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2*1024*1024)).Decode(&releases); err != nil {
		return res, fmt.Errorf("parse release metadata: %w", err)
	}

	var best *githubRelease
	for i := range releases {
		rel := &releases[i]
		if rel.Draft {
			continue
		}
		if rel.Prerelease && !includePrereleases {
			continue
		}
		if best == nil || compareSemver(rel.TagName, best.TagName) > 0 {
			best = rel
		}
	}

	if best == nil {
		res.LatestVersion = currentVersion
		return res, nil
	}

	res.LatestVersion = strings.TrimPrefix(strings.TrimSpace(best.TagName), "v")
	res.Prerelease = best.Prerelease
	res.ReleaseURL = best.HTMLURL
	res.Notes = strings.TrimSpace(best.Body)
	res.PublishedAt = best.PublishedAt
	res.Available = compareSemver(best.TagName, currentVersion) > 0

	for _, asset := range best.Assets {
		lower := strings.ToLower(asset.Name)
		if lower == "kustos.exe" {
			res.AssetName = asset.Name
			res.AssetSize = asset.Size
			res.DownloadURL = rewriteWithMirror(asset.BrowserDownloadURL, mirrorBase)
		} else if lower == "kustos.exe.sha256" || lower == "sha256sums.txt" {
			res.ChecksumURL = rewriteWithMirror(asset.BrowserDownloadURL, mirrorBase)
		}
	}

	return res, nil
}

func rewriteWithMirror(rawURL, mirrorBase string) string {
	mirror := strings.TrimRight(strings.TrimSpace(mirrorBase), "/")
	if mirror == "" || rawURL == "" {
		return rawURL
	}
	return mirror + "/" + rawURL
}

// ApplyUpdate downloads the release binary, mandatorily verifies its SHA-256
// checksum, atomically swaps the running executable, and relaunches Kustos.
func (s *Service) ApplyUpdate(downloadURL, checksumURL string) (UpdateApplyResult, error) {
	if err := validateHTTPSURL(downloadURL, false); err != nil {
		return UpdateApplyResult{}, fmt.Errorf("invalid download URL: %w", err)
	}
	if err := validateHTTPSURL(checksumURL, false); err != nil {
		return UpdateApplyResult{}, fmt.Errorf("checksum URL is required for verified updates: %w", err)
	}

	exePath, err := os.Executable()
	if err != nil {
		return UpdateApplyResult{}, fmt.Errorf("locate current executable: %w", err)
	}
	exePath, _ = filepath.EvalSymlinks(exePath)

	client := &http.Client{Timeout: 120 * time.Second}
	digest, err := downloadVerifyAndSwap(client, downloadURL, checksumURL, exePath)
	if err != nil {
		return UpdateApplyResult{}, err
	}

	cmd := exec.Command(exePath)
	if err := cmd.Start(); err != nil {
		return UpdateApplyResult{
			Applied:    true,
			Restarting: false,
			SHA256:     digest,
			Message:    "Update applied; please relaunch Kustos manually.",
		}, nil
	}

	// Exit shortly after returning the RPC result so the UI receives confirmation.
	go func() {
		time.Sleep(350 * time.Millisecond)
		os.Exit(0)
	}()

	return UpdateApplyResult{
		Applied:    true,
		Restarting: true,
		SHA256:     digest,
		Message:    "Update verified and applied. Restarting Kustos…",
	}, nil
}

func validateHTTPSURL(raw string, allowLocalHTTP bool) error {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Host == "" {
		return errors.New("malformed URL")
	}
	if parsed.Scheme == "https" {
		return nil
	}
	if allowLocalHTTP && parsed.Scheme == "http" && (strings.HasPrefix(parsed.Host, "127.0.0.1") || strings.HasPrefix(parsed.Host, "localhost")) {
		return nil
	}
	return errors.New("only HTTPS update URLs are allowed")
}

func downloadVerifyAndSwap(client *http.Client, downloadURL, checksumURL, targetExePath string) (string, error) {
	expectedHash, err := fetchExpectedSHA256(client, checksumURL, filepath.Base(targetExePath))
	if err != nil {
		return "", err
	}

	dir := filepath.Dir(targetExePath)
	tmpFile, err := os.CreateTemp(dir, "kustos-update-*.tmp")
	if err != nil {
		return "", fmt.Errorf("create staging file: %w", err)
	}
	tmpPath := tmpFile.Name()
	cleanupTmp := true
	defer func() {
		if cleanupTmp {
			_ = os.Remove(tmpPath)
		}
	}()

	req, err := http.NewRequest(http.MethodGet, downloadURL, nil)
	if err != nil {
		_ = tmpFile.Close()
		return "", err
	}
	req.Header.Set("User-Agent", "Kustos/"+version.Version)

	resp, err := client.Do(req)
	if err != nil {
		_ = tmpFile.Close()
		return "", fmt.Errorf("download update binary: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		_ = tmpFile.Close()
		return "", fmt.Errorf("download returned HTTP %d", resp.StatusCode)
	}

	hasher := sha256.New()
	written, err := io.Copy(io.MultiWriter(tmpFile, hasher), io.LimitReader(resp.Body, maxUpdaterBinaryBytes+1))
	if closeErr := tmpFile.Close(); err == nil && closeErr != nil {
		err = closeErr
	}
	if err != nil {
		return "", fmt.Errorf("write staged binary: %w", err)
	}
	if written == 0 || written > maxUpdaterBinaryBytes {
		return "", fmt.Errorf("unexpected update binary size (%d bytes)", written)
	}

	actualHash := hex.EncodeToString(hasher.Sum(nil))
	if !strings.EqualFold(actualHash, expectedHash) {
		return "", fmt.Errorf("SHA-256 verification failed (expected %s, got %s)", expectedHash, actualHash)
	}

	oldPath := targetExePath + ".old"
	_ = os.Remove(oldPath)

	if err := os.Rename(targetExePath, oldPath); err != nil {
		return "", fmt.Errorf("backup running executable: %w", err)
	}
	if err := os.Rename(tmpPath, targetExePath); err != nil {
		// Roll back to previous executable if swap fails.
		_ = os.Rename(oldPath, targetExePath)
		return "", fmt.Errorf("install verified executable: %w", err)
	}

	cleanupTmp = false
	return actualHash, nil
}

func fetchExpectedSHA256(client *http.Client, checksumURL, binaryName string) (string, error) {
	req, err := http.NewRequest(http.MethodGet, checksumURL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "Kustos/"+version.Version)

	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("download SHA-256 checksum: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("checksum download returned HTTP %d", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
	if err != nil {
		return "", fmt.Errorf("read checksum file: %w", err)
	}
	return parseSHA256File(string(body), binaryName)
}

func parseSHA256File(content, binaryName string) (string, error) {
	lines := strings.Split(content, "\n")
	var firstValid string
	targetLower := strings.ToLower(binaryName)
	for _, raw := range lines {
		line := strings.TrimSpace(raw)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) == 0 {
			continue
		}
		candidate := strings.ToLower(strings.TrimPrefix(fields[0], "sha256:"))
		if len(candidate) != 64 {
			continue
		}
		if _, err := hex.DecodeString(candidate); err != nil {
			continue
		}
		if firstValid == "" {
			firstValid = candidate
		}
		if len(fields) >= 2 {
			fileRef := strings.ToLower(strings.TrimPrefix(fields[1], "*"))
			if fileRef == targetLower || strings.HasSuffix(fileRef, "/"+targetLower) || strings.HasSuffix(fileRef, "kustos.exe") {
				return candidate, nil
			}
		}
	}
	if firstValid != "" {
		return firstValid, nil
	}
	return "", errors.New("no valid SHA-256 digest found in checksum file")
}

type parsedSemver struct {
	major int
	minor int
	patch int
	pre   string
}

func parseSemver(raw string) parsedSemver {
	clean := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(raw), "v"))
	if idx := strings.IndexByte(clean, '+'); idx >= 0 {
		clean = clean[:idx]
	}
	var pre string
	if idx := strings.IndexByte(clean, '-'); idx >= 0 {
		pre = clean[idx+1:]
		clean = clean[:idx]
	}
	parts := strings.Split(clean, ".")
	var out parsedSemver
	if len(parts) > 0 {
		out.major, _ = strconv.Atoi(parts[0])
	}
	if len(parts) > 1 {
		out.minor, _ = strconv.Atoi(parts[1])
	}
	if len(parts) > 2 {
		out.patch, _ = strconv.Atoi(parts[2])
	}
	out.pre = pre
	return out
}

// compareSemver returns >0 if a > b, <0 if a < b, and 0 if equal.
func compareSemver(aRaw, bRaw string) int {
	a := parseSemver(aRaw)
	b := parseSemver(bRaw)
	if a.major != b.major {
		return cmpInt(a.major, b.major)
	}
	if a.minor != b.minor {
		return cmpInt(a.minor, b.minor)
	}
	if a.patch != b.patch {
		return cmpInt(a.patch, b.patch)
	}
	if a.pre == b.pre {
		return 0
	}
	// Stable release > pre-release of same major.minor.patch.
	if a.pre == "" {
		return 1
	}
	if b.pre == "" {
		return -1
	}
	aParts := strings.Split(a.pre, ".")
	bParts := strings.Split(b.pre, ".")
	maxLen := len(aParts)
	if len(bParts) > maxLen {
		maxLen = len(bParts)
	}
	for i := 0; i < maxLen; i++ {
		if i >= len(aParts) {
			return -1
		}
		if i >= len(bParts) {
			return 1
		}
		ai, aErr := strconv.Atoi(aParts[i])
		bi, bErr := strconv.Atoi(bParts[i])
		if aErr == nil && bErr == nil {
			if ai != bi {
				return cmpInt(ai, bi)
			}
		} else if aParts[i] != bParts[i] {
			if aParts[i] < bParts[i] {
				return -1
			}
			return 1
		}
	}
	return 0
}

func cmpInt(a, b int) int {
	if a < b {
		return -1
	}
	if a > b {
		return 1
	}
	return 0
}
