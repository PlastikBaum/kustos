//go:build !windows

package local

// fileIdentity is only implemented for Windows in this foundation cut. The
// plan layer treats an empty identity as an unavailable precondition and emits
// a warning rather than pretending the file is unlinked/unique.
func fileIdentity(_ string) (string, uint32, error) {
	return "", 0, nil
}
