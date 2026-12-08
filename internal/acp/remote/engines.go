package remote

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

// EngineSpec defines one canonical engine in the locked 6-engine registry.
type EngineSpec struct {
	ID                 EngineID    `json:"engine_id"`
	Family             string      `json:"family"`
	Label              string      `json:"label"`
	CandidateCommands  []string    `json:"candidate_commands"`
	DefaultArgs        []string    `json:"default_args"`
	SupportsResume     bool        `json:"supports_resume"`
	SupportsLoad       bool        `json:"supports_load"`
	LocalOnlyNonRoute  bool        `json:"local_only_non_route"`
	DefaultSandboxTier SandboxTier `json:"default_sandbox_tier"`
	SubprocessRequired bool        `json:"subprocess_required"`
}

// EngineAttestation summarizes the discovered binary provenance and compliance metadata for one engine.
// ResolvedPath is always masked so raw host home directory paths never leak in JSON output.
type EngineAttestation struct {
	EngineID           EngineID    `json:"engine_id"`
	Family             string      `json:"family"`
	Label              string      `json:"label"`
	Installed          bool        `json:"installed"`
	ResolvedPath       string      `json:"resolved_path,omitempty"`
	BinarySHA256       string      `json:"binary_sha256,omitempty"`
	DefaultArgs        []string    `json:"default_args"`
	LocalOnlyNonRoute  bool        `json:"local_only_non_route"`
	DefaultSandboxTier SandboxTier `json:"default_sandbox_tier"`
	SubprocessRequired bool        `json:"subprocess_required"`
	ComplianceNotes    []string    `json:"compliance_notes,omitempty"`
}

// Registry holds the locked 6-engine catalog (claude-acp, codex-acp, agy-acp, pi-acp, opencode-acp, mcp-native).
type Registry struct {
	mu      sync.RWMutex
	specs   map[EngineID]EngineSpec
	lookFn  func(string) (string, error)
	homeDir string
}

// NewRegistry builds the canonical 6-engine registry with shell-free binary discovery.
func NewRegistry(homeDir string) *Registry {
	if strings.TrimSpace(homeDir) == "" {
		homeDir, _ = os.UserHomeDir()
	}
	specs := map[EngineID]EngineSpec{
		EngineClaudeACP: {
			ID:                 EngineClaudeACP,
			Family:             "claude",
			Label:              "Claude Code",
			CandidateCommands:  []string{"claude-agent-acp", "claude-code-acp", "claude"},
			DefaultArgs:        []string{},
			SupportsResume:     true,
			SupportsLoad:       true,
			LocalOnlyNonRoute:  false,
			DefaultSandboxTier: SandboxTier1OS,
			SubprocessRequired: true,
		},
		EngineCodexACP: {
			ID:                 EngineCodexACP,
			Family:             "codex",
			Label:              "Codex",
			CandidateCommands:  []string{"codex-acp", "codex"},
			DefaultArgs:        []string{},
			SupportsResume:     true,
			SupportsLoad:       true,
			LocalOnlyNonRoute:  false,
			DefaultSandboxTier: SandboxTier1OS,
			SubprocessRequired: true,
		},
		EngineAGYACP: {
			ID:                 EngineAGYACP,
			Family:             "agy",
			Label:              "Antigravity (AGY)",
			CandidateCommands:  []string{"agy"},
			DefaultArgs:        []string{"acp"},
			SupportsResume:     true,
			SupportsLoad:       true,
			LocalOnlyNonRoute:  true, // Strictly local-only; never reverse-proxied or routed remotely.
			DefaultSandboxTier: SandboxTier1OS,
			SubprocessRequired: true,
		},
		EnginePiACP: {
			ID:                 EnginePiACP,
			Family:             "pi",
			Label:              "Pi / OMP",
			CandidateCommands:  []string{"omp", "pi"},
			DefaultArgs:        []string{"acp"},
			SupportsResume:     false,
			SupportsLoad:       true,
			LocalOnlyNonRoute:  false,
			DefaultSandboxTier: SandboxTier1OS,
			SubprocessRequired: true,
		},
		EngineOpenCodeACP: {
			ID:                 EngineOpenCodeACP,
			Family:             "opencode",
			Label:              "OpenCode",
			CandidateCommands:  []string{"opencode"},
			DefaultArgs:        []string{"acp"},
			SupportsResume:     true,
			SupportsLoad:       true,
			LocalOnlyNonRoute:  false,
			DefaultSandboxTier: SandboxTier1OS,
			SubprocessRequired: true,
		},
		EngineMCPNative: {
			ID:                 EngineMCPNative,
			Family:             "mcp",
			Label:              "MCP-Native Agent",
			CandidateCommands:  []string{},
			DefaultArgs:        []string{},
			SupportsResume:     true,
			SupportsLoad:       true,
			LocalOnlyNonRoute:  false,
			DefaultSandboxTier: SandboxTier1OS,
			SubprocessRequired: false,
		},
	}
	return &Registry{
		specs:   specs,
		lookFn:  exec.LookPath,
		homeDir: homeDir,
	}
}

// SetLookPathForTest overrides binary lookup in tests without spawning shells.
func (r *Registry) SetLookPathForTest(fn func(string) (string, error)) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if fn == nil {
		r.lookFn = exec.LookPath
		return
	}
	r.lookFn = fn
}

// Get returns the EngineSpec for id, rejecting any engine outside the locked 6-engine enum.
func (r *Registry) Get(id EngineID) (EngineSpec, error) {
	if !IsValidEngineID(id) {
		return EngineSpec{}, NewWireError(CodeEngineNotAttested, "unknown engine_id: "+string(id))
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	spec, ok := r.specs[id]
	if !ok {
		return EngineSpec{}, NewWireError(CodeEngineNotAttested, "engine not registered: "+string(id))
	}
	return spec, nil
}

// ListSpecs returns all 6 canonical engine specs in deterministic order.
func (r *Registry) ListSpecs() []EngineSpec {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]EngineSpec, 0, len(AllEngineIDs))
	for _, id := range AllEngineIDs {
		if spec, ok := r.specs[id]; ok {
			out = append(out, spec)
		}
	}
	return out
}

// Discover probes all 6 engines without invoking any shell, computes SHA-256 digests,
// and masks any resolved path under $HOME to `~/` so raw host paths never leak.
func (r *Registry) Discover() []EngineAttestation {
	specs := r.ListSpecs()
	r.mu.RLock()
	lookFn := r.lookFn
	homeDir := r.homeDir
	r.mu.RUnlock()

	out := make([]EngineAttestation, 0, len(specs))
	for _, spec := range specs {
		argsCopy := append([]string{}, spec.DefaultArgs...)
		att := EngineAttestation{
			EngineID:           spec.ID,
			Family:             spec.Family,
			Label:              spec.Label,
			DefaultArgs:        argsCopy,
			LocalOnlyNonRoute:  spec.LocalOnlyNonRoute,
			DefaultSandboxTier: spec.DefaultSandboxTier,
			SubprocessRequired: spec.SubprocessRequired,
		}
		if spec.ID == EngineAGYACP {
			att.ComplianceNotes = []string{
				"default_1x_without_agent_flag",
				CodeAGYReverseProxyProhibited,
			}
		}
		if !spec.SubprocessRequired {
			att.Installed = true
			out = append(out, att)
			continue
		}
		for _, bin := range spec.CandidateCommands {
			resolved, err := lookFn(bin)
			if err != nil || strings.TrimSpace(resolved) == "" {
				continue
			}
			if realPath, rerr := filepath.EvalSymlinks(resolved); rerr == nil {
				resolved = realPath
			}
			if sum, herr := sha256File(resolved); herr == nil {
				att.Installed = true
				att.ResolvedPath = MaskHomePath(resolved, homeDir)
				att.BinarySHA256 = sum
				break
			}
		}
		out = append(out, att)
	}
	return out
}

// ValidateRemoteEngine enforces that an engine is in the locked 6-engine registry
// and is permitted to run over a remote ACP tunnel (failing closed on agy-acp).
func ValidateRemoteEngine(id EngineID) error {
	clean := EngineID(strings.TrimSpace(string(id)))
	if clean == EngineAGYACP {
		return NewWireError(CodeAGYReverseProxyProhibited, "agy-acp is strictly local-only and cannot be routed or reverse-proxied over remote ACP")
	}
	if !IsValidEngineID(clean) {
		return NewWireError(CodeEngineNotAttested, "unknown or unattested engine_id: "+string(clean))
	}
	return nil
}

// FilterRemoteEngines removes any invalid or local-only engine (such as agy-acp) from a remote node's list.
func FilterRemoteEngines(raw []string) ([]string, error) {
	out := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, s := range raw {
		id := EngineID(strings.TrimSpace(s))
		if id == "" {
			continue
		}
		if id == EngineAGYACP {
			return nil, NewWireError(CodeAGYReverseProxyProhibited, "agy-acp is strictly local-only and cannot be registered on a remote ACP node")
		}
		if !IsValidEngineID(id) {
			return nil, NewWireError(CodeEngineNotAttested, "unknown engine_id: "+string(id))
		}
		if _, ok := seen[string(id)]; ok {
			continue
		}
		seen[string(id)] = struct{}{}
		out = append(out, string(id))
	}
	return out, nil
}

var homePrefixPattern = regexp.MustCompile(`(?i)^/(?:[u]sers|home)/[^/]+(?:/(.*))?$`)

// MaskHomePath replaces $HOME (or OS user-home directory prefixes) with `~/`
// so host usernames and absolute home directory paths never appear in API responses.
func MaskHomePath(resolved, homeDir string) string {
	clean := filepath.ToSlash(filepath.Clean(strings.TrimSpace(resolved)))
	if clean == "" || clean == "." {
		return ""
	}
	candidates := []string{}
	if h := strings.TrimSpace(homeDir); h != "" {
		candidates = append(candidates, h)
		if evalH, err := filepath.EvalSymlinks(h); err == nil && evalH != h {
			candidates = append(candidates, evalH)
		}
	}
	for _, rawH := range candidates {
		home := filepath.ToSlash(filepath.Clean(rawH))
		if home == "" || home == "/" || home == "." {
			continue
		}
		if clean == home {
			return "~"
		}
		if strings.HasPrefix(clean, home+"/") {
			return "~/" + strings.TrimPrefix(clean, home+"/")
		}
	}
	if m := homePrefixPattern.FindStringSubmatch(clean); len(m) == 2 {
		if m[1] == "" {
			return "~"
		}
		return "~/" + m[1]
	}
	return clean
}

func sha256File(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
