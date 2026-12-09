// Package license implements offline, signed Weft license keys and local
// trial state without external crypto dependencies.
package license

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"
)

const keyPrefix = "WEFT-PRO."

// BuiltinPublicKeyHex is the release verification key. Releases replace this
// value during packaging. It intentionally contains no private key material.
const BuiltinPublicKeyHex = "0000000000000000000000000000000000000000000000000000000000000000"

var BuiltinPublicKey = func() ed25519.PublicKey {
	b, _ := hex.DecodeString(BuiltinPublicKeyHex)
	return ed25519.PublicKey(b)
}()

type Payload struct {
	KeyID     string   `json:"key_id"`
	Plan      string   `json:"plan"`
	Edition   string   `json:"edition"`
	Product   string   `json:"product,omitempty"`
	Holder    string   `json:"holder"`
	Email     string   `json:"email,omitempty"`
	Seats     int      `json:"seats"`
	IssuedAt  string   `json:"issued_at"`
	ExpiresAt string   `json:"expires_at,omitempty"`
	Features  []string `json:"features,omitempty"`
}

// Verifier provides an injectable public-key set for tests and deployments
// that rotate verification keys without changing the process environment.
type Verifier struct {
	PublicKeys []ed25519.PublicKey
}

func NewVerifier(pubkeys ...ed25519.PublicKey) Verifier { return Verifier{PublicKeys: pubkeys} }

func (v Verifier) Verify(key string, now time.Time) (Payload, error) {
	return Verify(key, now, v.PublicKeys...)
}

func Keygen() (ed25519.PublicKey, ed25519.PrivateKey, error) { return ed25519.GenerateKey(rand.Reader) }

func Issue(priv ed25519.PrivateKey, payload Payload) (string, error) {
	if len(priv) != ed25519.PrivateKeySize {
		return "", errors.New("invalid Ed25519 private key")
	}
	if payload.Product == "" {
		payload.Product = "weft"
	}
	if payload.Plan == "" {
		payload.Plan = "pro"
	}
	if payload.IssuedAt == "" {
		payload.IssuedAt = time.Now().UTC().Format(time.RFC3339)
	}
	if err := validatePayload(payload); err != nil {
		return "", err
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	enc := base64.RawURLEncoding
	p := enc.EncodeToString(b)
	s := enc.EncodeToString(ed25519.Sign(priv, b))
	return keyPrefix + p + "." + s, nil
}

func Verify(key string, now time.Time, pubkeys ...ed25519.PublicKey) (Payload, error) {
	var out Payload
	parts := strings.Split(strings.TrimSpace(key), ".")
	if len(parts) != 3 || parts[0] != "WEFT-PRO" {
		return out, errors.New("invalid license key prefix or format")
	}
	enc := base64.RawURLEncoding
	payloadBytes, err := enc.DecodeString(parts[1])
	if err != nil {
		return out, errors.New("invalid license payload encoding")
	}
	sig, err := enc.DecodeString(parts[2])
	if err != nil || len(sig) != ed25519.SignatureSize {
		return out, errors.New("invalid license signature encoding")
	}
	if err := json.Unmarshal(payloadBytes, &out); err != nil {
		return out, errors.New("invalid license payload")
	}
	if err := validatePayload(out); err != nil {
		return out, err
	}
	keys := []ed25519.PublicKey{BuiltinPublicKey}
	keys = append(keys, pubkeys...)
	keys = append(keys, envPublicKeys()...)
	valid := false
	for _, pub := range keys {
		if len(pub) == ed25519.PublicKeySize && ed25519.Verify(pub, payloadBytes, sig) {
			valid = true
			break
		}
	}
	if !valid {
		return Payload{}, errors.New("license signature verification failed")
	}
	if now.IsZero() {
		now = time.Now().UTC()
	}
	if strings.TrimSpace(out.ExpiresAt) != "" {
		exp, err := parseTime(out.ExpiresAt)
		if err != nil || !now.Before(exp) {
			return Payload{}, errors.New("license has expired")
		}
	}
	return out, nil
}

func validatePayload(p Payload) error {
	switch strings.ToLower(strings.TrimSpace(p.Plan)) {
	case "pro", "studio", "team":
	default:
		return fmt.Errorf("unsupported license plan %q", p.Plan)
	}
	switch strings.ToLower(strings.TrimSpace(p.Product)) {
	case "", "weft", "suite":
	default:
		return fmt.Errorf("unsupported license product %q", p.Product)
	}
	if p.Seats < 0 {
		return errors.New("license seats cannot be negative")
	}
	if strings.TrimSpace(p.IssuedAt) != "" {
		if _, err := parseTime(p.IssuedAt); err != nil {
			return errors.New("invalid issued_at")
		}
	}
	if strings.TrimSpace(p.ExpiresAt) != "" {
		if _, err := parseTime(p.ExpiresAt); err != nil {
			return errors.New("invalid expires_at")
		}
	}
	return nil
}

func parseTime(raw string) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t.UTC(), nil
	}
	if t, err := time.Parse("2006-01-02", raw); err == nil {
		return t.UTC(), nil
	}
	return time.Time{}, errors.New("invalid time")
}

func envPublicKeys() []ed25519.PublicKey {
	var out []ed25519.PublicKey
	for _, raw := range strings.Split(os.Getenv("WEFT_LICENSE_PUBKEY"), ",") {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		var b []byte
		if v, err := hex.DecodeString(raw); err == nil {
			b = v
		} else if v, err := base64.RawURLEncoding.DecodeString(raw); err == nil {
			b = v
		} else if v, err := base64.URLEncoding.DecodeString(raw); err == nil {
			b = v
		} else {
			continue
		}
		if len(b) == ed25519.PublicKeySize {
			out = append(out, ed25519.PublicKey(b))
		}
	}
	return out
}
