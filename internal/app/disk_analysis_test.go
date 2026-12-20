package app

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestAnalyseVolumePathCategorisesFilesAndTopFolders(t *testing.T) {
	root := t.TempDir()

	writeFile := func(rel string, size int) {
		t.Helper()
		full := filepath.Join(root, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", rel, err)
		}
		if err := os.WriteFile(full, make([]byte, size), 0o644); err != nil {
			t.Fatalf("write %s: %v", rel, err)
		}
	}

	writeFile("Media/clip.mp4", 4000)
	writeFile("Projects/app/node_modules/pkg/index.js", 2500)
	writeFile("Docs/report.docx", 1500)
	writeFile("Downloads/archive.zip", 1000)

	result, err := analyseVolumePath(context.Background(), root, 5*time.Second, 10000)
	if err != nil {
		t.Fatalf("analyseVolumePath failed: %v", err)
	}
	if result.ScannedFiles != 4 {
		t.Fatalf("expected 4 scanned files, got %d", result.ScannedFiles)
	}
	if result.ScannedBytes != 9000 {
		t.Fatalf("expected 9000 bytes, got %d", result.ScannedBytes)
	}
	if len(result.Categories) != 4 {
		t.Fatalf("expected 4 categories, got %d: %+v", len(result.Categories), result.Categories)
	}
	if result.Categories[0].ID != "media" || result.Categories[0].Bytes != 4000 {
		t.Fatalf("expected media to be largest category, got %+v", result.Categories[0])
	}
	if len(result.TopFolders) == 0 || result.TopFolders[0].Name != "Media" {
		t.Fatalf("expected Media as top folder, got %+v", result.TopFolders)
	}
	if len(result.LargestFiles) != 4 || result.LargestFiles[0].Name != "clip.mp4" || result.LargestFiles[0].Bytes != 4000 {
		t.Fatalf("expected clip.mp4 as largest file, got %+v", result.LargestFiles)
	}
}

func TestAnalyseVolumePathInheritsGamesRootHint(t *testing.T) {
	gamesRoot := filepath.Join(t.TempDir(), "Games")
	writeFile := func(rel string, size int) {
		t.Helper()
		full := filepath.Join(gamesRoot, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", rel, err)
		}
		if err := os.WriteFile(full, make([]byte, size), 0o644); err != nil {
			t.Fatalf("write %s: %v", rel, err)
		}
	}

	writeFile("Star Rail Game/StarRail_Data/StreamingAssets/Asb/Windows/chunk.blk", 5000)
	writeFile("Star Rail Game/StarRail_Data/StreamingAssets/Video/intro.usm", 3000)
	writeFile("Star Rail Game/StarRail_Data/webCaches/cache.tmp", 2000)

	result, err := analyseVolumePath(context.Background(), gamesRoot, 5*time.Second, 10000)
	if err != nil {
		t.Fatalf("analyseVolumePath failed: %v", err)
	}
	// Domain view groups all under games.
	if len(result.Categories) != 1 || result.Categories[0].ID != "games" || result.Categories[0].Bytes != 10000 {
		t.Fatalf("expected all 10000 bytes under games domain, got %+v", result.Categories)
	}
	// Universal Type view splits them objectively into packages (5000), video (3000), caches (2000).
	if len(result.ContentTypes) != 3 {
		t.Fatalf("expected 3 content types, got %+v", result.ContentTypes)
	}
	if result.ContentTypes[0].ID != "packages" || result.ContentTypes[0].Bytes != 5000 {
		t.Fatalf("expected packages (5000) first, got %+v", result.ContentTypes[0])
	}
	if result.ContentTypes[1].ID != "video" || result.ContentTypes[1].Bytes != 3000 {
		t.Fatalf("expected video (3000) second, got %+v", result.ContentTypes[1])
	}
	if result.ContentTypes[2].ID != "caches" || result.ContentTypes[2].Bytes != 2000 {
		t.Fatalf("expected caches (2000) third, got %+v", result.ContentTypes[2])
	}
	// Extension view aggregates exact extensions (.blk 5000, .usm 3000, .tmp 2000).
	if len(result.TopExtensions) != 3 || result.TopExtensions[0].Ext != ".blk" || result.TopExtensions[0].Bytes != 5000 {
		t.Fatalf("unexpected top extensions: %+v", result.TopExtensions)
	}
}

func TestAnalyseVolumePathParentFolderHintsAllCategories(t *testing.T) {
	cases := []struct {
		folder   string
		expected string
	}{
		{"Software", "apps"},
		{"Projects", "dev"},
		{"Videos", "media"},
		{"Documents", "docs"},
		{"Backups", "archives"},
		{"Games", "games"},
		{"Windows", "system"},
	}

	for _, tc := range cases {
		subRoot := filepath.Join(t.TempDir(), tc.folder)
		if err := os.MkdirAll(subRoot, 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", tc.folder, err)
		}
		// Unknown extension so classification proves parent folder hint worked.
		if err := os.WriteFile(filepath.Join(subRoot, "blob.unknownext"), make([]byte, 1024), 0o644); err != nil {
			t.Fatalf("write %s: %v", tc.folder, err)
		}
		res, err := analyseVolumePath(context.Background(), subRoot, 5*time.Second, 1000)
		if err != nil {
			t.Fatalf("analyseVolumePath(%s): %v", tc.folder, err)
		}
		if len(res.Categories) != 1 || res.Categories[0].ID != tc.expected {
			t.Fatalf("folder %s: expected category %q, got %+v", tc.folder, tc.expected, res.Categories)
		}
	}
}

func TestAnalyseVolumePathCancellationAndTopFilesCap(t *testing.T) {
	root := t.TempDir()
	for i := 0; i < 60; i++ {
		sub := filepath.Join(root, "dir_"+string(rune('a'+(i%6))))
		_ = os.MkdirAll(sub, 0o755)
		name := filepath.Join(sub, "file_"+time.Now().Format("150405")+"_"+string(rune('a'+(i/26)))+string(rune('a'+(i%26)))+".bin")
		_ = os.WriteFile(name, make([]byte, 100+i*10), 0o644)
	}

	res, err := analyseVolumePath(context.Background(), root, 5*time.Second, 10000)
	if err != nil {
		t.Fatalf("analyseVolumePath: %v", err)
	}
	if res.ScannedFiles != 60 {
		t.Fatalf("expected 60 files across parallel workers, got %d", res.ScannedFiles)
	}
	if len(res.LargestFiles) != diskAnalysisMaxTopFiles {
		t.Fatalf("expected %d largest files, got %d", diskAnalysisMaxTopFiles, len(res.LargestFiles))
	}

	// Pre-cancelled context should report Cancelled=true cleanly.
	cancelledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	cancelledRes, err := analyseVolumePath(cancelledCtx, root, 5*time.Second, 10000)
	if err != nil {
		t.Fatalf("analyseVolumePath cancelled: %v", err)
	}
	if !cancelledRes.Cancelled || !cancelledRes.Partial {
		t.Fatalf("expected Cancelled=true and Partial=true, got %+v", cancelledRes)
	}
}
