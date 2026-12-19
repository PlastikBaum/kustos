package protect

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestPolicyProtectsRootsNamesAndSegments(t *testing.T) {
	root := filepath.Join(t.TempDir(), "System")
	policy := New(
		[]string{root},
		[]string{"pagefile.sys"},
		[]string{"$Recycle.Bin"},
	)

	cases := []struct {
		path string
		want bool
	}{
		{root, true},
		{filepath.Join(root, "nested", "file.bin"), true},
		{filepath.Join(filepath.Dir(root), "sibling", "file.bin"), false},
		{filepath.Join(t.TempDir(), "pagefile.sys"), true},
		{filepath.Join(t.TempDir(), "$Recycle.Bin", "file.bin"), true},
		{filepath.Join(t.TempDir(), "ordinary", "file.bin"), false},
	}
	for _, test := range cases {
		if got := policy.IsProtected(test.path); got != test.want {
			t.Errorf("IsProtected(%q) = %v, want %v", test.path, got, test.want)
		}
	}
}

func TestPolicyRejectsVolumeRoots(t *testing.T) {
	policy := New(nil, nil, nil)
	if !policy.IsProtected(string(os.PathSeparator)) {
		t.Fatalf("filesystem root must always be protected")
	}
	if runtime.GOOS == "windows" {
		systemDrive := os.Getenv("SystemDrive")
		if systemDrive != "" && !policy.IsProtected(systemDrive+`\`) {
			t.Fatalf("system drive root must be protected")
		}
	}
}

func TestPolicyWithExtensionsProtectsFilesWithoutRemovingBuiltIns(t *testing.T) {
	root := filepath.Join(t.TempDir(), "System")
	base := New([]string{root}, nil, nil)
	policy := base.WithExtensions([]string{"DOCX", ".xlsx"})

	if !policy.IsProtected(filepath.Join(t.TempDir(), "report.DOCX")) {
		t.Fatal("extension protection should be case-insensitive")
	}
	if !policy.IsProtected(filepath.Join(t.TempDir(), "budget.xlsx")) {
		t.Fatal("extension protection did not apply")
	}
	if !policy.IsProtected(root) {
		t.Fatal("WithExtensions removed existing root protection")
	}
	if base.IsProtected(filepath.Join(t.TempDir(), "report.docx")) {
		t.Fatal("WithExtensions mutated the original policy")
	}
}

func TestPolicyRootNamesAreCaseNormalized(t *testing.T) {
	root := filepath.Join(t.TempDir(), "CaseRoot")
	policy := New([]string{root}, nil, nil)
	upper := strings.ToUpper(root)
	if runtime.GOOS == "windows" && !policy.IsProtected(upper) {
		t.Fatalf("Windows protection should be case-insensitive")
	}
}
