package app

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	windowsplatform "kustos/internal/platform/windows"
)

// RelocationSuggestion describes a heavy cache or package store currently on
// the system drive along with a safe, user-controlled way to relocate it.
type RelocationSuggestion struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	CurrentPath     string `json:"currentPath"`
	Bytes           int64  `json:"bytes"`
	Files           int    `json:"files"`
	SuggestedTarget string `json:"suggestedTarget,omitempty"`
	EnvVar          string `json:"envVar,omitempty"`
	Command         string `json:"command"`
	Rationale       string `json:"rationale"`
}

type relocationSpec struct {
	id        string
	name      string
	pathFn    func() string
	targetSub string
	envVar    string
	cmdFn     func(target string) string
	rationale string
}

const (
	relocationMinBytes  = 50 * 1024 * 1024 // 50 MB threshold
	relocationMaxFiles  = 80000
	relocationTimeout   = 4 * time.Second
)

// RelocationSuggestions inspects well-known developer and AI package caches on
// the system drive and recommends relocation commands when significant space is
// consumed there. It is strictly read-only and never modifies environment
// variables or moves files automatically.
func (s *Service) RelocationSuggestions() ([]RelocationSuggestion, error) {
	volumes, _ := windowsplatform.ListVolumeUsage()
	targetDrive := pickRelocationDrive(volumes)
	return collectRelocationSuggestions(context.Background(), defaultRelocationSpecs(), targetDrive, relocationMinBytes)
}

func pickRelocationDrive(volumes []windowsplatform.VolumeUsage) string {
	bestDrive := ""
	var bestFree uint64
	for _, v := range volumes {
		if v.DriveType != "Fixed" {
			continue
		}
		upper := strings.ToUpper(v.MountPoint)
		if strings.HasPrefix(upper, "C:") {
			continue
		}
		if v.FreeBytes > bestFree {
			bestFree = v.FreeBytes
			bestDrive = strings.TrimRight(v.MountPoint, `\/`)
		}
	}
	return bestDrive
}

func defaultRelocationSpecs() []relocationSpec {
	localAppData := os.Getenv("LOCALAPPDATA")
	userProfile := os.Getenv("USERPROFILE")
	joinIf := func(base string, elems ...string) string {
		if strings.TrimSpace(base) == "" {
			return ""
		}
		return filepath.Join(append([]string{base}, elems...)...)
	}

	psWrap := func(target, action, label string) string {
		return `New-Item -ItemType Directory -Force -Path "` + target + `" | Out-Null; ` + action + `; Write-Host "Done! ` + label + ` -> ` + target + `. Restart your terminal/app, then clean the old C: folder in Kustos." -ForegroundColor Green`
	}

	return []relocationSpec{
		{
			id:        "reloc.npm",
			name:      "npm cache",
			pathFn:    func() string { return joinIf(localAppData, "npm-cache") },
			targetSub: `Caches\npm-cache`,
			envVar:    "NPM_CONFIG_CACHE",
			cmdFn:     func(t string) string { return psWrap(t, `npm.cmd config set cache "`+t+`"`, "npm cache") },
			rationale: "Moves future npm downloads off Drive C without breaking installed projects.",
		},
		{
			id:        "reloc.pnpm",
			name:      "pnpm store",
			pathFn:    func() string { return joinIf(localAppData, "pnpm", "store") },
			targetSub: `Caches\pnpm-store`,
			envVar:    "PNPM_HOME",
			cmdFn:     func(t string) string { return psWrap(t, `pnpm.cmd config set store-dir "`+t+`"`, "pnpm store") },
			rationale: "Relocates pnpm's content-addressable package store to a larger drive.",
		},
		{
			id:        "reloc.pip",
			name:      "pip cache",
			pathFn:    func() string { return joinIf(localAppData, "pip", "Cache") },
			targetSub: `Caches\pip`,
			envVar:    "PIP_CACHE_DIR",
			cmdFn: func(t string) string {
				return psWrap(t, `[Environment]::SetEnvironmentVariable("PIP_CACHE_DIR", "`+t+`", "User")`, "PIP_CACHE_DIR")
			},
			rationale: "Stores Python wheel downloads on another drive so Drive C stays clear.",
		},
		{
			id:        "reloc.uv",
			name:      "uv cache",
			pathFn:    func() string { return joinIf(localAppData, "uv", "cache") },
			targetSub: `Caches\uv`,
			envVar:    "UV_CACHE_DIR",
			cmdFn: func(t string) string {
				return psWrap(t, `[Environment]::SetEnvironmentVariable("UV_CACHE_DIR", "`+t+`", "User")`, "UV_CACHE_DIR")
			},
			rationale: "Redirects uv Python package caches off Drive C.",
		},
		{
			id:        "reloc.go-mod",
			name:      "Go module cache",
			pathFn:    func() string { return joinIf(userProfile, "go", "pkg", "mod") },
			targetSub: `Caches\go-mod`,
			envVar:    "GOMODCACHE",
			cmdFn:     func(t string) string { return psWrap(t, `go env -w GOMODCACHE="`+t+`"`, "GOMODCACHE") },
			rationale: "Moves downloaded Go modules off Drive C whilst keeping Go builds fast.",
		},
		{
			id:        "reloc.go-build",
			name:      "Go build cache",
			pathFn:    func() string { return joinIf(localAppData, "go-build") },
			targetSub: `Caches\go-build`,
			envVar:    "GOCACHE",
			cmdFn:     func(t string) string { return psWrap(t, `go env -w GOCACHE="`+t+`"`, "GOCACHE") },
			rationale: "Keeps Go's compiled build artefacts off the system drive.",
		},
		{
			id:        "reloc.cargo",
			name:      "Cargo (Rust) cache",
			pathFn:    func() string { return joinIf(userProfile, ".cargo") },
			targetSub: `Caches\cargo`,
			envVar:    "CARGO_HOME",
			cmdFn: func(t string) string {
				return psWrap(t, `[Environment]::SetEnvironmentVariable("CARGO_HOME", "`+t+`", "User")`, "CARGO_HOME")
			},
			rationale: "Relocates Rust crates and registry caches to a drive with more room.",
		},
		{
			id:        "reloc.gradle",
			name:      "Gradle cache",
			pathFn:    func() string { return joinIf(userProfile, ".gradle") },
			targetSub: `Caches\gradle`,
			envVar:    "GRADLE_USER_HOME",
			cmdFn: func(t string) string {
				return psWrap(t, `[Environment]::SetEnvironmentVariable("GRADLE_USER_HOME", "`+t+`", "User")`, "GRADLE_USER_HOME")
			},
			rationale: "Moves JVM/Android Gradle wrapper and dependency caches off Drive C.",
		},
		{
			id:        "reloc.nuget",
			name:      "NuGet global packages",
			pathFn:    func() string { return joinIf(userProfile, ".nuget", "packages") },
			targetSub: `Caches\nuget-packages`,
			envVar:    "NUGET_PACKAGES",
			cmdFn: func(t string) string {
				return psWrap(t, `[Environment]::SetEnvironmentVariable("NUGET_PACKAGES", "`+t+`", "User")`, "NUGET_PACKAGES")
			},
			rationale: "Relocates .NET NuGet packages without breaking project restores.",
		},
		{
			id:        "reloc.huggingface",
			name:      "Hugging Face model cache",
			pathFn:    func() string { return joinIf(userProfile, ".cache", "huggingface") },
			targetSub: `AI-Caches\huggingface`,
			envVar:    "HF_HOME",
			cmdFn: func(t string) string {
				return psWrap(t, `[Environment]::SetEnvironmentVariable("HF_HOME", "`+t+`", "User")`, "HF_HOME")
			},
			rationale: "AI model weights often consume tens of gigabytes and are best stored on a secondary drive.",
		},
		{
			id:        "reloc.ollama",
			name:      "Ollama models",
			pathFn:    func() string { return joinIf(userProfile, ".ollama", "models") },
			targetSub: `AI-Caches\ollama-models`,
			envVar:    "OLLAMA_MODELS",
			cmdFn: func(t string) string {
				return psWrap(t, `[Environment]::SetEnvironmentVariable("OLLAMA_MODELS", "`+t+`", "User")`, "OLLAMA_MODELS")
			},
			rationale: "Local LLM weights grow quickly and can be relocated safely via OLLAMA_MODELS.",
		},
	}
}

func collectRelocationSuggestions(parent context.Context, specs []relocationSpec, targetDrive string, minBytes int64) ([]RelocationSuggestion, error) {
	ctx, cancel := context.WithTimeout(parent, relocationTimeout)
	defer cancel()

	suggestions := make([]RelocationSuggestion, 0, len(specs))
	for _, spec := range specs {
		if ctx.Err() != nil {
			break
		}
		dir := spec.pathFn()
		if dir == "" {
			continue
		}
		info, err := os.Stat(dir)
		if err != nil || !info.IsDir() {
			continue
		}
		bytes, files := measureDirBounded(ctx, dir, relocationMaxFiles)
		if bytes < minBytes {
			continue
		}
		target := ""
		if targetDrive != "" {
			target = filepath.Join(targetDrive+`\`, spec.targetSub)
		} else {
			target = filepath.Join(`D:\`, spec.targetSub)
		}
		suggestions = append(suggestions, RelocationSuggestion{
			ID:              spec.id,
			Name:            spec.name,
			CurrentPath:     dir,
			Bytes:           bytes,
			Files:           files,
			SuggestedTarget: target,
			EnvVar:          spec.envVar,
			Command:         spec.cmdFn(target),
			Rationale:       spec.rationale,
		})
	}

	sort.Slice(suggestions, func(i, j int) bool {
		if suggestions[i].Bytes != suggestions[j].Bytes {
			return suggestions[i].Bytes > suggestions[j].Bytes
		}
		return suggestions[i].ID < suggestions[j].ID
	})
	return suggestions, nil
}

func measureDirBounded(ctx context.Context, root string, maxFiles int) (int64, int) {
	var totalBytes int64
	var totalFiles int

	var walk func(dir string)
	walk = func(dir string) {
		if ctx.Err() != nil || totalFiles >= maxFiles {
			return
		}
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		for _, entry := range entries {
			if ctx.Err() != nil || totalFiles >= maxFiles {
				return
			}
			typ := entry.Type()
			if typ&fs.ModeSymlink != 0 || typ&fs.ModeIrregular != 0 {
				continue
			}
			full := filepath.Join(dir, entry.Name())
			if entry.IsDir() {
				walk(full)
				continue
			}
			info, err := entry.Info()
			if err != nil {
				continue
			}
			if info.Size() > 0 {
				totalBytes += info.Size()
			}
			totalFiles++
		}
	}

	walk(root)
	return totalBytes, totalFiles
}
