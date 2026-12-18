package app

import (
	"testing"
)

func TestServiceResolvesDefaultPolicy(t *testing.T) {
	service, err := New()
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	if len(service.policySnapshot.Presets) != 3 {
		t.Fatalf("policy preset count = %d, want 3", len(service.policySnapshot.Presets))
	}
	enabled := 0
	for _, preset := range service.policySnapshot.Presets {
		enabled += len(preset.Rules)
	}
	if enabled != 15 {
		t.Fatalf("enabled rule count = %d, want 15", enabled)
	}
	if service.policyResolver == nil {
		t.Fatal("service did not keep its policy resolver")
	}
}

func TestServiceInfoAndPresetSummaries(t *testing.T) {
	service, err := New()
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	info := service.Info()
	if info.Name != Name || info.Description != Description || info.RuleSystem != RuleSystem {
		t.Fatalf("unexpected info: %+v", info)
	}
	if info.PresetCount == 0 || info.RuleCount == 0 {
		t.Fatalf("expected built-in presets and rules, got %+v", info)
	}
	if info.Version == "" || info.OS == "" || info.Arch == "" {
		t.Fatalf("missing platform/version info: %+v", info)
	}

	presets := service.ListPresets()
	if len(presets) != info.PresetCount {
		t.Fatalf("ListPresets() returned %d, info says %d", len(presets), info.PresetCount)
	}
	for index := 1; index < len(presets); index++ {
		if presets[index-1].ID > presets[index].ID {
			t.Fatalf("presets are not sorted by ID: %v", presets)
		}
	}
	total := 0
	for _, preset := range presets {
		if preset.ID == "" || preset.Name == "" || preset.Version == "" {
			t.Errorf("incomplete preset summary: %+v", preset)
		}
		if preset.RuleCount <= 0 {
			t.Errorf("preset %q has no rules", preset.ID)
		}
		total += preset.RuleCount
	}
	if total != info.RuleCount {
		t.Fatalf("rule total = %d, info says %d", total, info.RuleCount)
	}
}
