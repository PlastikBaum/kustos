package domain

import "testing"

func TestRiskHelpers(t *testing.T) {
	for _, risk := range []Risk{RiskSafe, RiskCaution, RiskDangerous, RiskProtected} {
		if !risk.Valid() {
			t.Errorf("Risk(%q).Valid() = false", risk)
		}
	}
	if Risk("unknown").Valid() {
		t.Error("unknown risk should be invalid")
	}
	if HigherRisk(RiskSafe, RiskCaution) != RiskCaution {
		t.Error("caution should outrank safe")
	}
	if HigherRisk(RiskProtected, RiskDangerous) != RiskProtected {
		t.Error("protected should outrank dangerous")
	}
	if Risk("unknown").Rank() != -1 {
		t.Error("unknown risk rank should be -1")
	}
}

func TestScopeAndActionValidation(t *testing.T) {
	if !ScopeFile.Valid() || !ScopeTree.Valid() {
		t.Error("known scopes should be valid")
	}
	if Scope("other").Valid() {
		t.Error("unknown scope should be invalid")
	}
	for _, action := range []Action{ActionRecycle, ActionQuarantine, ActionDelete, ActionTool} {
		if !action.Valid() {
			t.Errorf("Action(%q).Valid() = false", action)
		}
	}
	if Action("shell").Valid() {
		t.Error("arbitrary action should be invalid")
	}
}
