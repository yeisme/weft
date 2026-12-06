package remotes

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/fsx"
)

type Credentials struct{ path string }

var credentialsMu sync.Mutex

func NewCredentials(dataDir string) *Credentials {
	return &Credentials{filepath.Join(dataDir, "remote_credentials.json")}
}

func (c *Credentials) read() (map[string]string, error) {
	data := map[string]string{}
	info, e := os.Lstat(c.path)
	if errors.Is(e, os.ErrNotExist) {
		return data, nil
	}
	if e != nil || !info.Mode().IsRegular() || info.Mode().Perm() != 0600 {
		return nil, domain.NewError(domain.ErrLocked, "credential file is inaccessible or has unsafe permissions")
	}
	b, e := os.ReadFile(c.path)
	if e != nil || json.Unmarshal(b, &data) != nil || data == nil {
		return nil, domain.NewError(domain.ErrLocked, "cannot read credential file")
	}
	return data, nil
}

func (c *Credentials) GetToken(id string) (string, error) {
	credentialsMu.Lock()
	defer credentialsMu.Unlock()
	m, e := c.read()
	return m[id], e
}

func (c *Credentials) HasToken(id string) (bool, error) { v, e := c.GetToken(id); return v != "", e }
func (c *Credentials) SetToken(id, token string) error {
	if !domain.ValidRemoteID(id) || strings.ContainsAny(token, "\r\n\x00") {
		return invalid("invalid credential")
	}
	credentialsMu.Lock()
	defer credentialsMu.Unlock()
	m, e := c.read()
	if e != nil {
		return e
	}
	if token == "" {
		if _, ok := m[id]; !ok {
			return nil
		}
		delete(m, id)
	} else {
		m[id] = token
	}
	b, e := json.Marshal(m)
	if e != nil {
		return e
	}
	return fsx.WriteAtomic(c.path, b, 0600)
}

func (c *Credentials) DeleteToken(id string) error { return c.SetToken(id, "") }
