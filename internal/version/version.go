// Package version centralises build metadata for Kustos.
//
// Release builds can inject values with:
//
//	go build -ldflags "-X kustos/internal/version.Version=1.2.3 -X kustos/internal/version.Commit=<sha> -X kustos/internal/version.BuildDate=<date>"
package version

import "fmt"

var (
	// Version is the application version. Keep it in sync with build/config.yml
	// and CHANGELOG.md when cutting a release.
	Version = "0.1.0"
	// Commit is the source revision, injected by release builds.
	Commit = "dev"
	// BuildDate is the UTC build timestamp, injected by release builds.
	BuildDate = "unknown"
)

// String returns a compact human-readable build version.
func String() string {
	return fmt.Sprintf("%s (%s, %s)", Version, Commit, BuildDate)
}
