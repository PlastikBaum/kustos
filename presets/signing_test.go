package presets

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"kustos/internal/store"
)

func signedPresetFile(t *testing.T, source string, publisher string) (string, ed25519.PublicKey, string) {
	t.Helper()
	loaded, err := LoadFile(source)
	if err != nil {
		t.Fatal(err)
	}
	publicKey, privateKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	signed, err := SignPreset(loaded[0], "publisher.test", privateKey)
	if err != nil {
		t.Fatal(err)
	}
	data, err := json.MarshalIndent(signed, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(filepath.Dir(source), "signed.json")
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	_ = publisher
	return path, publicKey, base64.StdEncoding.EncodeToString(publicKey)
}

func TestSignedPackPreviewAndImportWithTrustedPublisher(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	source := writeUserPreset(t, "community.signed", "MIT")
	path, _, publicKey := signedPresetFile(t, source, "Example Publisher")
	if err := TrustKey(st, "publisher.test", "Example Publisher", publicKey); err != nil {
		t.Fatalf("TrustKey() error = %v", err)
	}
	inspection, err := InspectUserPack(st, path)
	if err != nil {
		t.Fatalf("InspectUserPack() error = %v", err)
	}
	if !inspection.Signed || inspection.Publisher != "Example Publisher" || !inspection.CanImport {
		t.Fatalf("inspection = %+v", inspection)
	}
	if _, err := ImportUserPack(st, path); err != nil {
		t.Fatalf("ImportUserPack() error = %v", err)
	}
}

func TestSignedPackRejectsTamperAndUnknownKey(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	source := writeUserPreset(t, "community.tamper", "MIT")
	path, _, publicKey := signedPresetFile(t, source, "Example Publisher")
	unsigned, err := InspectUserPack(st, path)
	if err != nil {
		t.Fatal(err)
	}
	if unsigned.CanImport {
		t.Fatal("unsigned pack with unknown signing key was importable")
	}
	if err := TrustKey(st, "publisher.test", "Example Publisher", publicKey); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	tampered := strings.Replace(string(data), `"risk": "safe"`, `"risk": "dangerous"`, 1)
	if err := os.WriteFile(path, []byte(tampered), 0o600); err != nil {
		t.Fatal(err)
	}
	inspection, err := InspectUserPack(st, path)
	if err != nil {
		t.Fatal(err)
	}
	if inspection.CanImport {
		t.Fatal("tampered signed pack was importable")
	}
	if len(inspection.Warnings) == 0 {
		t.Fatal("tampered signed pack had no warning")
	}
}

func TestReplaceTrustedKeyInvalidatesOldMaterial(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	source := writeUserPreset(t, "community.rotate", "MIT")
	loaded, err := LoadFile(source)
	if err != nil {
		t.Fatal(err)
	}
	oldPublic, oldPrivate, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	newPublic, newPrivate, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	oldSigned, err := SignPreset(loaded[0], "publisher.rotate", oldPrivate)
	if err != nil {
		t.Fatal(err)
	}
	oldPath := filepath.Join(t.TempDir(), "old-signed.json")
	oldData, err := json.MarshalIndent(oldSigned, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(oldPath, oldData, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := TrustKey(st, "publisher.rotate", "Old Publisher", base64.StdEncoding.EncodeToString(oldPublic)); err != nil {
		t.Fatal(err)
	}
	inspection, err := InspectUserPack(st, oldPath)
	if err != nil || !inspection.Signed || !inspection.CanImport {
		t.Fatalf("old signature inspection = %+v, error = %v", inspection, err)
	}
	if err := ReplaceTrustedKey(st, "publisher.rotate", "New Publisher", base64.StdEncoding.EncodeToString(newPublic)); err != nil {
		t.Fatalf("ReplaceTrustedKey() error = %v", err)
	}
	inspection, err = InspectUserPack(st, oldPath)
	if err != nil {
		t.Fatal(err)
	}
	if inspection.CanImport {
		t.Fatal("old signature remained importable after key replacement")
	}
	newSigned, err := SignPreset(loaded[0], "publisher.rotate", newPrivate)
	if err != nil {
		t.Fatal(err)
	}
	newPath := filepath.Join(t.TempDir(), "new-signed.json")
	newData, err := json.MarshalIndent(newSigned, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(newPath, newData, 0o600); err != nil {
		t.Fatal(err)
	}
	inspection, err = InspectUserPack(st, newPath)
	if err != nil || !inspection.Signed || inspection.Publisher != "New Publisher" || !inspection.CanImport {
		t.Fatalf("new signature inspection = %+v, error = %v", inspection, err)
	}
}

func TestUnsignedPackIsAllowedWithWarning(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	path := writeUserPreset(t, "community.unsigned", "MIT")
	inspection, err := InspectUserPack(st, path)
	if err != nil {
		t.Fatal(err)
	}
	if inspection.Signed || !inspection.CanImport {
		t.Fatalf("inspection = %+v", inspection)
	}
	found := false
	for _, warning := range inspection.Warnings {
		if strings.Contains(warning, "unsigned") {
			found = true
		}
	}
	if !found {
		t.Fatal("unsigned pack had no unsigned warning")
	}
}
