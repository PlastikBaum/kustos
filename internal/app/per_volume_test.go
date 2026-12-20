package app

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestQuarantineRootForSourceIsPerVolume(t *testing.T) {
	exec := &QuarantineExecutor{
		quarantineRoot: `C:\Users\alice\AppData\Local\Kustos\quarantine`,
	}

	sameVol := exec.quarantineRootForSource(`C:\Users\alice\AppData\Local\Temp\a.tmp`)
	if sameVol != exec.quarantineRoot {
		t.Fatalf("expected default root for same volume, got %q", sameVol)
	}

	otherVol := exec.quarantineRootForSource(`D:\Projects\demo\node_modules`)
	want := filepath.Join(`D:\`, ".kustos-quarantine")
	if !strings.EqualFold(otherVol, want) {
		t.Fatalf("expected per-volume quarantine %q, got %q", want, otherVol)
	}

	if !exec.isQuarantinePath(`D:\Projects\demo\node_modules`, filepath.Join(want, "exec_1", "cand_1")) {
		t.Fatal("expected per-volume quarantine destination to be recognised")
	}
	if exec.isQuarantinePath(`D:\Projects\demo\node_modules`, `D:\Projects\outside\cand_1`) {
		t.Fatal("expected path outside per-volume quarantine to be rejected")
	}
}
