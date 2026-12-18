package rules

import (
	"testing"
	"time"

	"kustos/internal/domain"
)

func TestMatchesAgeSizeAndExtension(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	rule := domain.Rule{
		Conditions: domain.Conditions{
			MinAge:     "24h",
			MaxAge:     "7d",
			MinSize:    100,
			MaxSize:    1000,
			Extensions: []string{".log"},
		},
	}

	tests := []struct {
		name  string
		input Input
		want  bool
	}{
		{"valid", Input{Path: "/tmp/app.log", Size: 500, ModTime: now.Add(-48 * time.Hour)}, true},
		{"too young", Input{Path: "/tmp/app.log", Size: 500, ModTime: now.Add(-1 * time.Hour)}, false},
		{"too old", Input{Path: "/tmp/app.log", Size: 500, ModTime: now.Add(-8 * 24 * time.Hour)}, false},
		{"too small", Input{Path: "/tmp/app.log", Size: 10, ModTime: now.Add(-48 * time.Hour)}, false},
		{"wrong extension", Input{Path: "/tmp/app.txt", Size: 500, ModTime: now.Add(-48 * time.Hour)}, false},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := Matches(rule, test.input, now)
			if err != nil {
				t.Fatalf("Matches() error = %v", err)
			}
			if got != test.want {
				t.Fatalf("Matches() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestExcludedMatchesPathOrBaseName(t *testing.T) {
	rule := domain.Rule{Exclude: []string{"*.lock", "*/protected/*"}}
	for _, path := range []string{"a.lock", "tmp/protected/file.bin"} {
		if !Excluded(rule, path) {
			t.Errorf("Excluded(%q) = false, want true", path)
		}
	}
	if Excluded(rule, "tmp/a.log") {
		t.Error("Excluded() matched an unrelated path")
	}
}

func TestMatchesRejectsInvalidDurationAfterValidation(t *testing.T) {
	rule := domain.Rule{Conditions: domain.Conditions{MinAge: "nonsense"}}
	if _, err := Matches(rule, Input{Path: "/tmp/a", ModTime: time.Now()}, time.Now()); err == nil {
		t.Fatal("Matches() succeeded with an invalid duration")
	}
}
