package license

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestIssueVerifyAndProducts(t *testing.T) {
	pub, priv, err := Keygen()
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	key, err := Issue(priv, Payload{KeyID: "k1", Plan: "pro", Edition: "creator", Product: "suite", Holder: "Test", IssuedAt: now.Format(time.RFC3339), ExpiresAt: now.Add(time.Hour).Format(time.RFC3339), Features: []string{"remote_acp"}})
	if err != nil {
		t.Fatal(err)
	}
	got, err := Verify(key, now, pub)
	if err != nil {
		t.Fatal(err)
	}
	if got.Product != "suite" || got.KeyID != "k1" {
		t.Fatalf("payload = %+v", got)
	}
	if _, err := Verify(key, now.Add(2*time.Hour), pub); err == nil {
		t.Fatal("expired key accepted")
	}
	if _, err := Verify(strings.Replace(key, "WEFT-PRO.", "BAD.", 1), now, pub); err == nil {
		t.Fatal("bad prefix accepted")
	}
}

func TestManagerTrialRollbackAndPermissions(t *testing.T) {
	dir := t.TempDir()
	m := NewManager(dir)
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	if _, err := m.StartTrial(start); err != nil {
		t.Fatal(err)
	}
	e, err := m.Entitlements(start.Add(24*time.Hour), Usage{})
	if err != nil || !e.TrialActive || e.TrialDaysLeft != 13 {
		t.Fatalf("trial = %+v err=%v", e, err)
	}
	if _, err := m.StartTrial(start.Add(15 * 24 * time.Hour)); err == nil {
		t.Fatal("expired trial restarted")
	}
	if _, err := m.Entitlements(start.Add(-24*time.Hour), Usage{}); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(filepath.Join(dir, "license.json"))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("mode=%o", info.Mode().Perm())
	}
}

func TestVerifyEnvironmentPublicKey(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	key, err := Issue(priv, Payload{Plan: "pro", Holder: "env"})
	if err != nil {
		t.Fatal(err)
	}
	_ = os.Setenv("WEFT_LICENSE_PUBKEY", base64.RawURLEncoding.EncodeToString(pub))
	defer os.Unsetenv("WEFT_LICENSE_PUBKEY")
	if _, err := Verify(key, time.Now()); err != nil {
		t.Fatal(err)
	}
}
