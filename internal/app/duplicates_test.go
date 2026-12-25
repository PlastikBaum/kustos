package app

import (
	"os"
	"path/filepath"
	"testing"
)

func TestFindDuplicatesThreeStage(t *testing.T) {
	dir := t.TempDir()
	payloadA := make([]byte, 2048)
	for i := range payloadA {
		payloadA[i] = byte(i % 251)
	}
	payloadB := make([]byte, 2048)
	copy(payloadB, payloadA)
	payloadB[1024] ^= 0xff // same size, different middle byte

	if err := os.WriteFile(filepath.Join(dir, "dup1.bin"), payloadA, 0o600); err != nil {
		t.Fatal(err)
	}
	sub := filepath.Join(dir, "nested")
	if err := os.MkdirAll(sub, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(sub, "dup2.bin"), payloadA, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "unique_same_size.bin"), payloadB, 0o600); err != nil {
		t.Fatal(err)
	}

	svc := &Service{}
	res, err := svc.FindDuplicates(DuplicateScanRequest{RootPath: dir, MinBytes: 1024})
	if err != nil {
		t.Fatalf("FindDuplicates failed: %v", err)
	}
	if res.DuplicateGroups != 1 {
		t.Fatalf("expected 1 duplicate group, got %d", res.DuplicateGroups)
	}
	if res.DuplicateFiles != 2 {
		t.Fatalf("expected 2 duplicate files, got %d", res.DuplicateFiles)
	}
	if res.ReclaimableBytes != 2048 {
		t.Fatalf("expected 2048 reclaimable bytes, got %d", res.ReclaimableBytes)
	}
}
