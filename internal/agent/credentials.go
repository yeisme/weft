package agent

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/yeisme/weft/internal/domain"
)

// Credentials manages BYOK provider API keys in a strict 0600 local JSON file
// outside SQLite so plaintext secrets are never stored in the database or exports.
type Credentials struct{ path string }

var credentialsMu sync.Mutex

// NewCredentials returns a 0600 credential store under dataDir.
func NewCredentials(dataDir string) *Credentials {
	return &Credentials{path: filepath.Join(dataDir, "provider_credentials.json")}
}

func (c *Credentials) read() (map[string]string, error) {
	data := map[string]string{}
	info, err := os.Lstat(c.path)
	if errors.Is(err, os.ErrNotExist) {
		return data, nil
	}
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm() != 0o600 {
		return nil, domain.NewError(domain.ErrLocked, "credential file is inaccessible or has unsafe permissions")
	}
	raw, err := os.ReadFile(c.path)
	if err != nil || json.Unmarshal(raw, &data) != nil || data == nil {
		return nil, domain.NewError(domain.ErrLocked, "cannot read credential file")
	}
	return data, nil
}

func (c *Credentials) GetToken(id string) (string, error) {
	if c == nil || id == "" {
		return "", nil
	}
	credentialsMu.Lock()
	defer credentialsMu.Unlock()
	m, err := c.read()
	return m[id], err
}

func (c *Credentials) HasToken(id string) (bool, error) {
	v, err := c.GetToken(id)
	return v != "", err
}

func (c *Credentials) SetToken(id, token string) error {
	if c == nil || !domain.ValidSlug(id) || strings.ContainsAny(token, "\r\n\x00") {
		return invalid("invalid credential")
	}
	credentialsMu.Lock()
	defer credentialsMu.Unlock()
	m, err := c.read()
	if err != nil {
		return err
	}
	if token == "" {
		if _, ok := m[id]; !ok {
			return nil
		}
		delete(m, id)
	} else {
		m[id] = token
	}
	raw, err := json.Marshal(m)
	if err != nil {
		return err
	}
	return writeAtomic0600(c.path, raw)
}

func (c *Credentials) DeleteToken(id string) error { return c.SetToken(id, "") }

func writeAtomic0600(path string, data []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return domain.WrapError(domain.ErrInternal, "prepare credential directory", err)
	}
	tmp, err := os.CreateTemp(dir, ".weft-cred-*.tmp")
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "stage credential file", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return domain.WrapError(domain.ErrInternal, "chmod credential file", err)
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return domain.WrapError(domain.ErrInternal, "write credential file", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return domain.WrapError(domain.ErrInternal, "sync credential file", err)
	}
	if err := tmp.Close(); err != nil {
		return domain.WrapError(domain.ErrInternal, "close credential file", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return domain.WrapError(domain.ErrInternal, "commit credential file", err)
	}
	cleanup = false
	return nil
}
