package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestCompareSemver(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"v0.2.0-beta.2", "v0.2.0-beta.1", 1},
		{"v0.2.0", "v0.2.0-beta.2", 1},
		{"v0.2.0-beta.2", "v0.2.0-beta.10", -1},
		{"0.2.0-beta.2", "v0.2.0-beta.2", 0},
		{"v0.3.0", "v0.2.9", 1},
		{"v0.1.0", "v0.2.0-beta.1", -1},
	}
	for _, tc := range cases {
		got := compareSemver(tc.a, tc.b)
		if got != tc.want {
			t.Fatalf("compareSemver(%q, %q) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestCheckForUpdateFiltersPrereleases(t *testing.T) {
	releases := []githubRelease{
		{
			TagName:    "v0.2.0-beta.3",
			Prerelease: true,
			HTMLURL:    "https://github.com/PlastikBaum/kustos/releases/tag/v0.2.0-beta.3",
			Body:       "Beta 3 notes",
			Assets: []githubAsset{
				{Name: "kustos.exe", Size: 12000000, BrowserDownloadURL: "https://example.com/kustos.exe"},
				{Name: "kustos.exe.sha256", Size: 78, BrowserDownloadURL: "https://example.com/kustos.exe.sha256"},
			},
		},
		{
			TagName:    "v0.1.0",
			Prerelease: false,
			HTMLURL:    "https://github.com/PlastikBaum/kustos/releases/tag/v0.1.0",
			Assets: []githubAsset{
				{Name: "kustos.exe", Size: 11000000, BrowserDownloadURL: "https://example.com/old.exe"},
			},
		},
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(releases)
	}))
	defer srv.Close()

	// Stable channel ignores prerelease
	stableRes, err := checkForUpdateWithClient(srv.Client(), srv.URL, "", "0.1.0", false)
	if err != nil {
		t.Fatalf("stable check failed: %v", err)
	}
	if stableRes.Available {
		t.Fatalf("expected no stable update, got %+v", stableRes)
	}

	// Beta channel finds v0.2.0-beta.3
	betaRes, err := checkForUpdateWithClient(srv.Client(), srv.URL, "", "0.2.0-beta.2", true)
	if err != nil {
		t.Fatalf("beta check failed: %v", err)
	}
	if !betaRes.Available || betaRes.LatestVersion != "0.2.0-beta.3" || betaRes.ChecksumURL == "" {
		t.Fatalf("unexpected beta result: %+v", betaRes)
	}
}

func TestDownloadVerifyAndSwap(t *testing.T) {
	newPayload := []byte("MZ-new-kustos-binary-payload-v2")
	sum := sha256.Sum256(newPayload)
	validHex := hex.EncodeToString(sum[:])

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/kustos.exe":
			_, _ = w.Write(newPayload)
		case "/good.sha256":
			_, _ = w.Write([]byte(validHex + "  kustos.exe\n"))
		case "/bad.sha256":
			_, _ = w.Write([]byte("0000000000000000000000000000000000000000000000000000000000000000  kustos.exe\n"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dir := t.TempDir()
	exePath := filepath.Join(dir, "kustos.exe")
	if err := os.WriteFile(exePath, []byte("MZ-old-binary"), 0o755); err != nil {
		t.Fatal(err)
	}

	// 1. Bad checksum must be rejected and leave original intact
	if _, err := downloadVerifyAndSwap(srv.Client(), srv.URL+"/kustos.exe", srv.URL+"/bad.sha256", exePath); err == nil {
		t.Fatal("expected SHA-256 mismatch error")
	}
	afterFail, _ := os.ReadFile(exePath)
	if string(afterFail) != "MZ-old-binary" {
		t.Fatalf("original binary was modified on checksum failure: %q", string(afterFail))
	}

	// 2. Valid checksum swaps atomically and leaves .old backup
	gotHash, err := downloadVerifyAndSwap(srv.Client(), srv.URL+"/kustos.exe", srv.URL+"/good.sha256", exePath)
	if err != nil {
		t.Fatalf("valid swap failed: %v", err)
	}
	if gotHash != validHex {
		t.Fatalf("hash mismatch: got %s, want %s", gotHash, validHex)
	}
	afterSwap, _ := os.ReadFile(exePath)
	if string(afterSwap) != string(newPayload) {
		t.Fatalf("swapped binary content mismatch: %q", string(afterSwap))
	}
	oldBackup, _ := os.ReadFile(exePath + ".old")
	if string(oldBackup) != "MZ-old-binary" {
		t.Fatalf("expected .old backup to contain previous binary, got %q", string(oldBackup))
	}
}
