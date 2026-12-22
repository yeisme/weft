package plugins

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const (
	defaultStdioTimeout = 15 * time.Second
	maxStdioResponseLen = 2 * 1024 * 1024 // 2 MiB
)

var (
	validPluginIDRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}$`)
	validEnvKeyRe   = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,127}$`)
)

// PluginInfo is the redacted external view of an installed L3 plugin.
// It NEVER contains host filesystem paths or raw credentials.
type PluginInfo struct {
	ID              string   `json:"id"`
	Slug            string   `json:"slug"`
	Name            string   `json:"name"`
	Version         string   `json:"version"`
	License         string   `json:"license,omitempty"`
	Description     string   `json:"description,omitempty"`
	InteropSchema   string   `json:"interop_schema"`
	Capabilities    []string `json:"capabilities"`
	Permissions     []string `json:"permissions,omitempty"`
	Runtime         string   `json:"runtime"`
	Enabled         bool     `json:"enabled"`
	EnvAllowlist    []string `json:"env_allowlist,omitempty"`
	MCPTools        []string `json:"mcp_tools,omitempty"`
	MCPApps         []string `json:"mcp_apps,omitempty"`
	HandoffKinds    []string `json:"handoff_kinds,omitempty"`
	Schemas         []string `json:"schemas,omitempty"`
	Source          string   `json:"source"` // relative logical ref: "plugins/<slug>/weft-plugin.json"
	Valid           bool     `json:"valid"`
	ValidationError string   `json:"validation_error,omitempty"`
}

type pluginStateFile struct {
	Enabled   map[string]bool `json:"enabled"`
	UpdatedAt string          `json:"updated_at,omitempty"`
}

type loadedPlugin struct {
	info       PluginInfo
	manifest   domain.PluginInteropManifest
	pluginDir  string // internal only, never serialized
	entrypoint string // internal resolved path or command
}

// Manager coordinates L1 packs and L3 sandboxed plugins under ${WEFT_DATA}.
type Manager struct {
	mu         sync.Mutex
	dataDir    string
	pluginsDir string
	statePath  string
	packs      *PackLoader
}

// NewManager creates a plugin & pack manager rooted at dataDir.
func NewManager(dataDir string) *Manager {
	dir := strings.TrimSpace(dataDir)
	return &Manager{
		dataDir:    dir,
		pluginsDir: filepath.Join(dir, "plugins"),
		statePath:  filepath.Join(dir, "plugins_state.json"),
		packs:      NewPackLoader(dir),
	}
}

// Packs returns the L1 declarative pack loader.
func (m *Manager) Packs() *PackLoader {
	return m.packs
}

// ValidateManifest strictly validates a yeisme.plugin-interop.v1 manifest.
// Unknown fields are permitted during JSON unmarshaling for MuWeave interop.
func ValidateManifest(man domain.PluginInteropManifest) error {
	if strings.TrimSpace(man.InteropSchema) != domain.SchemaPluginInteropV1 {
		return domain.NewError(domain.ErrInvalidArgument, "interop_schema must be yeisme.plugin-interop.v1")
	}
	id := strings.TrimSpace(man.ID)
	if !validPluginIDRe.MatchString(id) {
		return domain.NewError(domain.ErrInvalidArgument, "plugin id must match ^[a-z0-9][a-z0-9._-]{0,63}$")
	}
	if strings.TrimSpace(man.Name) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "plugin name is required")
	}
	if strings.TrimSpace(man.Version) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "plugin version is required")
	}
	if len(man.Capabilities) == 0 {
		return domain.NewError(domain.ErrInvalidArgument, "plugin must declare at least one capability")
	}
	for _, capName := range man.Capabilities {
		if !domain.ValidPluginCapability(capName) {
			return domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("unsupported plugin capability %q", capName))
		}
	}
	if !domain.ValidPluginRuntime(man.Runtime) {
		return domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("unsupported plugin runtime %q", man.Runtime))
	}
	for _, envKey := range man.EnvAllowlist {
		if !validEnvKeyRe.MatchString(envKey) {
			return domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("invalid env_allowlist key %q", envKey))
		}
	}
	if ep := strings.TrimSpace(man.Entrypoint); ep != "" {
		if err := validateSafeRelativePathOrCommand(ep); err != nil {
			return err
		}
	}
	for _, arg := range man.Args {
		if strings.ContainsAny(arg, "\x00\r\n") {
			return domain.NewError(domain.ErrInvalidArgument, "plugin arg contains control characters")
		}
		if strings.Contains(arg, "..") {
			return domain.NewError(domain.ErrInvalidArgument, "plugin arg must not contain path traversal '..'")
		}
	}
	return nil
}

func validateSafeRelativePathOrCommand(ep string) error {
	if strings.ContainsAny(ep, "\x00\r\n;|&`$()") {
		return domain.NewError(domain.ErrInvalidArgument, "plugin entrypoint contains forbidden characters")
	}
	if strings.Contains(ep, "..") {
		return domain.NewError(domain.ErrInvalidArgument, "plugin entrypoint must not contain path traversal '..'")
	}
	if filepath.IsAbs(ep) || strings.HasPrefix(ep, "/") || strings.HasPrefix(ep, `\`) {
		return domain.NewError(domain.ErrInvalidArgument, "plugin entrypoint must not be an absolute path")
	}
	return nil
}

func (m *Manager) readStateUnlocked() (pluginStateFile, error) {
	raw, err := os.ReadFile(m.statePath)
	if errors.Is(err, os.ErrNotExist) {
		return pluginStateFile{Enabled: map[string]bool{}}, nil
	}
	if err != nil {
		return pluginStateFile{}, err
	}
	var st pluginStateFile
	if err := json.Unmarshal(raw, &st); err != nil {
		return pluginStateFile{}, fmt.Errorf("parse plugins_state.json: %w", err)
	}
	if st.Enabled == nil {
		st.Enabled = map[string]bool{}
	}
	return st, nil
}

func (m *Manager) writeStateUnlocked(st pluginStateFile) error {
	if err := os.MkdirAll(filepath.Dir(m.statePath), 0o700); err != nil {
		return err
	}
	st.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	raw, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return err
	}
	raw = append(raw, '\n')
	tmp := m.statePath + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, m.statePath)
}

func (m *Manager) scanLocked() ([]loadedPlugin, error) {
	st, err := m.readStateUnlocked()
	if err != nil {
		return nil, err
	}
	slugs := listSafeSubdirs(m.pluginsDir)
	out := make([]loadedPlugin, 0, len(slugs))
	for _, slug := range slugs {
		pDir := filepath.Join(m.pluginsDir, slug)
		manifestPath := filepath.Join(pDir, "weft-plugin.json")
		raw, err := os.ReadFile(manifestPath)
		if err != nil {
			continue
		}
		var man domain.PluginInteropManifest
		source := "plugins/" + slug + "/weft-plugin.json"
		if err := json.Unmarshal(raw, &man); err != nil {
			out = append(out, loadedPlugin{
				info: PluginInfo{
					ID:              slug,
					Slug:            slug,
					Name:            slug,
					Source:          source,
					Valid:           false,
					ValidationError: "invalid weft-plugin.json syntax",
				},
				pluginDir: pDir,
			})
			continue
		}
		if err := ValidateManifest(man); err != nil {
			out = append(out, loadedPlugin{
				info: PluginInfo{
					ID:              firstNonEmptyStr(man.ID, slug),
					Slug:            slug,
					Name:            firstNonEmptyStr(man.Name, slug),
					Version:         man.Version,
					InteropSchema:   man.InteropSchema,
					Runtime:         man.Runtime,
					Source:          source,
					Valid:           false,
					ValidationError: err.Error(),
				},
				manifest:  man,
				pluginDir: pDir,
			})
			continue
		}

		// Default disabled unless explicitly enabled in plugins_state.json (fail-closed).
		enabled := st.Enabled[man.ID]
		info := PluginInfo{
			ID:            man.ID,
			Slug:          slug,
			Name:          man.Name,
			Version:       man.Version,
			License:       man.License,
			Description:   man.Description,
			InteropSchema: man.InteropSchema,
			Capabilities:  append([]string(nil), man.Capabilities...),
			Permissions:   append([]string(nil), man.Permissions...),
			Runtime:       man.Runtime,
			Enabled:       enabled,
			EnvAllowlist:  append([]string(nil), man.EnvAllowlist...),
			MCPTools:      append([]string(nil), man.MCPTools...),
			MCPApps:       append([]string(nil), man.MCPApps...),
			HandoffKinds:  append([]string(nil), man.HandoffKinds...),
			Schemas:       append([]string(nil), man.Schemas...),
			Source:        source,
			Valid:         true,
		}
		out = append(out, loadedPlugin{
			info:       info,
			manifest:   man,
			pluginDir:  pDir,
			entrypoint: strings.TrimSpace(man.Entrypoint),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].info.ID < out[j].info.ID })
	return out, nil
}

// ListPlugins returns redacted metadata for all discovered L3 plugins under ${WEFT_DATA}/plugins/.
func (m *Manager) ListPlugins() ([]PluginInfo, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	loaded, err := m.scanLocked()
	if err != nil {
		return nil, err
	}
	out := make([]PluginInfo, 0, len(loaded))
	for _, lp := range loaded {
		out = append(out, lp.info)
	}
	return out, nil
}

// GetPlugin returns redacted metadata for a single plugin by ID or directory slug.
func (m *Manager) GetPlugin(idOrSlug string) (PluginInfo, bool, error) {
	list, err := m.ListPlugins()
	if err != nil {
		return PluginInfo{}, false, err
	}
	for _, p := range list {
		if p.ID == idOrSlug || p.Slug == idOrSlug {
			return p, true, nil
		}
	}
	return PluginInfo{}, false, nil
}

// SetEnabled persists the enable/disable state for a valid plugin into ${WEFT_DATA}/plugins_state.json (0600).
func (m *Manager) SetEnabled(idOrSlug string, enabled bool) (PluginInfo, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	loaded, err := m.scanLocked()
	if err != nil {
		return PluginInfo{}, err
	}
	var target *loadedPlugin
	for i := range loaded {
		if loaded[i].info.ID == idOrSlug || loaded[i].info.Slug == idOrSlug {
			target = &loaded[i]
			break
		}
	}
	if target == nil {
		return PluginInfo{}, domain.NewError(domain.ErrNotFound, "plugin not found")
	}
	if !target.info.Valid {
		return PluginInfo{}, domain.NewError(domain.ErrInvalidArgument, "cannot toggle invalid plugin: "+target.info.ValidationError)
	}
	st, err := m.readStateUnlocked()
	if err != nil {
		return PluginInfo{}, err
	}
	st.Enabled[target.info.ID] = enabled
	if err := m.writeStateUnlocked(st); err != nil {
		return PluginInfo{}, err
	}
	target.info.Enabled = enabled
	return target.info, nil
}

type stdioRPCRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      int    `json:"id"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

type stdioRPCResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

// InvokeStdio executes a single JSON-RPC 2.0 request against an enabled stdio-jsonrpc plugin
// with minimal env_allowlist isolation, context timeout, and process-group cleanup.
func (m *Manager) InvokeStdio(ctx context.Context, pluginID, method string, params any) (json.RawMessage, error) {
	if strings.TrimSpace(method) == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "method is required")
	}
	m.mu.Lock()
	loaded, err := m.scanLocked()
	m.mu.Unlock()
	if err != nil {
		return nil, err
	}
	var target *loadedPlugin
	for i := range loaded {
		if loaded[i].info.ID == pluginID || loaded[i].info.Slug == pluginID {
			target = &loaded[i]
			break
		}
	}
	if target == nil {
		return nil, domain.NewError(domain.ErrNotFound, "plugin not found")
	}
	if !target.info.Valid {
		return nil, domain.NewError(domain.ErrInvalidArgument, "plugin manifest is invalid")
	}
	if !target.info.Enabled {
		return nil, domain.NewError(domain.ErrPreconditionRequired, "plugin is disabled")
	}
	if target.manifest.Runtime != "stdio-jsonrpc" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "plugin runtime is not stdio-jsonrpc")
	}
	if target.entrypoint == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "plugin entrypoint is required for stdio-jsonrpc")
	}

	execPath, err := resolveSafeEntrypoint(target.pluginDir, target.entrypoint)
	if err != nil {
		return nil, err
	}

	runCtx := ctx
	var cancel context.CancelFunc
	if _, hasDeadline := ctx.Deadline(); !hasDeadline {
		runCtx, cancel = context.WithTimeout(ctx, defaultStdioTimeout)
		defer cancel()
	}

	cmd := exec.CommandContext(runCtx, execPath, target.manifest.Args...)
	cmd.Dir = target.pluginDir
	cmd.Env = buildAllowlistedEnv(target.manifest.EnvAllowlist)
	configureProcessGroup(cmd)

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	var stderrBuf bytes.Buffer
	cmd.Stderr = &limitedWriter{w: &stderrBuf, limit: 4096}

	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start plugin %s: %w", target.info.ID, err)
	}
	defer func() {
		killProcessGroup(cmd)
		_ = cmd.Wait()
	}()

	reqBytes, err := json.Marshal(stdioRPCRequest{
		JSONRPC: "2.0",
		ID:      1,
		Method:  method,
		Params:  params,
	})
	if err != nil {
		return nil, err
	}
	if _, err := stdin.Write(append(reqBytes, '\n')); err != nil {
		return nil, fmt.Errorf("write plugin request: %w", err)
	}
	_ = stdin.Close()

	type readRes struct {
		line []byte
		err  error
	}
	ch := make(chan readRes, 1)
	go func() {
		lr := io.LimitReader(stdout, maxStdioResponseLen)
		sc := bufio.NewScanner(lr)
		sc.Buffer(make([]byte, 0, 64*1024), maxStdioResponseLen)
		for sc.Scan() {
			line := bytes.TrimSpace(sc.Bytes())
			if len(line) == 0 {
				continue
			}
			cp := make([]byte, len(line))
			copy(cp, line)
			ch <- readRes{line: cp}
			return
		}
		if err := sc.Err(); err != nil {
			ch <- readRes{err: err}
			return
		}
		ch <- readRes{err: io.EOF}
	}()

	select {
	case <-runCtx.Done():
		killProcessGroup(cmd)
		return nil, fmt.Errorf("plugin %s timed out or cancelled: %w", target.info.ID, runCtx.Err())
	case res := <-ch:
		if res.err != nil {
			return nil, fmt.Errorf("read plugin %s response: %w", target.info.ID, res.err)
		}
		var rpcResp stdioRPCResponse
		if err := json.Unmarshal(res.line, &rpcResp); err != nil {
			return nil, fmt.Errorf("invalid plugin %s JSON-RPC response", target.info.ID)
		}
		if rpcResp.Error != nil {
			return nil, fmt.Errorf("plugin %s error (%d): %s", target.info.ID, rpcResp.Error.Code, domain.RedactSensitiveText(rpcResp.Error.Message))
		}
		return rpcResp.Result, nil
	}
}

func resolveSafeEntrypoint(pluginDir, entrypoint string) (string, error) {
	if err := validateSafeRelativePathOrCommand(entrypoint); err != nil {
		return "", err
	}
	// If entrypoint contains a slash or exists inside pluginDir, enforce containment inside pluginDir.
	if strings.Contains(entrypoint, "/") || strings.Contains(entrypoint, `\`) {
		candidate := filepath.Clean(filepath.Join(pluginDir, entrypoint))
		rel, err := filepath.Rel(pluginDir, candidate)
		if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return "", domain.NewError(domain.ErrInvalidArgument, "plugin entrypoint escapes plugin directory")
		}
		return candidate, nil
	}
	// Check if a file with that name exists directly inside pluginDir first.
	local := filepath.Join(pluginDir, entrypoint)
	if st, err := os.Stat(local); err == nil && !st.IsDir() {
		return local, nil
	}
	// Otherwise allow bare executable name resolved via PATH (e.g. "node", "python3").
	return entrypoint, nil
}

func buildAllowlistedEnv(allowlist []string) []string {
	env := make([]string, 0, len(allowlist)+1)
	if pathVal, ok := os.LookupEnv("PATH"); ok {
		env = append(env, "PATH="+pathVal)
	}
	seen := map[string]bool{"PATH": true}
	for _, key := range allowlist {
		if !validEnvKeyRe.MatchString(key) || seen[key] {
			continue
		}
		seen[key] = true
		if val, ok := os.LookupEnv(key); ok {
			env = append(env, key+"="+val)
		}
	}
	return env
}

type limitedWriter struct {
	w     *bytes.Buffer
	limit int
}

func (lw *limitedWriter) Write(p []byte) (int, error) {
	rem := lw.limit - lw.w.Len()
	if rem > 0 {
		if len(p) > rem {
			_, _ = lw.w.Write(p[:rem])
		} else {
			_, _ = lw.w.Write(p)
		}
	}
	return len(p), nil
}

func firstNonEmptyStr(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
