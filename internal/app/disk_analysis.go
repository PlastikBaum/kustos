package app

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"kustos/internal/kernel"
)

// DiskCategoryUsage summarises disk space consumed by one logical file category
// or universal technical file type.
type DiskCategoryUsage struct {
	ID      string  `json:"id"`
	Label   string  `json:"label"`
	Bytes   int64   `json:"bytes"`
	Files   int     `json:"files"`
	Percent float64 `json:"percent"`
}

// DiskExtensionUsage summarises disk space consumed by one exact file extension
// (for example ".blk", ".mp4", or "(no extension)").
type DiskExtensionUsage struct {
	Ext     string  `json:"ext"`
	Bytes   int64   `json:"bytes"`
	Files   int     `json:"files"`
	Percent float64 `json:"percent"`
}

// DiskFolderUsage represents a direct child folder inside an analysed path.
type DiskFolderUsage struct {
	Path  string `json:"path"`
	Name  string `json:"name"`
	Bytes int64  `json:"bytes"`
	Files int    `json:"files"`
}

// DiskFileUsage represents one large file discovered during volume/folder analysis.
type DiskFileUsage struct {
	Path        string    `json:"path"`
	Name        string    `json:"name"`
	Category    string    `json:"category"`
	ContentType string    `json:"contentType,omitempty"`
	Extension   string    `json:"extension,omitempty"`
	Bytes       int64     `json:"bytes"`
	Modified    time.Time `json:"modified"`
}

// DiskAnalysisProgress is emitted periodically while AnalyseVolume walks a drive.
type DiskAnalysisProgress struct {
	MountPoint  string `json:"mountPoint"`
	Files       int64  `json:"files"`
	Dirs        int64  `json:"dirs"`
	Bytes       int64  `json:"bytes"`
	CurrentPath string `json:"currentPath,omitempty"`
}

// DiskAnalysis is a read-only breakdown for one volume or subfolder, computing
// universal technical types, exact extensions, and conservative high-level
// domains in a single deterministic pass.
type DiskAnalysis struct {
	MountPoint    string               `json:"mountPoint"`
	Categories    []DiskCategoryUsage  `json:"categories"`
	ContentTypes  []DiskCategoryUsage  `json:"contentTypes,omitempty"`
	TopExtensions []DiskExtensionUsage `json:"topExtensions,omitempty"`
	TopFolders    []DiskFolderUsage    `json:"topFolders,omitempty"`
	LargestFiles  []DiskFileUsage      `json:"largestFiles,omitempty"`
	ScannedBytes  int64                `json:"scannedBytes"`
	ScannedFiles  int                  `json:"scannedFiles"`
	SkippedDirs   int                  `json:"skippedDirs"`
	Partial       bool                 `json:"partial"`
	Cancelled     bool                 `json:"cancelled,omitempty"`
	DurationMs    int64                `json:"durationMs"`
}

const (
	diskAnalysisTimeout       = 30 * time.Second
	diskAnalysisMaxFiles      = 1000000
	diskAnalysisMaxTopFiles   = 50
	diskAnalysisMaxFolders    = 8
	diskAnalysisMaxExtensions = 12
)

type categoryMeta struct {
	id    string
	label string
}

// High-level domain buckets (conservative, opt-in Domain view).
var diskCategoryOrder = []categoryMeta{
	{id: "system", label: "System & Windows"},
	{id: "games", label: "Games"},
	{id: "apps", label: "Apps & Programmes"},
	{id: "dev", label: "Developer & Caches"},
	{id: "media", label: "Media (Photos, Video, Audio)"},
	{id: "docs", label: "Documents & Office"},
	{id: "archives", label: "Archives & Disk Images"},
	{id: "other", label: "Other files"},
}

// Universal, domain-agnostic technical file types (deterministic default Type view).
var contentTypeOrder = []categoryMeta{
	{id: "caches", label: "Caches, Logs & Temp"},
	{id: "video", label: "Video & Animation"},
	{id: "audio", label: "Audio & Voice"},
	{id: "images", label: "Images & Textures"},
	{id: "packages", label: "Packages & Asset Bundles"},
	{id: "archives", label: "Archives, Disk Images & VMs"},
	{id: "data", label: "Models, Databases & Datasets"},
	{id: "design", label: "3D, CAD & Design"},
	{id: "binaries", label: "Executables & Libraries"},
	{id: "docs", label: "Documents, Code & Config"},
	{id: "other", label: "Other / Raw Binary"},
}

// AnalyseVolume performs a bounded, read-only breakdown of a mounted drive or
// subfolder without following symlinks or reparse points.
func (s *Service) AnalyseVolume(mountPoint string) (DiskAnalysis, error) {
	return s.AnalyseVolumeWithProgress(mountPoint, nil)
}

// CancelDiskAnalysis requests cooperative cancellation of the currently active
// disk storage analysis, if any.
func (s *Service) CancelDiskAnalysis() error {
	if s.cancels != nil {
		s.cancels.Cancel("disk-analysis")
	}
	return nil
}

// AnalyseVolumeWithProgress performs a parallel, cancellable read-only breakdown
// and invokes onProgress periodically (~150 ms) with live counters.
func (s *Service) AnalyseVolumeWithProgress(mountPoint string, onProgress func(DiskAnalysisProgress)) (DiskAnalysis, error) {
	cleaned := filepath.Clean(strings.TrimSpace(mountPoint))
	if cleaned == "" || cleaned == "." || !filepath.IsAbs(cleaned) {
		return DiskAnalysis{}, errors.New("an absolute volume or folder path is required")
	}
	if len(cleaned) == 2 && cleaned[1] == ':' {
		cleaned += string(os.PathSeparator)
	}

	parentCtx, cleanup := s.cancels.Register(context.Background(), "disk-analysis")
	defer cleanup()

	walker := s.diskWalker
	if walker == nil {
		walker = kernel.LocalDiskWalker{}
	}
	emit := func(p DiskAnalysisProgress) {
		s.emitEvent("kustos:disk-analysis-progress", p)
		if onProgress != nil {
			onProgress(p)
		}
	}

	analysis, err := analyseVolumePathWithWalker(parentCtx, walker, cleaned, diskAnalysisTimeout, diskAnalysisMaxFiles, emit)
	if err == nil && isVolumeRootPath(cleaned) {
		s.saveDiskAnalysisCache(cleaned, analysis)
	}
	return analysis, err
}

type dirWalkResult struct {
	catBytes     map[string]int64
	catFiles     map[string]int
	typeBytes    map[string]int64
	typeFiles    map[string]int
	extBytes     map[string]int64
	extFiles     map[string]int
	folderBytes  int64
	folderFiles  int
	folderName   string
	largestFiles []DiskFileUsage
	skippedDirs  int
	totalBytes   int64
	totalFiles   int
	partial      bool
}

func newDirWalkResult(folderName string) *dirWalkResult {
	return &dirWalkResult{
		catBytes:     make(map[string]int64, len(diskCategoryOrder)),
		catFiles:     make(map[string]int, len(diskCategoryOrder)),
		typeBytes:    make(map[string]int64, len(contentTypeOrder)),
		typeFiles:    make(map[string]int, len(contentTypeOrder)),
		extBytes:     make(map[string]int64),
		extFiles:     make(map[string]int),
		folderName:   folderName,
		largestFiles: make([]DiskFileUsage, 0, diskAnalysisMaxTopFiles+1),
	}
}

func (r *dirWalkResult) recordLarge(path, name, cat, ctype, ext string, size int64, modTime time.Time) {
	if size <= 0 {
		return
	}
	if len(r.largestFiles) == diskAnalysisMaxTopFiles && size <= r.largestFiles[len(r.largestFiles)-1].Bytes {
		return
	}
	r.largestFiles = append(r.largestFiles, DiskFileUsage{
		Path:        path,
		Name:        name,
		Category:    cat,
		ContentType: ctype,
		Extension:   ext,
		Bytes:       size,
		Modified:    modTime,
	})
	sort.Slice(r.largestFiles, func(i, j int) bool {
		if r.largestFiles[i].Bytes != r.largestFiles[j].Bytes {
			return r.largestFiles[i].Bytes > r.largestFiles[j].Bytes
		}
		return r.largestFiles[i].Path < r.largestFiles[j].Path
	})
	if len(r.largestFiles) > diskAnalysisMaxTopFiles {
		r.largestFiles = r.largestFiles[:diskAnalysisMaxTopFiles]
	}
}

func (r *dirWalkResult) recordFile(fullPath, name, domainHint string, inCacheDir bool, size int64, modTime time.Time) {
	if size < 0 {
		size = 0
	}
	ext := normaliseExtKey(name)
	cat := classifyDiskFile(domainHint, name)
	ctype := classifyContentType(inCacheDir, name, ext)

	r.catBytes[cat] += size
	r.catFiles[cat]++
	r.typeBytes[ctype] += size
	r.typeFiles[ctype]++
	r.extBytes[ext] += size
	r.extFiles[ext]++
	r.totalBytes += size
	r.totalFiles++
	r.recordLarge(fullPath, name, cat, ctype, ext, size, modTime)
	if r.folderName != "" {
		r.folderBytes += size
		r.folderFiles++
	}
}

func analyseVolumePath(parent context.Context, root string, timeout time.Duration, maxFiles int) (DiskAnalysis, error) {
	return analyseVolumePathWithWalker(parent, kernel.LocalDiskWalker{}, root, timeout, maxFiles, nil)
}

func analyseVolumePathWithWalker(parent context.Context, walker kernel.DiskWalker, root string, timeout time.Duration, maxFiles int, onProgress func(DiskAnalysisProgress)) (DiskAnalysis, error) {
	started := time.Now()
	ctx, cancel := context.WithTimeout(parent, timeout)
	defer cancel()

	rootEntries, err := walker.ReadDir(root)
	if err != nil {
		return DiskAnalysis{}, err
	}

	rootHint := rootPathHint(root)

	var atomicFiles atomic.Int64
	var atomicDirs atomic.Int64
	var atomicBytes atomic.Int64
	var currentPathMu sync.Mutex
	currentPath := root

	var progressDone chan struct{}
	if onProgress != nil {
		progressDone = make(chan struct{})
		go func() {
			ticker := time.NewTicker(150 * time.Millisecond)
			defer ticker.Stop()
			for {
				select {
				case <-progressDone:
					return
				case <-ticker.C:
					currentPathMu.Lock()
					cp := currentPath
					currentPathMu.Unlock()
					onProgress(DiskAnalysisProgress{
						MountPoint:  root,
						Files:       atomicFiles.Load(),
						Dirs:        atomicDirs.Load(),
						Bytes:       atomicBytes.Load(),
						CurrentPath: cp,
					})
				}
			}
		}()
		defer close(progressDone)
	}

	type dirJob struct {
		fullPath   string
		name       string
		hint       string
		inCacheDir bool
	}

	rootFilesRes := newDirWalkResult("")
	jobs := make([]dirJob, 0, len(rootEntries))
	var rootSkipped int

	for _, entry := range rootEntries {
		if ctx.Err() != nil || int(atomicFiles.Load()) >= maxFiles {
			rootFilesRes.partial = true
			break
		}
		typ := entry.Type()
		if typ&fs.ModeSymlink != 0 || typ&fs.ModeIrregular != 0 {
			continue
		}
		name := entry.Name()
		fullPath := filepath.Join(root, name)
		if entry.IsDir() {
			lower := strings.ToLower(name)
			if lower == "system volume information" {
				rootSkipped++
				continue
			}
			hint := rootHint
			if top := topDirHint(lower); top != "" {
				hint = top
			}
			hint = refineDirHint(hint, name)
			jobs = append(jobs, dirJob{
				fullPath:   fullPath,
				name:       name,
				hint:       hint,
				inCacheDir: isCacheDirName(lower),
			})
			continue
		}
		info, infoErr := entry.Info()
		if infoErr != nil {
			continue
		}
		rootFilesRes.recordFile(fullPath, name, rootHint, false, info.Size(), info.ModTime())
		atomicFiles.Add(1)
		atomicBytes.Add(info.Size())
	}

	workers := runtime.NumCPU()
	if workers > 8 {
		workers = 8
	}
	if workers < 1 {
		workers = 1
	}
	if len(jobs) < workers {
		workers = len(jobs)
	}

	results := make([]*dirWalkResult, len(jobs))
	if workers > 0 {
		jobCh := make(chan int, len(jobs))
		for i := range jobs {
			jobCh <- i
		}
		close(jobCh)

		var wg sync.WaitGroup
		wg.Add(workers)
		for w := 0; w < workers; w++ {
			go func() {
				defer wg.Done()
				for idx := range jobCh {
					job := jobs[idx]
					res := newDirWalkResult(job.name)
					results[idx] = res

					var walk func(dirPath, domainHint string, inCache bool)
					walk = func(dirPath, domainHint string, inCache bool) {
						if ctx.Err() != nil || int(atomicFiles.Load()) >= maxFiles {
							res.partial = true
							return
						}
						atomicDirs.Add(1)
						if onProgress != nil {
							currentPathMu.Lock()
							currentPath = dirPath
							currentPathMu.Unlock()
						}
						entries, readErr := walker.ReadDir(dirPath)
						if readErr != nil {
							res.skippedDirs++
							return
						}
						for _, entry := range entries {
							if ctx.Err() != nil || int(atomicFiles.Load()) >= maxFiles {
								res.partial = true
								return
							}
							typ := entry.Type()
							if typ&fs.ModeSymlink != 0 || typ&fs.ModeIrregular != 0 {
								continue
							}
							name := entry.Name()
							fullPath := filepath.Join(dirPath, name)
							if entry.IsDir() {
								nextHint := refineDirHint(domainHint, name)
								nextCache := inCache || isCacheDirName(strings.ToLower(name))
								walk(fullPath, nextHint, nextCache)
								continue
							}
							info, infoErr := entry.Info()
							if infoErr != nil {
								continue
							}
							sz := info.Size()
							if sz < 0 {
								sz = 0
							}
							res.recordFile(fullPath, name, domainHint, inCache, sz, info.ModTime())
							atomicFiles.Add(1)
							atomicBytes.Add(sz)
						}
					}

					walk(job.fullPath, job.hint, job.inCacheDir)
				}
			}()
		}
		wg.Wait()
	}

	// Merge all thread-local results deterministically.
	catBytes := make(map[string]int64, len(diskCategoryOrder))
	catFiles := make(map[string]int, len(diskCategoryOrder))
	typeBytes := make(map[string]int64, len(contentTypeOrder))
	typeFiles := make(map[string]int, len(contentTypeOrder))
	extBytes := make(map[string]int64)
	extFiles := make(map[string]int)
	folderBytes := make(map[string]int64)
	folderFiles := make(map[string]int)
	mergedLarge := make([]DiskFileUsage, 0, diskAnalysisMaxTopFiles*(len(results)+1))

	var totalBytes int64
	var totalFiles int
	skippedDirs := rootSkipped
	partial := rootFilesRes.partial

	mergeOne := func(r *dirWalkResult) {
		if r == nil {
			return
		}
		for k, v := range r.catBytes {
			catBytes[k] += v
		}
		for k, v := range r.catFiles {
			catFiles[k] += v
		}
		for k, v := range r.typeBytes {
			typeBytes[k] += v
		}
		for k, v := range r.typeFiles {
			typeFiles[k] += v
		}
		for k, v := range r.extBytes {
			extBytes[k] += v
		}
		for k, v := range r.extFiles {
			extFiles[k] += v
		}
		if r.folderName != "" && r.folderBytes > 0 {
			folderBytes[r.folderName] += r.folderBytes
			folderFiles[r.folderName] += r.folderFiles
		}
		mergedLarge = append(mergedLarge, r.largestFiles...)
		totalBytes += r.totalBytes
		totalFiles += r.totalFiles
		skippedDirs += r.skippedDirs
		if r.partial {
			partial = true
		}
	}

	mergeOne(rootFilesRes)
	for _, r := range results {
		mergeOne(r)
	}

	sort.Slice(mergedLarge, func(i, j int) bool {
		if mergedLarge[i].Bytes != mergedLarge[j].Bytes {
			return mergedLarge[i].Bytes > mergedLarge[j].Bytes
		}
		return mergedLarge[i].Path < mergedLarge[j].Path
	})
	if len(mergedLarge) > diskAnalysisMaxTopFiles {
		mergedLarge = mergedLarge[:diskAnalysisMaxTopFiles]
	}

	buildBuckets := func(order []categoryMeta, bMap map[string]int64, fMap map[string]int) []DiskCategoryUsage {
		out := make([]DiskCategoryUsage, 0, len(order))
		for _, meta := range order {
			b := bMap[meta.id]
			f := fMap[meta.id]
			if b == 0 && f == 0 {
				continue
			}
			pct := 0.0
			if totalBytes > 0 {
				pct = (float64(b) / float64(totalBytes)) * 100
			}
			out = append(out, DiskCategoryUsage{
				ID:      meta.id,
				Label:   meta.label,
				Bytes:   b,
				Files:   f,
				Percent: pct,
			})
		}
		sort.Slice(out, func(i, j int) bool {
			if out[i].Bytes != out[j].Bytes {
				return out[i].Bytes > out[j].Bytes
			}
			return out[i].ID < out[j].ID
		})
		return out
	}

	categories := buildBuckets(diskCategoryOrder, catBytes, catFiles)
	contentTypes := buildBuckets(contentTypeOrder, typeBytes, typeFiles)

	topExtensions := make([]DiskExtensionUsage, 0, len(extBytes))
	for ext, b := range extBytes {
		f := extFiles[ext]
		if b == 0 && f == 0 {
			continue
		}
		pct := 0.0
		if totalBytes > 0 {
			pct = (float64(b) / float64(totalBytes)) * 100
		}
		topExtensions = append(topExtensions, DiskExtensionUsage{
			Ext:     ext,
			Bytes:   b,
			Files:   f,
			Percent: pct,
		})
	}
	sort.Slice(topExtensions, func(i, j int) bool {
		if topExtensions[i].Bytes != topExtensions[j].Bytes {
			return topExtensions[i].Bytes > topExtensions[j].Bytes
		}
		return topExtensions[i].Ext < topExtensions[j].Ext
	})
	if len(topExtensions) > diskAnalysisMaxExtensions {
		topExtensions = topExtensions[:diskAnalysisMaxExtensions]
	}

	topFolders := make([]DiskFolderUsage, 0, len(folderBytes))
	for name, b := range folderBytes {
		if b == 0 {
			continue
		}
		topFolders = append(topFolders, DiskFolderUsage{
			Path:  filepath.Join(root, name),
			Name:  name,
			Bytes: b,
			Files: folderFiles[name],
		})
	}
	sort.Slice(topFolders, func(i, j int) bool {
		if topFolders[i].Bytes != topFolders[j].Bytes {
			return topFolders[i].Bytes > topFolders[j].Bytes
		}
		return topFolders[i].Name < topFolders[j].Name
	})
	if len(topFolders) > diskAnalysisMaxFolders {
		topFolders = topFolders[:diskAnalysisMaxFolders]
	}

	cancelled := errors.Is(parent.Err(), context.Canceled)
	if cancelled {
		partial = true
	}

	return DiskAnalysis{
		MountPoint:    root,
		Categories:    categories,
		ContentTypes:  contentTypes,
		TopExtensions: topExtensions,
		TopFolders:    topFolders,
		LargestFiles:  mergedLarge,
		ScannedBytes:  totalBytes,
		ScannedFiles:  totalFiles,
		SkippedDirs:   skippedDirs,
		Partial:       partial,
		Cancelled:     cancelled,
		DurationMs:    time.Since(started).Milliseconds(),
	}, nil
}

func normaliseExtKey(fileName string) string {
	ext := strings.ToLower(strings.TrimSpace(filepath.Ext(fileName)))
	if ext == "" || ext == "." {
		return "(no extension)"
	}
	return ext
}

// isCacheDirName matches unambiguous cache, temp, and build-dependency
// directories used by the universal Type classifier.
func isCacheDirName(lower string) bool {
	switch lower {
	case "cache", "caches", "code cache", "gpucache", "webcaches", "shader_cache",
		"temp", "tmp", ".cache", "logs", "log", "node_modules", "__pycache__",
		".pytest_cache", ".mypy_cache", ".gradle", ".nuget", "npm-cache", "pnpm-store":
		return true
	default:
		return false
	}
}

// classifyContentType classifies a file into a universal, domain-agnostic
// technical role based solely on its extension and unambiguous cache/temp
// directory membership.
func classifyContentType(inCacheDir bool, fileName string, ext string) string {
	if inCacheDir {
		return "caches"
	}
	lowerName := strings.ToLower(fileName)
	if lowerName == "pagefile.sys" || lowerName == "hiberfil.sys" || lowerName == "swapfile.sys" {
		return "caches"
	}

	switch ext {
	case ".tmp", ".temp", ".log", ".dmp", ".cache", ".bak", ".pdb", ".ilk", ".pch", ".tlog", ".etl", ".evtx":
		return "caches"
	case ".mp4", ".mkv", ".avi", ".mov", ".wmv", ".webm", ".m4v", ".flv", ".m2ts", ".3gp",
		".usm", ".bik", ".bk2", ".prores", ".r3d":
		return "video"
	case ".mp3", ".flac", ".wav", ".aac", ".ogg", ".m4a", ".opus", ".wma", ".aiff", ".mid", ".midi",
		".awb", ".acb", ".bnk", ".wem", ".sf2", ".nki":
		return "audio"
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".heic", ".heif", ".avif",
		".svg", ".ico", ".jfif", ".raw", ".cr2", ".nef", ".arw", ".dng", ".psd", ".tiff", ".tif",
		".exr", ".hdr", ".dds", ".tga", ".ai", ".eps", ".ttf", ".otf", ".woff", ".woff2":
		return "images"
	case ".pak", ".blk", ".asb", ".bundle", ".unity3d", ".assets", ".ress", ".resource",
		".ucas", ".utoc", ".vpk", ".bsa", ".ba2", ".wad", ".pck", ".upk", ".uasset", ".umap",
		".rpf", ".forge", ".xp3", ".cpk", ".obb", ".nsp", ".nsz", ".xci", ".cia", ".nca",
		".asar", ".jar", ".whl", ".nupkg":
		return "packages"
	case ".zip", ".7z", ".rar", ".tar", ".gz", ".tgz", ".xz", ".bz2", ".zst", ".lz4",
		".iso", ".img", ".vhdx", ".vhd", ".vmdk", ".vdi", ".qcow2", ".dmg", ".wim", ".esd",
		".cab", ".msi", ".msix", ".apk", ".xapk", ".deb", ".rpm":
		return "archives"
	case ".gguf", ".safetensors", ".onnx", ".pt", ".pth", ".ckpt", ".h5", ".hdf5",
		".parquet", ".arrow", ".feather", ".sqlite", ".sqlite3", ".db", ".mdb", ".accdb",
		".sql", ".csv", ".tsv", ".sav", ".mat", ".npy", ".npz":
		return "data"
	case ".blend", ".fbx", ".glb", ".gltf", ".stl", ".step", ".stp", ".iges", ".igs",
		".dwg", ".dxf", ".c4d", ".max", ".ma", ".mb", ".aep", ".prproj", ".fig", ".sketch":
		return "design"
	case ".exe", ".dll", ".appx", ".so", ".sys", ".drv", ".mui", ".cat", ".ocx",
		".pyd", ".node", ".lib", ".a", ".obj", ".o", ".wasm", ".pyc", ".class":
		return "binaries"
	case ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp",
		".txt", ".md", ".rtf", ".epub", ".mobi", ".azw3", ".djvu", ".pst", ".ost", ".tex",
		".json", ".yaml", ".yml", ".toml", ".xml", ".ini", ".cfg", ".conf", ".inf",
		".go", ".ts", ".tsx", ".js", ".jsx", ".py", ".rs", ".c", ".cpp", ".h", ".hpp",
		".java", ".cs", ".html", ".css", ".scss", ".sh", ".ps1", ".bat", ".cmd", ".map":
		return "docs"
	default:
		return "other"
	}
}

// rootPathHint derives a conservative inherited domain hint when drilling down
// into a subfolder, ignoring OS temp parent segments so temporary test
// directories are unaffected.
func rootPathHint(root string) string {
	cleaned := filepath.Clean(root)
	vol := filepath.VolumeName(cleaned)
	trimmed := strings.TrimPrefix(cleaned, vol)
	parts := strings.FieldsFunc(trimmed, func(r rune) bool {
		return r == '\\' || r == '/'
	})
	hint := ""
	for _, part := range parts {
		lower := strings.ToLower(part)
		if lower == "temp" || lower == "tmp" {
			continue
		}
		if top := topDirHint(lower); top != "" {
			hint = top
		}
		hint = refineDirHint(hint, part)
	}
	return hint
}

// Conservative top-level anchors for the opt-in Domain view.
func topDirHint(lowerName string) string {
	switch lowerName {
	case "windows", "$recycle.bin", "recovery", "perflogs", "programdata", "efi", "boot":
		return "system"
	case "program files", "program files (x86)", "apps", "applications", "software", "tools":
		return "apps"
	case "steam", "steamlibrary", "steamapps", "xboxgames", "games", "epic games", "riot games", "gog games":
		return "games"
	case "projects", "repos", "repositories", "workspace", "workspaces", "sdk", "docker":
		return "dev"
	case "media", "pictures", "photos", "videos", "movies", "music":
		return "media"
	case "documents", "docs":
		return "docs"
	case "downloads", "archives", "backups", "vms", "virtual machines":
		return "archives"
	default:
		return ""
	}
}

func refineDirHint(currentHint string, dirName string) string {
	lower := strings.ToLower(dirName)
	if currentHint == "games" || currentHint == "system" {
		return currentHint
	}
	switch lower {
	case "steam", "steamlibrary", "steamapps", "epic games", "riot games", "xboxgames", "games", "gog games":
		return "games"
	case "system32", "syswow64", "winsxs":
		return "system"
	case "node_modules", ".git", ".cargo", ".gradle", ".m2", ".nuget", "npm-cache",
		"pnpm-store", "venv", ".venv", "__pycache__", "cache", "caches", "code cache",
		"gpucache", "temp", "tmp", ".cache", ".docker", "huggingface", "ollama":
		return "dev"
	case "program files", "program files (x86)", "apps", "applications", "software":
		if currentHint == "" {
			return "apps"
		}
	case "pictures", "photos", "videos", "music":
		if currentHint == "" {
			return "media"
		}
	case "documents":
		if currentHint == "" {
			return "docs"
		}
	case "downloads", "backups", "archives", "vms", "virtual machines":
		if currentHint == "" {
			return "archives"
		}
	}
	return currentHint
}

func classifyDiskFile(dirHint string, fileName string) string {
	if dirHint == "system" || dirHint == "games" || dirHint == "dev" {
		return dirHint
	}
	lowerName := strings.ToLower(fileName)
	if lowerName == "pagefile.sys" || lowerName == "hiberfil.sys" || lowerName == "swapfile.sys" {
		return "system"
	}

	ext := strings.ToLower(filepath.Ext(lowerName))
	switch ext {
	case ".pak", ".ucas", ".utoc", ".vpk", ".bsa", ".ba2", ".wad", ".pck", ".upk",
		".uasset", ".umap", ".rpf", ".forge", ".blk", ".asb", ".bundle", ".unity3d",
		".assets", ".xp3", ".cpk", ".nsp", ".nsz", ".xci", ".cia", ".nca", ".obb":
		return "games"
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".heic", ".heif", ".avif",
		".svg", ".ico", ".raw", ".cr2", ".nef", ".dng", ".psd", ".tiff", ".exr", ".dds",
		".mp4", ".mkv", ".avi", ".mov", ".wmv", ".webm", ".m4v", ".usm", ".bik", ".bk2",
		".mp3", ".flac", ".wav", ".aac", ".ogg", ".m4a", ".opus", ".awb", ".acb", ".bnk":
		return "media"
	case ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp",
		".txt", ".md", ".rtf", ".csv", ".tsv", ".epub", ".pst", ".ost":
		return "docs"
	case ".zip", ".7z", ".rar", ".tar", ".gz", ".xz", ".bz2", ".zst", ".iso", ".img",
		".vhdx", ".vhd", ".vmdk", ".vdi", ".qcow2", ".dmg", ".wim", ".esd", ".cab", ".msi", ".msix", ".apk":
		return "archives"
	case ".tmp", ".temp", ".log", ".dmp", ".pdb", ".obj", ".o", ".pyc", ".class", ".map",
		".gguf", ".safetensors", ".onnx", ".pt", ".pth", ".parquet", ".sqlite", ".db":
		return "dev"
	case ".exe", ".dll", ".appx", ".so", ".jar", ".asar", ".node", ".pyd":
		return "apps"
	case ".sys", ".drv", ".mui", ".etl", ".evtx":
		return "system"
	}

	if dirHint != "" {
		return dirHint
	}
	return "other"
}
