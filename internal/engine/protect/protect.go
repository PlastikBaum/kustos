// Package protect defines Kustos' hard protection policy.
//
// Protection is enforced by the engine and cannot be overridden by a Regelwerk
// preset. Rules may be conservative or aggressive, but they never get to
// declare a protected volume root or system structure safe to delete.
package protect

import (
	"os"
	"path/filepath"
	"strings"

	"kustos/internal/engine/paths"
)

// Policy is an immutable set of protected roots, file names, path segments and
// file extensions.
type Policy struct {
	roots      []string
	names      map[string]struct{}
	segments   map[string]struct{}
	extensions map[string]struct{}
}

// New builds a policy from explicit roots, protected file names and protected
// path segments. Roots include their descendants.
func New(roots, names, segments []string) *Policy {
	return newPolicy(roots, names, segments, nil)
}

func newPolicy(roots, names, segments, extensions []string) *Policy {
	normalizedRoots := make([]string, 0, len(roots))
	for _, root := range roots {
		root = strings.TrimSpace(root)
		if root == "" {
			continue
		}
		normalizedRoots = append(normalizedRoots, paths.Key(root))
	}

	normalizedNames := make(map[string]struct{}, len(names))
	for _, name := range names {
		name = strings.ToLower(strings.TrimSpace(name))
		if name != "" {
			normalizedNames[name] = struct{}{}
		}
	}
	normalizedSegments := make(map[string]struct{}, len(segments))
	for _, segment := range segments {
		segment = strings.ToLower(strings.TrimSpace(segment))
		if segment != "" {
			normalizedSegments[segment] = struct{}{}
		}
	}
	normalizedExtensions := make(map[string]struct{}, len(extensions))
	for _, extension := range extensions {
		extension = strings.ToLower(strings.TrimSpace(extension))
		if extension == "" {
			continue
		}
		if extension[0] != '.' {
			extension = "." + extension
		}
		normalizedExtensions[extension] = struct{}{}
	}
	return &Policy{
		roots:      normalizedRoots,
		names:      normalizedNames,
		segments:   normalizedSegments,
		extensions: normalizedExtensions,
	}
}

// WithExtensions returns a new policy with the built-in protections plus the
// requested file extensions. It never removes existing protection.
func (p *Policy) WithExtensions(extensions []string) *Policy {
	return newPolicy(
		p.roots,
		mapKeys(p.names),
		mapKeys(p.segments),
		append(mapKeys(p.extensions), extensions...),
	)
}

func mapKeys(values map[string]struct{}) []string {
	result := make([]string, 0, len(values))
	for value := range values {
		result = append(result, value)
	}
	return result
}

// Default returns the built-in hard protection policy.
func Default() *Policy {
	var roots []string
	add := func(parts ...string) {
		for _, part := range parts {
			if strings.TrimSpace(part) != "" {
				roots = append(roots, part)
			}
		}
	}

	systemRoot := os.Getenv("SystemRoot")
	if systemRoot == "" {
		systemRoot = os.Getenv("WINDIR")
	}
	if systemRoot != "" {
		add(
			filepath.Join(systemRoot, "System32"),
			filepath.Join(systemRoot, "SysWOW64"),
			filepath.Join(systemRoot, "WinSxS"),
			filepath.Join(systemRoot, "Boot"),
			filepath.Join(systemRoot, "servicing"),
			filepath.Join(systemRoot, "SystemApps"),
			filepath.Join(systemRoot, "Prefetch"),
			filepath.Join(systemRoot, "Fonts"),
			filepath.Join(systemRoot, "Installer"),
			filepath.Join(systemRoot, "SoftwareDistribution"),
		)
	}
	for _, envName := range []string{"ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"} {
		add(os.Getenv(envName))
	}
	if programData := os.Getenv("ProgramData"); programData != "" {
		add(filepath.Join(programData, "Package Cache"))
	}
	if systemDrive := os.Getenv("SystemDrive"); systemDrive != "" {
		add(filepath.Join(systemDrive+string(os.PathSeparator), "Recovery"))
	}

	return New(
		roots,
		[]string{"pagefile.sys", "hiberfil.sys", "swapfile.sys", "bootmgr", "bootnxt"},
		[]string{"$Recycle.Bin", "System Volume Information"},
	)
}

// IsProtected reports whether path is a protected root, a protected file name,
// inside a protected path segment, or a filesystem/volume root.
func (p *Policy) IsProtected(path string) bool {
	if strings.TrimSpace(path) == "" {
		return true
	}
	cleaned := filepath.Clean(path)
	if isVolumeRoot(cleaned) {
		return true
	}

	key := paths.Key(cleaned)
	base := strings.ToLower(filepath.Base(cleaned))
	if _, ok := p.names[base]; ok {
		return true
	}
	if extension := strings.ToLower(filepath.Ext(cleaned)); extension != "" {
		if _, ok := p.extensions[extension]; ok {
			return true
		}
	}

	for _, segment := range splitSegments(cleaned) {
		if _, ok := p.segments[strings.ToLower(segment)]; ok {
			return true
		}
	}

	separator := string(os.PathSeparator)
	for _, root := range p.roots {
		if key == root || strings.HasPrefix(key, root+separator) {
			return true
		}
	}
	return false
}

func isVolumeRoot(path string) bool {
	volume := filepath.VolumeName(path)
	rest := strings.TrimPrefix(path, volume)
	return rest == "" || rest == string(os.PathSeparator)
}

func splitSegments(path string) []string {
	normalized := strings.ReplaceAll(path, "\\", "/")
	raw := strings.Split(normalized, "/")
	result := make([]string, 0, len(raw))
	for _, segment := range raw {
		if segment != "" {
			result = append(result, segment)
		}
	}
	return result
}
