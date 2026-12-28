// Package version centralises build metadata for Kustos.
//
// Release builds can inject values with:
//
//	go build -ldflags "-X kustos/internal/version.Version=1.2.3 -X kustos/internal/version.Commit=<sha> -X kustos/internal/version.BuildDate=<date>"
package version

import (
	"fmt"
	"os"
	"runtime/debug"
	"time"
)

var (
	// Version is the application version. Keep it in sync with build/config.yml
	// and CHANGELOG.md when cutting a release.
	Version = "0.2.0-beta.3"
	// Commit is the source revision, injected by release builds.
	Commit = "dev"
	// BuildDate is the UTC build timestamp, injected by release builds.
	BuildDate = "unknown"
)

func init() {
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, setting := range info.Settings {
			switch setting.Key {
			case "vcs.revision":
				if Commit == "dev" && len(setting.Value) >= 7 {
					Commit = setting.Value[:7]
				}
			case "vcs.time":
				if BuildDate == "unknown" && setting.Value != "" {
					if parsed, err := time.Parse(time.RFC3339, setting.Value); err == nil {
						BuildDate = parsed.UTC().Format("2006-01-02 15:04 UTC")
					} else {
						BuildDate = setting.Value
					}
				}
			}
		}
	}
	if BuildDate == "unknown" {
		if exe, err := os.Executable(); err == nil {
			if stat, err := os.Stat(exe); err == nil {
				BuildDate = stat.ModTime().UTC().Format("2006-01-02 15:04 UTC")
			}
		}
	}
}

// String returns a compact human-readable build version.
func String() string {
	return fmt.Sprintf("%s (%s, %s)", Version, Commit, BuildDate)
}
