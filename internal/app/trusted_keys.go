package app

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"os"
	"sort"
	"strings"
	"time"

	"kustos/presets"
)

// TrustedKeySummary is the UI-facing view of a locally trusted publisher key.
type TrustedKeySummary struct {
	KeyID       string    `json:"keyId"`
	Publisher   string    `json:"publisher"`
	Fingerprint string    `json:"fingerprint"`
	AddedAt     time.Time `json:"addedAt"`
}

func summarizeTrustedKey(key presets.TrustedKey) (TrustedKeySummary, error) {
	publicKey, err := base64.StdEncoding.DecodeString(key.PublicKey)
	if err != nil {
		return TrustedKeySummary{}, fmt.Errorf("decode trusted key %q: %w", key.KeyID, err)
	}
	sum := sha256.Sum256(publicKey)
	return TrustedKeySummary{
		KeyID:       key.KeyID,
		Publisher:   key.Publisher,
		Fingerprint: hex.EncodeToString(sum[:]),
		AddedAt:     key.AddedAt,
	}, nil
}

// ListTrustedKeys returns locally trusted publisher keys sorted by key id.
func (s *Service) ListTrustedKeys() ([]TrustedKeySummary, error) {
	if s.settingsStore == nil {
		return nil, ErrExecutionUnavailable
	}
	keys, err := presets.LoadTrustedKeys(s.settingsStore)
	if err != nil {
		return nil, err
	}
	result := make([]TrustedKeySummary, 0, len(keys))
	for _, key := range keys {
		summary, err := summarizeTrustedKey(key)
		if err != nil {
			return nil, err
		}
		result = append(result, summary)
	}
	sort.Slice(result, func(i, j int) bool {
		return result[i].KeyID < result[j].KeyID
	})
	return result, nil
}

// RemoveTrustedKey removes one local trusted publisher key.
func (s *Service) RemoveTrustedKey(keyID string) error {
	if s.settingsStore == nil {
		return ErrExecutionUnavailable
	}
	if strings.TrimSpace(keyID) == "" {
		return fmt.Errorf("keyId is required")
	}
	return presets.RemoveTrustedKey(s.settingsStore, keyID)
}

// TrustPresetKey registers a base64-encoded Ed25519 public key from a local
// file. It never downloads or auto-discovers keys.
func (s *Service) TrustPresetKey(keyID, publisher, publicKeyPath string) (TrustedKeySummary, error) {
	return s.trustPresetKey(keyID, publisher, publicKeyPath, false)
}

// ReplacePresetKey atomically replaces an already trusted key. Existing
// signatures using the old material become unverifiable.
func (s *Service) ReplacePresetKey(keyID, publisher, publicKeyPath string) (TrustedKeySummary, error) {
	return s.trustPresetKey(keyID, publisher, publicKeyPath, true)
}

func (s *Service) trustPresetKey(keyID, publisher, publicKeyPath string, replace bool) (TrustedKeySummary, error) {
	if s.settingsStore == nil {
		return TrustedKeySummary{}, ErrExecutionUnavailable
	}
	publicKeyPath = strings.TrimSpace(publicKeyPath)
	if publicKeyPath == "" {
		return TrustedKeySummary{}, fmt.Errorf("public key file path is required")
	}
	info, err := os.Stat(publicKeyPath)
	if err != nil {
		return TrustedKeySummary{}, fmt.Errorf("read public key file: %w", err)
	}
	if info.IsDir() || info.Size() > 4096 {
		return TrustedKeySummary{}, fmt.Errorf("public key file must be a small regular file")
	}
	data, err := os.ReadFile(publicKeyPath)
	if err != nil {
		return TrustedKeySummary{}, fmt.Errorf("read public key file: %w", err)
	}
	var storeErr error
	if replace {
		storeErr = presets.ReplaceTrustedKey(s.settingsStore, keyID, publisher, strings.TrimSpace(string(data)))
	} else {
		storeErr = presets.TrustKey(s.settingsStore, keyID, publisher, strings.TrimSpace(string(data)))
	}
	if storeErr != nil {
		return TrustedKeySummary{}, storeErr
	}
	keys, err := presets.LoadTrustedKeys(s.settingsStore)
	if err != nil {
		return TrustedKeySummary{}, err
	}
	key, ok := keys[strings.TrimSpace(keyID)]
	if !ok {
		return TrustedKeySummary{}, fmt.Errorf("trusted key %q was not stored", keyID)
	}
	return summarizeTrustedKey(key)
}
