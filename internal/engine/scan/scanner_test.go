package scan

import (
	"context"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/protect"
	"kustos/internal/platform/fake"
)

func entry(path string, isDir bool, size int64, modified time.Time) domain.FileEntry {
	return domain.FileEntry{
		Path:    path,
		Name:    filepath.Base(path),
		Size:    size,
		ModTime: modified,
		IsDir:   isDir,
	}
}

func TestScanFindsFileAndTreeCandidates(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	tempRoot := filepath.Join("temp")
	oldFile := filepath.Join(tempRoot, "old.tmp")
	newFile := filepath.Join(tempRoot, "new.tmp")
	nested := filepath.Join(tempRoot, "nested")
	cacheRoot := filepath.Join("cache")
	cacheFile := filepath.Join(cacheRoot, "a.bin")
	cacheNested := filepath.Join(cacheRoot, "nested")
	cacheNestedFile := filepath.Join(cacheNested, "b.bin")

	fs := &fake.FileSystem{Entries: []domain.FileEntry{
		entry(tempRoot, true, 0, now),
		entry(oldFile, false, 100, now.Add(-48*time.Hour)),
		entry(newFile, false, 50, now.Add(-time.Hour)),
		entry(nested, true, 0, now),
		entry(cacheRoot, true, 0, now),
		entry(cacheFile, false, 200, now),
		entry(cacheNested, true, 0, now),
		entry(cacheNestedFile, false, 300, now),
	}}

	preset := domain.Preset{
		ID:      "test.pack",
		Version: "0.1.0",
		Rules: []domain.Rule{
			{
				ID:               "test.old-temp",
				Scope:            domain.ScopeFile,
				Paths:            []string{tempRoot},
				Conditions:       domain.Conditions{MinAge: "24h"},
				Risk:             domain.RiskSafe,
				EnabledByDefault: true,
			},
			{
				ID:               "test.cache",
				Scope:            domain.ScopeTree,
				Paths:            []string{cacheRoot},
				Risk:             domain.RiskCaution,
				EnabledByDefault: true,
			},
		},
	}

	scanner := New(fs, fake.Clock{NowTime: now}, []domain.Preset{preset}, protect.New(nil, nil, nil))
	var got []domain.Candidate
	summary, err := scanner.Scan(context.Background(), engine.ScanRequest{PresetIDs: []string{"test.pack"}}, func(candidate domain.Candidate) error {
		got = append(got, candidate)
		return nil
	})
	if err != nil {
		t.Fatalf("Scan() error = %v", err)
	}
	if summary.Candidates != 2 {
		t.Fatalf("summary.Candidates = %d, want 2 (warnings: %v)", summary.Candidates, summary.Warnings)
	}
	if len(got) != 2 {
		t.Fatalf("got %d candidates, want 2", len(got))
	}

	byPath := map[string]domain.Candidate{}
	for _, candidate := range got {
		byPath[candidate.Path] = candidate
		if !strings.HasPrefix(candidate.ID, "cand_") {
			t.Errorf("candidate ID %q has no stable prefix", candidate.ID)
		}
		if len(candidate.RuleIDs) != 1 {
			t.Errorf("candidate %q has rule IDs %v", candidate.Path, candidate.RuleIDs)
		}
	}
	old, ok := byPath[oldFile]
	if !ok {
		t.Fatalf("missing old temp file candidate: %v", got)
	}
	if old.Scope != domain.ScopeFile || old.Size != 100 || old.Files != 1 {
		t.Errorf("old temp candidate = %+v", old)
	}
	if _, ok := byPath[newFile]; ok {
		t.Fatalf("new temp file should not match minAge: %v", byPath[newFile])
	}
	tree, ok := byPath[cacheRoot]
	if !ok {
		t.Fatalf("missing cache tree candidate")
	}
	if tree.Scope != domain.ScopeTree || tree.Size != 500 || tree.Files != 2 {
		t.Errorf("cache tree candidate = %+v", tree)
	}
	if tree.Risk != domain.RiskCaution {
		t.Errorf("cache tree risk = %q, want caution", tree.Risk)
	}
}

func TestScanWithRootsRestrictsRulePaths(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	tempRoot := "temp"
	tempFile := filepath.Join(tempRoot, "old.tmp")
	cacheRoot := "cache"
	cacheFile := filepath.Join(cacheRoot, "a.bin")
	fs := &fake.FileSystem{Entries: []domain.FileEntry{
		entry(tempRoot, true, 0, now),
		entry(tempFile, false, 100, now.Add(-48*time.Hour)),
		entry(cacheRoot, true, 0, now),
		entry(cacheFile, false, 200, now),
	}}
	preset := domain.Preset{ID: "test.roots", Rules: []domain.Rule{
		{ID: "test.temp", Scope: domain.ScopeFile, Paths: []string{tempRoot}, Conditions: domain.Conditions{MinAge: "24h"}, Risk: domain.RiskSafe, EnabledByDefault: true},
		{ID: "test.cache", Scope: domain.ScopeTree, Paths: []string{cacheRoot}, Risk: domain.RiskCaution, EnabledByDefault: true},
	}}

	scanner := NewWithRoots(fs, fake.Clock{NowTime: now}, []domain.Preset{preset}, protect.New(nil, nil, nil), []string{tempRoot})
	var got []domain.Candidate
	if _, err := scanner.Scan(context.Background(), engine.ScanRequest{}, func(candidate domain.Candidate) error {
		got = append(got, candidate)
		return nil
	}); err != nil {
		t.Fatalf("Scan() error = %v", err)
	}
	if len(got) != 1 || got[0].Path != tempFile {
		t.Fatalf("root-filtered candidates = %+v, want only %s", got, tempFile)
	}
}

func TestScanWithInvalidRootFails(t *testing.T) {
	scanner := NewWithRoots(&fake.FileSystem{}, fake.Clock{}, nil, nil, []string{filepath.Join("..", "invalid-root")})
	if _, err := scanner.Scan(context.Background(), engine.ScanRequest{}, func(domain.Candidate) error { return nil }); err == nil {
		t.Fatal("Scan() accepted an invalid scan root")
	}
}

func TestScanMergesRulesAndKeepsHighestRisk(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	root := "cache"
	file := filepath.Join(root, "x.bin")
	fs := &fake.FileSystem{Entries: []domain.FileEntry{
		entry(root, true, 0, now),
		entry(file, false, 10, now),
	}}
	preset := domain.Preset{
		ID: "test.merge",
		Rules: []domain.Rule{
			{ID: "test.first", Scope: domain.ScopeTree, Paths: []string{root}, Risk: domain.RiskSafe, Requires: domain.Requires{AppClosed: []string{"code.exe"}}, EnabledByDefault: true},
			{ID: "test.second", Scope: domain.ScopeTree, Paths: []string{root}, Risk: domain.RiskDangerous, Requires: domain.Requires{Elevation: true, AppClosed: []string{"chrome.exe", "code.exe"}}, EnabledByDefault: true},
		},
	}
	scanner := New(fs, fake.Clock{NowTime: now}, []domain.Preset{preset}, protect.New(nil, nil, nil))
	var got []domain.Candidate
	if _, err := scanner.Scan(context.Background(), engine.ScanRequest{}, func(candidate domain.Candidate) error {
		got = append(got, candidate)
		return nil
	}); err != nil {
		t.Fatalf("Scan() error = %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("got %d candidates, want 1", len(got))
	}
	if got[0].Risk != domain.RiskDangerous {
		t.Errorf("risk = %q, want dangerous", got[0].Risk)
	}
	if len(got[0].RuleIDs) != 2 {
		t.Errorf("rule IDs = %v, want 2", got[0].RuleIDs)
	}
	if !got[0].Requires.Elevation {
		t.Error("merged candidate should require elevation")
	}
	if len(got[0].Requires.AppClosed) != 2 || got[0].Requires.AppClosed[0] != "chrome.exe" || got[0].Requires.AppClosed[1] != "code.exe" {
		t.Errorf("merged requires.appClosed = %v, want [chrome.exe code.exe]", got[0].Requires.AppClosed)
	}
}

func TestScanSkipsProtectedRoot(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	root := "protected"
	fs := &fake.FileSystem{Entries: []domain.FileEntry{
		entry(root, true, 0, now),
		entry(filepath.Join(root, "file.bin"), false, 10, now),
	}}
	preset := domain.Preset{
		ID: "test.protect",
		Rules: []domain.Rule{
			{ID: "test.protect-rule", Scope: domain.ScopeTree, Paths: []string{root}, Risk: domain.RiskSafe, EnabledByDefault: true},
		},
	}
	scanner := New(fs, fake.Clock{NowTime: now}, []domain.Preset{preset}, protect.New([]string{root}, nil, nil))
	var got []domain.Candidate
	summary, err := scanner.Scan(context.Background(), engine.ScanRequest{}, func(candidate domain.Candidate) error {
		got = append(got, candidate)
		return nil
	})
	if err != nil {
		t.Fatalf("Scan() error = %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("protected candidate was emitted: %+v", got)
	}
	if len(summary.Warnings) == 0 {
		t.Fatal("expected a protected-path warning")
	}
}

func TestScanRejectsUnknownPreset(t *testing.T) {
	scanner := New(&fake.FileSystem{}, fake.Clock{}, nil, protect.New(nil, nil, nil))
	_, err := scanner.Scan(context.Background(), engine.ScanRequest{PresetIDs: []string{"missing.pack"}}, func(domain.Candidate) error { return nil })
	if err == nil {
		t.Fatal("Scan() succeeded for an unknown preset")
	}
}

func TestScanSkipsTreeRulesWithExcludes(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	root := "cache"
	fs := &fake.FileSystem{Entries: []domain.FileEntry{
		entry(root, true, 0, now),
		entry(filepath.Join(root, "file.bin"), false, 10, now),
	}}
	preset := domain.Preset{
		ID: "test.skip",
		Rules: []domain.Rule{
			{ID: "test.excluded-tree", Scope: domain.ScopeTree, Paths: []string{root}, Exclude: []string{"*.bin"}, Risk: domain.RiskSafe, EnabledByDefault: true},
		},
	}
	scanner := New(fs, fake.Clock{NowTime: now}, []domain.Preset{preset}, protect.New(nil, nil, nil))
	var got []domain.Candidate
	summary, err := scanner.Scan(context.Background(), engine.ScanRequest{}, func(candidate domain.Candidate) error {
		got = append(got, candidate)
		return nil
	})
	if err != nil {
		t.Fatalf("Scan() error = %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("unexpected candidates: %+v", got)
	}
	if len(summary.Warnings) == 0 {
		t.Fatal("expected a warning for the tree rule with excludes")
	}
}

func TestScanAppliesFileExcludesAndReportsMissingPaths(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	root := "temp"
	fs := &fake.FileSystem{Entries: []domain.FileEntry{
		entry(root, true, 0, now),
		entry(filepath.Join(root, "old.log"), false, 10, now.Add(-48*time.Hour)),
		entry(filepath.Join(root, "old.lock"), false, 10, now.Add(-48*time.Hour)),
	}}
	preset := domain.Preset{
		ID: "test.file",
		Rules: []domain.Rule{
			{ID: "test.file-rule", Scope: domain.ScopeFile, Paths: []string{root}, Exclude: []string{"*.lock"}, Conditions: domain.Conditions{MinAge: "24h"}, Risk: domain.RiskSafe, EnabledByDefault: true},
			{ID: "test.missing", Scope: domain.ScopeFile, Paths: []string{"missing-root"}, Risk: domain.RiskSafe, EnabledByDefault: true},
		},
	}
	scanner := New(fs, fake.Clock{NowTime: now}, []domain.Preset{preset}, protect.New(nil, nil, nil))
	var got []domain.Candidate
	summary, err := scanner.Scan(context.Background(), engine.ScanRequest{}, func(candidate domain.Candidate) error {
		got = append(got, candidate)
		return nil
	})
	if err != nil {
		t.Fatalf("Scan() error = %v", err)
	}
	if len(got) != 1 || filepath.Base(got[0].Path) != "old.log" {
		t.Fatalf("candidates = %+v", got)
	}
	if len(summary.Warnings) == 0 {
		t.Fatal("expected a missing-path warning")
	}
}

func TestScanSkipsTreeContainingProtectedFile(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	root := "cache"
	fs := &fake.FileSystem{Entries: []domain.FileEntry{
		entry(root, true, 0, now),
		entry(filepath.Join(root, "pagefile.sys"), false, 10, now),
	}}
	preset := domain.Preset{
		ID: "test.protected-child",
		Rules: []domain.Rule{
			{ID: "test.protected-child-rule", Scope: domain.ScopeTree, Paths: []string{root}, Risk: domain.RiskSafe, EnabledByDefault: true},
		},
	}
	scanner := New(fs, fake.Clock{NowTime: now}, []domain.Preset{preset}, protect.Default())
	var got []domain.Candidate
	summary, err := scanner.Scan(context.Background(), engine.ScanRequest{}, func(candidate domain.Candidate) error {
		got = append(got, candidate)
		return nil
	})
	if err != nil {
		t.Fatalf("Scan() error = %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("tree with protected child emitted a candidate: %+v", got)
	}
	if len(summary.Warnings) == 0 {
		t.Fatal("expected a protected-child warning")
	}
}

func TestScanHonoursCancellation(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	scanner := New(&fake.FileSystem{}, fake.Clock{NowTime: now}, nil, protect.New(nil, nil, nil))
	_, err := scanner.Scan(ctx, engine.ScanRequest{}, func(domain.Candidate) error { return nil })
	if err == nil {
		t.Fatal("Scan() ignored a cancelled context")
	}
}

func BenchmarkScanFileTree(b *testing.B) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	root := "bench-temp"
	entries := make([]domain.FileEntry, 0, 1001)
	entries = append(entries, entry(root, true, 0, now))
	for i := 0; i < 1000; i++ {
		entries = append(entries, entry(filepath.Join(root, "file-"+strconv.Itoa(i)+".tmp"), false, 1024, now.Add(-48*time.Hour)))
	}
	preset := domain.Preset{
		ID: "bench.pack",
		Rules: []domain.Rule{{
			ID:               "bench.rule",
			Scope:            domain.ScopeFile,
			Paths:            []string{root},
			Conditions:       domain.Conditions{MinAge: "24h"},
			Risk:             domain.RiskSafe,
			EnabledByDefault: true,
		}},
	}
	scanner := New(&fake.FileSystem{Entries: entries}, fake.Clock{NowTime: now}, []domain.Preset{preset}, protect.New(nil, nil, nil))
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := scanner.Scan(context.Background(), engine.ScanRequest{}, func(domain.Candidate) error { return nil }); err != nil {
			b.Fatal(err)
		}
	}
}
