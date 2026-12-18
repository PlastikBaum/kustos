package version

import (
	"os"
	"strings"
	"testing"
)

func TestVersionFileMatchesPackageVersion(t *testing.T) {
	data, err := os.ReadFile("../../VERSION")
	if err != nil {
		t.Fatalf("read VERSION: %v", err)
	}
	if got := strings.TrimSpace(string(data)); got != Version {
		t.Fatalf("VERSION file = %q, package Version = %q", got, Version)
	}
}
