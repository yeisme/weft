// Package watch manages host-local auto-ingest watch folders persisted strictly
// at ${WEFT_DATA}/watch_folders.json (0600) — never in SQLite, .weftpack, or sync.
package watch

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	ConfigFileName = "watch_folders.json"
	ConfigVersion  = 1
)

// FolderRule represents one host-local watch folder entry in watch_folders.json.
type FolderRule struct {
	ID            string     `json:"id"`
	Path          string     `json:"path"`
	CollectionID  string     `json:"collection_id,omitempty"`
	Tags          []string   `json:"tags"`
	Stage         string     `json:"stage,omitempty"`
	Recursive     bool       `json:"recursive"`
	Enabled       bool       `json:"enabled"`
	CreatedAt     time.Time  `json:"created_at"`
	LastScanAt    *time.Time `json:"last_scan_at,omitempty"`
	ImportedCount int        `json:"imported_count,omitempty"`
}

// ToDTO converts a host-local rule to its wire representation.
func (r FolderRule) ToDTO() apitypes.WatchFolderConfigDTO {
	tags := append([]string(nil), r.Tags...)
	if tags == nil {
		tags = []string{}
	}
	stage := strings.TrimSpace(r.Stage)
	if stage == "" {
		stage = string(domain.StageSpark)
	}
	return apitypes.WatchFolderConfigDTO{
		ID:            r.ID,
		Path:          r.Path,
		CollectionID:  r.CollectionID,
		Tags:          tags,
		Stage:         stage,
		Recursive:     r.Recursive,
		Enabled:       r.Enabled,
		Paused:        !r.Enabled,
		CreatedAt:     r.CreatedAt,
		LastScanAt:    r.LastScanAt,
		ImportedCount: r.ImportedCount,
	}
}

type configFile struct {
	Version int          `json:"version"`
	Folders []FolderRule `json:"folders"`
}

// AddRuleInput defines parameters for adding a new watch folder rule.
type AddRuleInput struct {
	Path         string
	CollectionID string
	Tags         []string
	Stage        string
	Recursive    bool
	Enabled      *bool
}

// UpdateRulePatch defines mutable fields on an existing watch folder rule.
type UpdateRulePatch struct {
	CollectionID *string
	Tags         *[]string
	Stage        *string
	Recursive    *bool
	Enabled      *bool
}

// ConfigStore persists watch folder rules strictly at ${WEFT_DATA}/watch_folders.json (0600).
type ConfigStore struct {
	mu      sync.Mutex
	dataDir string
	path    string
}

// NewConfigStore returns a host-local watch folder config store under dataDir.
func NewConfigStore(dataDir string) *ConfigStore {
	clean := filepath.Clean(strings.TrimSpace(dataDir))
	return &ConfigStore{
		dataDir: clean,
		path:    filepath.Join(clean, ConfigFileName),
	}
}

// ConfigPath returns the host-local watch_folders.json path.
func (c *ConfigStore) ConfigPath() string { return c.path }

// DataDir returns the owning ${WEFT_DATA} directory.
func (c *ConfigStore) DataDir() string { return c.dataDir }

func newRuleID() string {
	var raw [12]byte
	_, _ = rand.Read(raw[:])
	return "wfd_" + hex.EncodeToString(raw[:])
}

func normalizeTags(raw []string) ([]string, error) {
	if len(raw) == 0 {
		return []string{}, nil
	}
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, s := range raw {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		t, err := domain.ParseTag(s)
		if err != nil {
			return nil, err
		}
		k := t.Key()
		if _, dup := seen[k]; dup {
			continue
		}
		seen[k] = struct{}{}
		out = append(out, k)
	}
	return out, nil
}

func normalizeStage(raw string) (string, error) {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return string(domain.StageSpark), nil
	}
	st := domain.AssetStage(s)
	if !st.Valid() {
		return "", domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("invalid stage %q", raw))
	}
	return string(st), nil
}

// ValidateWatchDir canonicalizes rawPath via EvalSymlinks and rejects root, OS system
// directories, sensitive paths, and any overlap with ${WEFT_DATA} (to prevent self-ingest loops).
func ValidateWatchDir(rawPath, dataDir string) (string, error) {
	trimmed := strings.TrimSpace(rawPath)
	if trimmed == "" {
		return "", domain.NewError(domain.ErrInvalidArgument, "watch directory path is required")
	}
	if strings.ContainsRune(trimmed, '\x00') {
		return "", domain.NewError(domain.ErrPathDenied, "invalid watch directory path")
	}
	if strings.HasPrefix(trimmed, "~/") || trimmed == "~" {
		home, err := os.UserHomeDir()
		if err != nil || strings.TrimSpace(home) == "" {
			return "", domain.NewError(domain.ErrInvalidArgument, "cannot expand home directory")
		}
		if trimmed == "~" {
			trimmed = home
		} else {
			trimmed = filepath.Join(home, strings.TrimPrefix(trimmed, "~/"))
		}
	}
	if phash.IsSensitivePath(trimmed) {
		return "", domain.NewError(domain.ErrPathDenied, "sensitive directory cannot be watched")
	}
	absPath, err := filepath.Abs(trimmed)
	if err != nil {
		return "", domain.WrapError(domain.ErrInvalidArgument, "resolve watch directory path", err)
	}
	if phash.IsSensitivePath(absPath) {
		return "", domain.NewError(domain.ErrPathDenied, "sensitive directory cannot be watched")
	}
	realPath, err := filepath.EvalSymlinks(absPath)
	if err != nil {
		return "", domain.WrapError(domain.ErrPathDenied, "watch directory does not exist or cannot be resolved", err)
	}
	cleaned := filepath.Clean(realPath)
	if cleaned == filepath.Dir(cleaned) {
		return "", domain.NewError(domain.ErrPathDenied, "filesystem root cannot be watched")
	}
	if phash.IsSensitivePath(cleaned) {
		return "", domain.NewError(domain.ErrPathDenied, "resolved sensitive directory cannot be watched")
	}
	if isForbiddenSystemDir(cleaned) {
		return "", domain.NewError(domain.ErrPathDenied, "system directory cannot be watched")
	}
	info, err := os.Stat(cleaned)
	if err != nil || !info.IsDir() {
		return "", domain.NewError(domain.ErrPathDenied, "watch path must be an existing directory")
	}
	if err := checkDataDirOverlap(cleaned, dataDir); err != nil {
		return "", err
	}
	return cleaned, nil
}

func checkDataDirOverlap(watchDir, dataDir string) error {
	if strings.TrimSpace(dataDir) == "" {
		return nil
	}
	absData, err := filepath.Abs(strings.TrimSpace(dataDir))
	if err != nil {
		return nil
	}
	realData := filepath.Clean(absData)
	if resolved, rErr := filepath.EvalSymlinks(absData); rErr == nil {
		realData = filepath.Clean(resolved)
	}
	if sameOrDescendant(realData, watchDir) || sameOrDescendant(watchDir, realData) {
		return domain.NewError(domain.ErrPathDenied, "watch directory cannot overlap WEFT_DATA directory")
	}
	return nil
}

func sameOrDescendant(parent, child string) bool {
	if sameCanonicalPath(parent, child) {
		return true
	}
	rel, err := filepath.Rel(parent, child)
	if err != nil {
		return false
	}
	return rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)) && !filepath.IsAbs(rel)
}

func isWithinRoot(root, target string) bool {
	rel, err := filepath.Rel(root, target)
	return err == nil && rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)) && !filepath.IsAbs(rel)
}

func sameCanonicalPath(a, b string) bool {
	if runtime.GOOS == "windows" || runtime.GOOS == "darwin" {
		return strings.EqualFold(filepath.Clean(a), filepath.Clean(b))
	}
	return filepath.Clean(a) == filepath.Clean(b)
}

func isForbiddenSystemDir(cleaned string) bool {
	slashed := strings.ToLower(filepath.ToSlash(cleaned))
	if slashed == "/" || slashed == "" {
		return true
	}
	// Exact-or-subtree banned OS system directories (POSIX + macOS + Windows).
	bannedPrefixes := []string{
		"/system",
		"/etc",
		"/private/etc",
		"/usr",
		"/bin",
		"/sbin",
		"/library",
		"/applications",
		"/dev",
		"/proc",
		"/sys",
		"/boot",
		"/root",
		"/run",
		"/opt",
		"/cores",
		"/private/var/db",
		"/private/var/root",
		"/private/var/log",
		"/private/var/run",
		"/private/var/vm",
		"/private/var/audit",
		"/private/var/spool",
		"/private/var/mail",
		"/var/db",
		"/var/root",
		"/var/log",
		"/var/run",
		"/var/lib",
		"/var/cache",
		"/var/spool",
		"/var/mail",
		"/var/backups",
		"c:/windows",
		"c:/program files",
		"c:/program files (x86)",
		"c:/programdata",
	}
	for _, pref := range bannedPrefixes {
		if slashed == pref || strings.HasPrefix(slashed, pref+"/") {
			return true
		}
	}
	// Reject /var and /private/var roots themselves (while allowing per-user temp subdirs like /private/var/folders/...).
	if slashed == "/var" || slashed == "/private/var" || slashed == "/private" || slashed == "/volumes" || slashed == "/users" || slashed == "/home" {
		return true
	}
	return false
}

func (c *ConfigStore) loadLocked() (configFile, error) {
	raw, err := os.ReadFile(c.path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return configFile{Version: ConfigVersion, Folders: []FolderRule{}}, nil
		}
		return configFile{}, domain.WrapError(domain.ErrInternal, "read watch_folders.json", err)
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return configFile{Version: ConfigVersion, Folders: []FolderRule{}}, nil
	}
	var cfg configFile
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return configFile{}, domain.WrapError(domain.ErrInvalidArgument, "invalid watch_folders.json", err)
	}
	if cfg.Version == 0 {
		cfg.Version = ConfigVersion
	}
	if cfg.Folders == nil {
		cfg.Folders = []FolderRule{}
	}
	for i := range cfg.Folders {
		if cfg.Folders[i].Tags == nil {
			cfg.Folders[i].Tags = []string{}
		}
		if cfg.Folders[i].Stage == "" {
			cfg.Folders[i].Stage = string(domain.StageSpark)
		}
	}
	return cfg, nil
}

func (c *ConfigStore) saveLocked(cfg configFile) error {
	if strings.TrimSpace(c.dataDir) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "data directory is required")
	}
	if err := os.MkdirAll(c.dataDir, 0o755); err != nil {
		return domain.WrapError(domain.ErrInternal, "create data directory", err)
	}
	if cfg.Version == 0 {
		cfg.Version = ConfigVersion
	}
	if cfg.Folders == nil {
		cfg.Folders = []FolderRule{}
	}
	raw, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	raw = append(raw, '\n')
	tmp := c.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return domain.WrapError(domain.ErrInternal, "write watch_folders.json", err)
	}
	if runtime.GOOS != "windows" {
		_ = os.Chmod(tmp, 0o600)
	}
	if err := os.Rename(tmp, c.path); err != nil {
		_ = os.Remove(tmp)
		return domain.WrapError(domain.ErrInternal, "commit watch_folders.json", err)
	}
	if runtime.GOOS != "windows" {
		_ = os.Chmod(c.path, 0o600)
	}
	return nil
}

// List returns all configured watch folder rules.
func (c *ConfigStore) List() ([]FolderRule, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	cfg, err := c.loadLocked()
	if err != nil {
		return nil, err
	}
	out := make([]FolderRule, len(cfg.Folders))
	copy(out, cfg.Folders)
	return out, nil
}

// Get looks up a watch folder rule by ID.
func (c *ConfigStore) Get(id string) (FolderRule, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return FolderRule{}, domain.NewError(domain.ErrInvalidArgument, "watch folder id is required")
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	cfg, err := c.loadLocked()
	if err != nil {
		return FolderRule{}, err
	}
	for _, r := range cfg.Folders {
		if r.ID == id {
			return r, nil
		}
	}
	return FolderRule{}, domain.NewError(domain.ErrNotFound, "watch folder not found")
}

// Add validates and persists a new host-local watch folder rule.
func (c *ConfigStore) Add(in AddRuleInput) (FolderRule, error) {
	canon, err := ValidateWatchDir(in.Path, c.dataDir)
	if err != nil {
		return FolderRule{}, err
	}
	tags, err := normalizeTags(in.Tags)
	if err != nil {
		return FolderRule{}, err
	}
	stage, err := normalizeStage(in.Stage)
	if err != nil {
		return FolderRule{}, err
	}
	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	cfg, err := c.loadLocked()
	if err != nil {
		return FolderRule{}, err
	}
	for _, existing := range cfg.Folders {
		if sameCanonicalPath(existing.Path, canon) {
			return FolderRule{}, domain.NewError(domain.ErrSolutionExists, "watch folder is already configured")
		}
	}
	rule := FolderRule{
		ID:           newRuleID(),
		Path:         canon,
		CollectionID: strings.TrimSpace(in.CollectionID),
		Tags:         tags,
		Stage:        stage,
		Recursive:    in.Recursive,
		Enabled:      enabled,
		CreatedAt:    time.Now().UTC(),
	}
	cfg.Folders = append(cfg.Folders, rule)
	if err := c.saveLocked(cfg); err != nil {
		return FolderRule{}, err
	}
	return rule, nil
}

// Update mutates an existing watch folder rule.
func (c *ConfigStore) Update(id string, patch UpdateRulePatch) (FolderRule, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return FolderRule{}, domain.NewError(domain.ErrInvalidArgument, "watch folder id is required")
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	cfg, err := c.loadLocked()
	if err != nil {
		return FolderRule{}, err
	}
	idx := -1
	for i, r := range cfg.Folders {
		if r.ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return FolderRule{}, domain.NewError(domain.ErrNotFound, "watch folder not found")
	}
	rule := cfg.Folders[idx]
	if patch.CollectionID != nil {
		rule.CollectionID = strings.TrimSpace(*patch.CollectionID)
	}
	if patch.Tags != nil {
		tags, err := normalizeTags(*patch.Tags)
		if err != nil {
			return FolderRule{}, err
		}
		rule.Tags = tags
	}
	if patch.Stage != nil {
		st, err := normalizeStage(*patch.Stage)
		if err != nil {
			return FolderRule{}, err
		}
		rule.Stage = st
	}
	if patch.Recursive != nil {
		rule.Recursive = *patch.Recursive
	}
	if patch.Enabled != nil {
		rule.Enabled = *patch.Enabled
	}
	cfg.Folders[idx] = rule
	if err := c.saveLocked(cfg); err != nil {
		return FolderRule{}, err
	}
	return rule, nil
}

// Remove deletes a watch folder rule by ID or canonical path.
func (c *ConfigStore) Remove(idOrPath string) (FolderRule, error) {
	key := strings.TrimSpace(idOrPath)
	if key == "" {
		return FolderRule{}, domain.NewError(domain.ErrInvalidArgument, "watch folder id or path is required")
	}
	canonKey := ""
	if resolved, err := filepath.Abs(key); err == nil {
		canonKey = filepath.Clean(resolved)
		if eval, eErr := filepath.EvalSymlinks(resolved); eErr == nil {
			canonKey = filepath.Clean(eval)
		}
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	cfg, err := c.loadLocked()
	if err != nil {
		return FolderRule{}, err
	}
	idx := -1
	for i, r := range cfg.Folders {
		if r.ID == key || (canonKey != "" && sameCanonicalPath(r.Path, canonKey)) {
			idx = i
			break
		}
	}
	if idx < 0 {
		return FolderRule{}, domain.NewError(domain.ErrNotFound, "watch folder not found")
	}
	removed := cfg.Folders[idx]
	cfg.Folders = append(cfg.Folders[:idx], cfg.Folders[idx+1:]...)
	if err := c.saveLocked(cfg); err != nil {
		return FolderRule{}, err
	}
	return removed, nil
}

// RecordScan updates last_scan_at and increments imported_count for a rule.
func (c *ConfigStore) RecordScan(id string, importedDelta int, at time.Time) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return nil
	}
	if at.IsZero() {
		at = time.Now().UTC()
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	cfg, err := c.loadLocked()
	if err != nil {
		return err
	}
	for i := range cfg.Folders {
		if cfg.Folders[i].ID == id {
			ts := at.UTC()
			cfg.Folders[i].LastScanAt = &ts
			if importedDelta > 0 {
				cfg.Folders[i].ImportedCount += importedDelta
			}
			return c.saveLocked(cfg)
		}
	}
	return nil
}
