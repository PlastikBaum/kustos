package app

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"os"
	"path/filepath"
	"testing"
)

func TestTrustPresetKeyAndList(t *testing.T) {
	service, _ := newSettingsService(t)
	publicKey, _, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "publisher.pub")
	if err := os.WriteFile(path, []byte(base64.StdEncoding.EncodeToString(publicKey)), 0o600); err != nil {
		t.Fatal(err)
	}
	summary, err := service.TrustPresetKey("publisher.test", "Example Publisher", path)
	if err != nil {
		t.Fatalf("TrustPresetKey() error = %v", err)
	}
	if summary.KeyID != "publisher.test" || summary.Publisher != "Example Publisher" || len(summary.Fingerprint) != 64 {
		t.Fatalf("summary = %+v", summary)
	}
	keys, err := service.ListTrustedKeys()
	if err != nil {
		t.Fatal(err)
	}
	if len(keys) != 1 || keys[0].KeyID != "publisher.test" || keys[0].Fingerprint != summary.Fingerprint {
		t.Fatalf("keys = %+v", keys)
	}
	if _, err := service.TrustPresetKey("bad id", "Example", path); err == nil {
		t.Fatal("TrustPresetKey() accepted an invalid key id")
	}
	if err := service.RemoveTrustedKey("publisher.test"); err != nil {
		t.Fatalf("RemoveTrustedKey() error = %v", err)
	}
	keys, err = service.ListTrustedKeys()
	if err != nil {
		t.Fatal(err)
	}
	if len(keys) != 0 {
		t.Fatalf("keys after removal = %+v", keys)
	}
	if err := service.RemoveTrustedKey("publisher.test"); err == nil {
		t.Fatal("RemoveTrustedKey() accepted an unknown key")
	}
}
