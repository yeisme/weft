package license

import (
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

type State struct {
	LicenseKey     string `json:"license_key,omitempty"`
	TrialStartedAt string `json:"trial_started_at,omitempty"`
	TrialEndsAt    string `json:"trial_ends_at,omitempty"`
	LastSeenAt     string `json:"last_seen_at,omitempty"`
}

type Manager struct {
	dataDir string
	path    string
	mu      sync.Mutex
	state   State
	loaded  bool
	now     func() time.Time
	verifier Verifier
}

func NewManager(dataDir string, opts ...Verifier) *Manager {
	m := &Manager{dataDir: dataDir, path: filepath.Join(dataDir, "license.json"), now: func() time.Time { return time.Now().UTC() }}
	if len(opts) > 0 { m.verifier = opts[0] }
	return m
}
func (m *Manager) load() error {
	if m.loaded {
		return nil
	}
	m.loaded = true
	b, err := os.ReadFile(m.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(b, &m.state)
}
func (m *Manager) effectiveNow(now time.Time) time.Time {
	if now.IsZero() {
		now = m.now()
	}
	now = now.UTC()
	if t, err := parseTime(m.state.LastSeenAt); err == nil && now.Before(t) {
		return t
	}
	return now
}
func (m *Manager) persist() error {
	if m.dataDir == "" {
		return errors.New("license data directory is required")
	}
	if err := os.MkdirAll(m.dataDir, 0o700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(m.state, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(m.dataDir, ".license-*.tmp")
	if err != nil {
		return err
	}
	name := tmp.Name()
	defer os.Remove(name)
	if err = tmp.Chmod(0o600); err == nil {
		_, err = tmp.Write(b)
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(name, m.path)
}
func (m *Manager) touch(now time.Time) {
	m.state.LastSeenAt = m.effectiveNow(now).Format(time.RFC3339Nano)
}

func (m *Manager) Snapshot(now time.Time) (State, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.load(); err != nil {
		return State{}, err
	}
	n := m.effectiveNow(now)
	m.touch(n)
	if err := m.persist(); err != nil {
		return State{}, err
	}
	return m.state, nil
}
func (m *Manager) Activate(key string, now time.Time, pubkeys ...ed25519.PublicKey) (Payload, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.load(); err != nil {
		return Payload{}, err
	}
	if len(pubkeys) == 0 { pubkeys = m.verifier.PublicKeys }
	parsed, err := Verify(key, m.effectiveNow(now), pubkeys...)
	if err != nil {
		return Payload{}, domain.WrapError(domain.ErrInvalidArgument, "invalid license key", err)
	}
	m.state.LicenseKey = key
	m.touch(now)
	return parsed, m.persist()
}
func (m *Manager) Clear(now time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.load(); err != nil {
		return err
	}
	m.state.LicenseKey = ""
	m.touch(now)
	return m.persist()
}
func (m *Manager) StartTrial(now time.Time) (State, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.load(); err != nil {
		return State{}, err
	}
	n := m.effectiveNow(now)
	start, _ := parseTime(m.state.TrialStartedAt)
	end, _ := parseTime(m.state.TrialEndsAt)
	if !start.IsZero() || !end.IsZero() {
		if n.Before(end) {
			m.touch(n)
			return m.state, m.persist()
		}
		return State{}, domain.NewError(domain.ErrProRequired, "14-day local Pro trial has already been used").WithDetails(map[string]any{"feature": "trial"})
	}
	m.state.TrialStartedAt, m.state.TrialEndsAt = n.Format(time.RFC3339Nano), n.Add(14*24*time.Hour).Format(time.RFC3339Nano)
	m.touch(n)
	return m.state, m.persist()
}
func (m *Manager) Entitlements(now time.Time, usage Usage) (Entitlements, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.load(); err != nil {
		return Entitlements{}, err
	}
	n := m.effectiveNow(now)
	start, _ := parseTime(m.state.TrialStartedAt)
	end, _ := parseTime(m.state.TrialEndsAt)
	trial, days := activeTrial(start, end, n)
	e := Entitlements{Tier: "free", Source: "none", TrialActive: trial, TrialUsed: !start.IsZero(), TrialDaysLeft: days, TrialStartedAt: m.state.TrialStartedAt, TrialEndsAt: m.state.TrialEndsAt, Mode: EntitlementMode(), Limits: FreeLimits, Usage: usage}
	if trial {
		e.Tier, e.Source, e.ProActive, e.Limits = "trial", "trial", true, ProLimits
	}
	if m.state.LicenseKey != "" {
		if p, err := Verify(m.state.LicenseKey, n, m.verifier.PublicKeys...); err == nil {
			e.Tier, e.Source, e.ProActive, e.License, e.Limits = strings.ToLower(p.Plan), "license_key", true, &p, ProLimits
		}
	}
	m.touch(n)
	if err := m.persist(); err != nil {
		return Entitlements{}, err
	}
	return e, nil
}
