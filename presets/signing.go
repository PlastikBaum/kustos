package presets

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"kustos/internal/domain"
	"kustos/internal/store"
)

const (
	// SignatureAlgorithm is the only supported preset signature algorithm.
	SignatureAlgorithm = "ed25519"
	trustedKeyDir      = "trusted-keys"
)

// TrustedKey is a locally trusted publisher public key.
type TrustedKey struct {
	KeyID     string    `json:"keyId"`
	Publisher string    `json:"publisher"`
	PublicKey string    `json:"publicKey"`
	AddedAt   time.Time `json:"addedAt"`
}

// CanonicalPresetBytes returns the canonical content covered by a preset
// signature. The signature field itself is excluded.
func CanonicalPresetBytes(preset domain.Preset) ([]byte, error) {
	copy := preset
	copy.Signature = nil
	return json.Marshal(copy)
}

// SignPreset signs the canonical preset content with an Ed25519 private key.
func SignPreset(preset domain.Preset, keyID string, privateKey ed25519.PrivateKey) (domain.Preset, error) {
	if strings.TrimSpace(keyID) == "" {
		return domain.Preset{}, errors.New("signing key id is required")
	}
	if len(privateKey) != ed25519.PrivateKeySize {
		return domain.Preset{}, errors.New("invalid Ed25519 private key")
	}
	payload, err := CanonicalPresetBytes(preset)
	if err != nil {
		return domain.Preset{}, err
	}
	preset.Signature = &domain.PresetSignature{
		Algorithm: SignatureAlgorithm,
		KeyID:     keyID,
		Value:     base64.StdEncoding.EncodeToString(ed25519.Sign(privateKey, payload)),
	}
	return preset, nil
}

// LoadTrustedKeys reads the local trusted publisher key store.
func LoadTrustedKeys(st *store.Store) (map[string]TrustedKey, error) {
	if st == nil {
		return map[string]TrustedKey{}, nil
	}
	names, err := st.ListFiles(trustedKeyDir)
	if err != nil {
		return nil, err
	}
	keys := make(map[string]TrustedKey, len(names))
	for _, name := range names {
		if !strings.HasSuffix(name, ".json") {
			continue
		}
		var key TrustedKey
		found, err := st.ReadJSON(trustedKeyDir+"/"+name, &key)
		if err != nil {
			return nil, fmt.Errorf("read trusted key %s: %w", name, err)
		}
		if !found {
			continue
		}
		if !idPattern.MatchString(key.KeyID) || name != key.KeyID+".json" {
			return nil, fmt.Errorf("trusted key file %s has invalid key id %q", name, key.KeyID)
		}
		if key.Publisher == "" || key.PublicKey == "" {
			return nil, fmt.Errorf("trusted key %s is incomplete", name)
		}
		keys[key.KeyID] = key
	}
	return keys, nil
}

// TrustKey stores a publisher public key for future preset signature checks.
func TrustKey(st *store.Store, keyID, publisher, publicKeyBase64 string) error {
	return storeTrustKey(st, keyID, publisher, publicKeyBase64, false)
}

// ReplaceTrustedKey atomically replaces an already trusted key's publisher
// metadata and public key material. Existing signatures using the old material
// become unverifiable under the same key id.
func ReplaceTrustedKey(st *store.Store, keyID, publisher, publicKeyBase64 string) error {
	return storeTrustKey(st, keyID, publisher, publicKeyBase64, true)
}

func storeTrustKey(st *store.Store, keyID, publisher, publicKeyBase64 string, replace bool) error {
	if st == nil {
		return errors.New("trusted key store is required")
	}
	keyID = strings.TrimSpace(keyID)
	if !idPattern.MatchString(keyID) {
		return fmt.Errorf("invalid signing key id %q", keyID)
	}
	if strings.TrimSpace(publisher) == "" {
		return errors.New("publisher is required")
	}
	publicKey, err := base64.StdEncoding.DecodeString(strings.TrimSpace(publicKeyBase64))
	if err != nil || len(publicKey) != ed25519.PublicKeySize {
		return errors.New("public key must be a base64-encoded 32-byte Ed25519 key")
	}
	keys, err := LoadTrustedKeys(st)
	if err != nil {
		return err
	}
	if existing, ok := keys[keyID]; ok {
		if !replace {
			existingKey, _ := base64.StdEncoding.DecodeString(existing.PublicKey)
			if string(existingKey) == string(publicKey) {
				return nil
			}
			return fmt.Errorf("trusted key %q already exists with different material", keyID)
		}
	} else if replace {
		return fmt.Errorf("trusted key %q was not found", keyID)
	}
	key := TrustedKey{
		KeyID:     keyID,
		Publisher: strings.TrimSpace(publisher),
		PublicKey: base64.StdEncoding.EncodeToString(publicKey),
		AddedAt:   time.Now().UTC(),
	}
	if err := st.WriteJSON(trustedKeyDir+"/"+keyID+".json", key); err != nil {
		return fmt.Errorf("write trusted key: %w", err)
	}
	return nil
}

// RemoveTrustedKey removes one local trusted publisher key. Existing signatures
// using that key become unverifiable; the caller must re-preview/re-import.
func RemoveTrustedKey(st *store.Store, keyID string) error {
	if st == nil {
		return errors.New("trusted key store is required")
	}
	keyID = strings.TrimSpace(keyID)
	if !idPattern.MatchString(keyID) {
		return fmt.Errorf("invalid signing key id %q", keyID)
	}
	keys, err := LoadTrustedKeys(st)
	if err != nil {
		return err
	}
	if _, ok := keys[keyID]; !ok {
		return fmt.Errorf("trusted key %q was not found", keyID)
	}
	if err := st.Remove(trustedKeyDir + "/" + keyID + ".json"); err != nil {
		return fmt.Errorf("remove trusted key: %w", err)
	}
	return nil
}

// VerifyPresetSignature verifies an optional preset signature against the local
// trusted key store. An unsigned preset returns signed=false and no error.
func VerifyPresetSignature(preset domain.Preset, trusted map[string]TrustedKey) (publisher string, signed bool, err error) {
	if preset.Signature == nil {
		return "", false, nil
	}
	if preset.Signature.Algorithm != SignatureAlgorithm {
		return "", true, fmt.Errorf("unsupported signature algorithm %q", preset.Signature.Algorithm)
	}
	key, ok := trusted[preset.Signature.KeyID]
	if !ok {
		return "", true, fmt.Errorf("unknown signing key %q", preset.Signature.KeyID)
	}
	publicKey, err := base64.StdEncoding.DecodeString(key.PublicKey)
	if err != nil || len(publicKey) != ed25519.PublicKeySize {
		return "", true, fmt.Errorf("trusted key %q has invalid material", key.KeyID)
	}
	signature, err := base64.StdEncoding.DecodeString(preset.Signature.Value)
	if err != nil || len(signature) != ed25519.SignatureSize {
		return "", true, fmt.Errorf("invalid signature encoding for key %q", key.KeyID)
	}
	payload, err := CanonicalPresetBytes(preset)
	if err != nil {
		return "", true, err
	}
	if !ed25519.Verify(ed25519.PublicKey(publicKey), payload, signature) {
		return "", true, fmt.Errorf("signature verification failed for key %q", key.KeyID)
	}
	return key.Publisher, true, nil
}
