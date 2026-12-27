package mcpserver

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// ConnectHostSpec describes a supported MCP host connector in Weft's 14-host matrix.
type ConnectHostSpec struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Category        string `json:"category"` // "overseas" | "domestic"
	Format          string `json:"format"`   // "json" | "toml" | "form"
	RootKey         string `json:"root_key,omitempty"`
	Transport       string `json:"transport"`  // "stdio" | "http" | "manual"
	UISupport       string `json:"ui_support"` // "native" | "bridge" | "fallback"
	FallbackSupport bool   `json:"fallback_support"`
	ApprovalSupport bool   `json:"approval_support"`
	ConfigPathHint  string `json:"config_path_hint"`
	Notes           string `json:"notes,omitempty"`
}

// ConnectOptions configures PlanConnect and ApplyConnect.
type ConnectOptions struct {
	Host       string `json:"host"`
	HomeDir    string `json:"-"`
	DSHHome    string `json:"-"`
	ConfigPath string `json:"-"`
	Endpoint   string `json:"endpoint,omitempty"`
	HTTPMode   bool   `json:"http_mode,omitempty"`
	AllowWrite bool   `json:"allow_write,omitempty"`
	Toolset    string `json:"toolset,omitempty"`
}

// ConnectFormField represents one manual form field (e.g., for Doubao UI setup).
type ConnectFormField struct {
	Key      string `json:"key"`
	Label    string `json:"label"`
	Value    string `json:"value"`
	Required bool   `json:"required"`
	Hint     string `json:"hint,omitempty"`
}

// ConnectPlan is the dry-run plan produced by PlanConnect.
// Host filesystem paths are tagged json:"-" so serialized API responses never leak them.
type ConnectPlan struct {
	Host           string `json:"host"`
	Name           string `json:"name"`
	Category       string `json:"category"`
	Format         string `json:"format"`
	Transport      string `json:"transport"`
	ConfigPath     string `json:"-"`
	ConfigPathHint string `json:"config_path_hint"`
	DryRun         bool   `json:"dry_run"`
	ManualOnly     bool   `json:"manual_only,omitempty"`
	Exists         bool   `json:"exists"`
	BackupHint     string `json:"backup_hint,omitempty"`
	// Preview is the Weft entry alone, in the shape this host's file wants it. Whatever else the file holds may include
	// the keys of other services, so it is never shown, sent or logged.
	Preview string `json:"preview"`
	// CannotMerge means the file is there but is not strict JSON (Zed allows comments), so only its owner can put the entry in.
	CannotMerge     bool               `json:"cannot_merge,omitempty"`
	PrintFormFields []ConnectFormField `json:"print_form_fields,omitempty"`
	Notes           string             `json:"notes,omitempty"`

	content  string // the whole file, as ApplyConnect writes it
	mergeErr error
}

// ConnectApplyResult is returned by ApplyConnect.
type ConnectApplyResult struct {
	Plan           ConnectPlan `json:"plan"`
	Applied        bool        `json:"applied"`
	ManualRequired bool        `json:"manual_required,omitempty"`
	BackupPath     string      `json:"-"`
	BackedUp       bool        `json:"backed_up"`
}

// HostCheck is the redacted health/capability response returned by CheckHostConnect.
type HostCheck struct {
	Connected       bool   `json:"connected"`
	Status          string `json:"status"`
	Host            string `json:"host"`
	Protocol        string `json:"protocol"`
	UISupport       string `json:"ui_support"`
	FallbackSupport bool   `json:"fallback_support"`
	ApprovalSupport bool   `json:"approval_support"`
	Version         string `json:"version"`
	Hint            string `json:"hint"`
}

// SkillZipOptions controls layout behavior when packing a Skill ZIP archive.
type SkillZipOptions struct {
	Flat bool `json:"flat,omitempty"`
}

// SkillZipResult summarizes a packed Skill ZIP archive without leaking host paths.
type SkillZipResult struct {
	Slug       string   `json:"slug"`
	HostTarget string   `json:"host_target"`
	Flat       bool     `json:"flat"`
	Files      []string `json:"files"`
	Bytes      int64    `json:"bytes"`
	SHA256     string   `json:"sha256"`
	OutputPath string   `json:"-"`
}

const defaultLocalMCPEndpoint = "http://127.0.0.1:17788/api/v1/mcp"

// SupportedConnectHosts returns all 14 supported MCP hosts (9 overseas + 5 domestic).
func SupportedConnectHosts() []ConnectHostSpec {
	return []ConnectHostSpec{
		// Overseas coding/agent hosts (9)
		{
			ID: "claude", Name: "Claude Desktop", Category: "overseas", Format: "json", RootKey: "mcpServers",
			Transport: "stdio", UISupport: "native", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/Library/Application Support/Claude/claude_desktop_config.json",
		},
		{
			ID: "claude-code", Name: "Claude Code", Category: "overseas", Format: "json", RootKey: "mcpServers",
			Transport: "stdio", UISupport: "fallback", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.claude.json",
		},
		{
			ID: "cursor", Name: "Cursor", Category: "overseas", Format: "json", RootKey: "mcpServers",
			Transport: "stdio", UISupport: "native", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.cursor/mcp.json",
		},
		{
			ID: "codex", Name: "OpenAI Codex CLI", Category: "overseas", Format: "toml", RootKey: "mcp_servers",
			Transport: "stdio", UISupport: "fallback", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.codex/config.toml",
		},
		{
			ID: "vscode", Name: "Visual Studio Code", Category: "overseas", Format: "json", RootKey: "servers",
			Transport: "stdio", UISupport: "native", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/Library/Application Support/Code/User/mcp.json",
		},
		{
			ID: "windsurf", Name: "Windsurf", Category: "overseas", Format: "json", RootKey: "mcpServers",
			Transport: "stdio", UISupport: "fallback", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.codeium/windsurf/mcp_config.json",
		},
		{
			ID: "zed", Name: "Zed", Category: "overseas", Format: "json", RootKey: "context_servers",
			Transport: "stdio", UISupport: "fallback", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.config/zed/settings.json",
		},
		{
			ID: "agy", Name: "Antigravity (AGY)", Category: "overseas", Format: "json", RootKey: "mcpServers",
			Transport: "stdio", UISupport: "native", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.gemini/antigravity/mcp_config.json",
		},
		{
			ID: "opencode", Name: "OpenCode", Category: "overseas", Format: "json", RootKey: "mcp",
			Transport: "stdio", UISupport: "fallback", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.config/opencode/opencode.json",
		},
		// Domestic AI office/coding hosts (5)
		{
			ID: "dsh", Name: "DSH (Web Profile Only)", Category: "domestic", Format: "json", RootKey: "mcpServers",
			Transport: "http", UISupport: "bridge", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "<DSH_HOME>/profiles/web/package.json",
			Notes:          "Strictly targets profiles/web/package.json; never modifies acp, console, or headless profiles.",
		},
		{
			ID: "workbuddy", Name: "WorkBuddy", Category: "domestic", Format: "json", RootKey: "mcpServers",
			Transport: "stdio", UISupport: "bridge", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.workbuddy/mcp.json",
		},
		{
			ID: "qwenwork", Name: "QwenWork", Category: "domestic", Format: "json", RootKey: "mcpServers",
			Transport: "stdio", UISupport: "fallback", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.qwenwork/mcp.json",
		},
		{
			ID: "doubao", Name: "Doubao (Manual Form)", Category: "domestic", Format: "form",
			Transport: "manual", UISupport: "fallback", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "Doubao Web/App -> MCP & Skill Import Form",
			Notes:          "Manual form configuration + Skill ZIP upload (PackSkillZip with hostTarget=doubao).",
		},
		{
			ID: "qoder", Name: "Qoder", Category: "domestic", Format: "json", RootKey: "mcpServers",
			Transport: "stdio", UISupport: "fallback", FallbackSupport: true, ApprovalSupport: true,
			ConfigPathHint: "~/.qoder/mcp.json",
		},
	}
}

func normalizeConnectHost(host string) string {
	h := strings.ToLower(strings.TrimSpace(host))
	if h == "antigravity" {
		return "agy"
	}
	return h
}

func lookupConnectHost(host string) (ConnectHostSpec, bool) {
	norm := normalizeConnectHost(host)
	for _, spec := range SupportedConnectHosts() {
		if spec.ID == norm {
			return spec, true
		}
	}
	return ConnectHostSpec{}, false
}

func resolveConnectConfigPath(spec ConnectHostSpec, opts ConnectOptions) (string, error) {
	if spec.ID == "doubao" {
		return "", nil
	}
	homeDir := strings.TrimSpace(opts.HomeDir)
	if homeDir == "" {
		var err error
		homeDir, err = os.UserHomeDir()
		if err != nil {
			return "", err
		}
	}
	if spec.ID == "dsh" {
		if p := strings.TrimSpace(opts.ConfigPath); p != "" {
			if err := validateDSHWebProfilePath(p); err != nil {
				return "", err
			}
			return filepath.Clean(p), nil
		}
		dshHome := strings.TrimSpace(opts.DSHHome)
		if dshHome == "" {
			dshHome = strings.TrimSpace(os.Getenv("DSH_HOME"))
		}
		if dshHome == "" {
			dshHome = filepath.Join(homeDir, ".dsh")
		}
		return filepath.Join(dshHome, "profiles", "web", "package.json"), nil
	}
	if p := strings.TrimSpace(opts.ConfigPath); p != "" {
		return filepath.Clean(p), nil
	}
	switch spec.ID {
	case "claude":
		if runtime.GOOS == "darwin" {
			return filepath.Join(homeDir, "Library", "Application Support", "Claude", "claude_desktop_config.json"), nil
		}
		return filepath.Join(homeDir, ".config", "Claude", "claude_desktop_config.json"), nil
	case "claude-code":
		return filepath.Join(homeDir, ".claude.json"), nil
	case "cursor":
		return filepath.Join(homeDir, ".cursor", "mcp.json"), nil
	case "codex":
		return filepath.Join(homeDir, ".codex", "config.toml"), nil
	case "vscode":
		if runtime.GOOS == "darwin" {
			return filepath.Join(homeDir, "Library", "Application Support", "Code", "User", "mcp.json"), nil
		}
		return filepath.Join(homeDir, ".config", "Code", "User", "mcp.json"), nil
	case "windsurf":
		return filepath.Join(homeDir, ".codeium", "windsurf", "mcp_config.json"), nil
	case "zed":
		return filepath.Join(homeDir, ".config", "zed", "settings.json"), nil
	case "agy":
		return filepath.Join(homeDir, ".gemini", "antigravity", "mcp_config.json"), nil
	case "opencode":
		return filepath.Join(homeDir, ".config", "opencode", "opencode.json"), nil
	case "workbuddy":
		return filepath.Join(homeDir, ".workbuddy", "mcp.json"), nil
	case "qwenwork":
		return filepath.Join(homeDir, ".qwenwork", "mcp.json"), nil
	case "qoder":
		return filepath.Join(homeDir, ".qoder", "mcp.json"), nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, "unsupported connect host: "+spec.ID)
	}
}

func validateDSHWebProfilePath(rawPath string) error {
	norm := strings.ToLower(filepath.ToSlash(filepath.Clean(rawPath)))
	for _, forbidden := range []string{"/profiles/acp/", "/profiles/console/", "/profiles/headless/"} {
		if strings.Contains(norm, forbidden) {
			return domain.NewError(domain.ErrPathDenied, "dsh connect must only target profiles/web/package.json (acp/console/headless profiles are forbidden)")
		}
	}
	if !strings.HasSuffix(norm, "/profiles/web/package.json") && norm != "profiles/web/package.json" {
		return domain.NewError(domain.ErrPathDenied, "dsh connect config path must target <DSH_HOME>/profiles/web/package.json")
	}
	return nil
}

// PlanConnect generates a dry-run connection plan (JSON/TOML preview or manual form fields)
// for any of the 14 supported hosts without modifying disk.
func PlanConnect(opts ConnectOptions) (ConnectPlan, error) {
	spec, ok := lookupConnectHost(opts.Host)
	if !ok {
		return ConnectPlan{}, domain.NewError(domain.ErrInvalidArgument, "unsupported host: "+SanitizeString(opts.Host))
	}
	endpoint := strings.TrimSpace(opts.Endpoint)
	if endpoint == "" {
		endpoint = defaultLocalMCPEndpoint
	}
	if err := validateConnectEndpoint(endpoint); err != nil {
		return ConnectPlan{}, err
	}

	useHTTP := opts.HTTPMode || spec.Transport == "http"
	transport := "stdio"
	if spec.Format == "form" {
		transport = "manual"
	} else if useHTTP {
		transport = "http"
	}

	plan := ConnectPlan{
		Host:           spec.ID,
		Name:           spec.Name,
		Category:       spec.Category,
		Format:         spec.Format,
		Transport:      transport,
		ConfigPathHint: spec.ConfigPathHint,
		DryRun:         true,
		Notes:          spec.Notes,
	}

	if spec.ID == "doubao" {
		plan.ManualOnly = true
		plan.PrintFormFields = []ConnectFormField{
			{Key: "server_name", Label: "Server Name", Value: "weft", Required: true},
			{Key: "transport", Label: "Transport", Value: "Streamable HTTP", Required: true},
			{Key: "endpoint_url", Label: "Endpoint URL", Value: endpoint, Required: true, Hint: "Loopback or Tailnet URL; never embed credentials in URL"},
			{Key: "protocol", Label: "UI Protocol", Value: MCPAppProtocol, Required: false},
			{Key: "auth_header", Label: "Authorization Header", Value: "Bearer <YOUR_WEFT_TOKEN>", Required: false, Hint: "Use your local Weft session token when write mode is enabled"},
			{Key: "skill_package", Label: "Skill Archive", Value: "PackSkillZip(..., hostTarget=\"doubao\")", Required: false, Hint: "Upload ZIP archive containing <slug>/SKILL.md and references/"},
		}
		var b strings.Builder
		b.WriteString("# Doubao Manual MCP Configuration Form\n")
		for _, f := range plan.PrintFormFields {
			b.WriteString(fmt.Sprintf("%s: %s\n", f.Label, f.Value))
		}
		plan.Preview = b.String()
		return plan, nil
	}

	cfgPath, err := resolveConnectConfigPath(spec, opts)
	if err != nil {
		return ConnectPlan{}, err
	}
	plan.ConfigPath = cfgPath

	var existing []byte
	if raw, rErr := os.ReadFile(cfgPath); rErr == nil {
		existing = raw
		plan.Exists = true
		plan.BackupHint = filepath.Base(cfgPath) + ".bak-<timestamp>"
	}

	args := []string{"mcp"}
	if opts.AllowWrite {
		args = append(args, "--allow-write")
	}
	if ts := strings.TrimSpace(opts.Toolset); ts != "" && ts != "full" {
		args = append(args, "--toolset", ts)
	}

	if spec.Format == "toml" {
		var block string
		if useHTTP {
			block = "[mcp_servers.weft]\nurl = " + strconv.Quote(endpoint) + "\n"
		} else {
			aJSON, _ := json.Marshal(args)
			block = "[mcp_servers.weft]\ncommand = \"weft\"\nargs = " + string(aJSON) + "\n"
		}
		plan.Preview = block
		plan.content = upsertTOMLSection(string(existing), "[mcp_servers.weft]", block)
		return plan, nil
	}

	rootKey := spec.RootKey
	if rootKey == "" {
		rootKey = "mcpServers"
	}
	entry := buildHostMCPEntry(spec.ID, endpoint, args, useHTTP)
	alone, err := json.MarshalIndent(map[string]any{rootKey: map[string]any{"weft": entry}}, "", "  ")
	if err != nil {
		return ConnectPlan{}, err
	}
	plan.Preview = string(append(alone, '\n'))

	root := map[string]any{}
	if len(strings.TrimSpace(string(existing))) > 0 {
		if err := json.Unmarshal(existing, &root); err != nil {
			plan.CannotMerge = true
			plan.mergeErr = fmt.Errorf("existing JSON config is invalid: %w", err)
			return plan, nil
		}
	}
	servers, _ := root[rootKey].(map[string]any)
	if servers == nil {
		servers = map[string]any{}
	}
	servers["weft"] = entry
	root[rootKey] = servers

	out, err := json.MarshalIndent(root, "", "  ")
	if err != nil {
		return ConnectPlan{}, err
	}
	plan.content = string(append(out, '\n'))
	return plan, nil
}

func buildHostMCPEntry(host, endpoint string, args []string, httpMode bool) map[string]any {
	if !httpMode {
		switch host {
		case "opencode":
			cmd := append([]string{"weft"}, args...)
			return map[string]any{"type": "local", "command": cmd, "enabled": true}
		case "zed":
			return map[string]any{"command": map[string]any{"path": "weft", "args": args}}
		default:
			return map[string]any{"command": "weft", "args": args}
		}
	}
	switch host {
	case "agy":
		return map[string]any{"serverUrl": endpoint}
	case "opencode":
		return map[string]any{"type": "remote", "url": endpoint, "enabled": true}
	case "vscode":
		return map[string]any{"type": "http", "url": endpoint}
	case "claude", "claude-code", "dsh":
		return map[string]any{"type": "http", "url": endpoint}
	default:
		return map[string]any{"url": endpoint}
	}
}

// ApplyConnect writes the planned host configuration atomically after creating a timestamped `.bak-*` backup.
// Unrelated config keys are preserved. For manual-only hosts (doubao), no files are written.
func ApplyConnect(opts ConnectOptions) (ConnectApplyResult, error) {
	plan, err := PlanConnect(opts)
	if err != nil {
		return ConnectApplyResult{}, err
	}
	if plan.mergeErr != nil {
		return ConnectApplyResult{}, plan.mergeErr
	}
	plan.DryRun = false
	if plan.ManualOnly {
		return ConnectApplyResult{
			Plan:           plan,
			Applied:        false,
			ManualRequired: true,
		}, nil
	}
	dir := filepath.Dir(plan.ConfigPath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return ConnectApplyResult{}, err
	}

	var backupPath string
	if existing, rErr := os.ReadFile(plan.ConfigPath); rErr == nil && len(existing) > 0 {
		ts := time.Now().UTC().Format("20060102T150405Z")
		backupPath = fmt.Sprintf("%s.bak-%s", plan.ConfigPath, ts)
		if _, statErr := os.Stat(backupPath); statErr == nil {
			backupPath = fmt.Sprintf("%s.bak-%s-%d", plan.ConfigPath, ts, time.Now().UTC().Nanosecond())
		}
		if err := os.WriteFile(backupPath, existing, 0o600); err != nil {
			return ConnectApplyResult{}, fmt.Errorf("create timestamped backup: %w", err)
		}
	}

	if err := atomicWriteFile(plan.ConfigPath, []byte(plan.content), 0o600); err != nil {
		return ConnectApplyResult{Plan: plan, BackupPath: backupPath, BackedUp: backupPath != ""}, err
	}
	return ConnectApplyResult{
		Plan:       plan,
		Applied:    true,
		BackupPath: backupPath,
		BackedUp:   backupPath != "",
	}, nil
}

func atomicWriteFile(path string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".weft-atomic-*.tmp")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()
	if err := tmp.Chmod(perm); err != nil {
		_ = tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		return err
	}
	cleanup = false
	return nil
}

func validateConnectEndpoint(raw string) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u == nil {
		return domain.NewError(domain.ErrInvalidArgument, "invalid MCP endpoint URL")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return domain.NewError(domain.ErrInvalidArgument, "MCP endpoint must use http or https scheme")
	}
	if u.Host == "" {
		return domain.NewError(domain.ErrInvalidArgument, "MCP endpoint host is required")
	}
	if u.User != nil {
		return domain.NewError(domain.ErrInvalidArgument, "MCP endpoint must not embed credentials in URL")
	}
	return nil
}

// CheckHostConnect evaluates host connector compatibility and endpoint validity, returning a
// strictly redacted HostCheck (zero tokens, zero token_path, zero host filesystem paths).
func CheckHostConnect(host, endpoint string) HostCheck {
	norm := normalizeConnectHost(host)
	spec, ok := lookupConnectHost(norm)
	if !ok {
		return HostCheck{
			Connected:       false,
			Status:          "unsupported_host",
			Host:            SanitizeString(norm),
			Protocol:        MCPAppProtocol,
			UISupport:       "none",
			FallbackSupport: true,
			ApprovalSupport: false,
			Version:         apitypes.ReleaseVersion,
			Hint:            "Unsupported host; run SupportedConnectHosts() to list the 14 supported MCP hosts.",
		}
	}

	ep := strings.TrimSpace(endpoint)
	if ep != "" {
		if err := validateConnectEndpoint(ep); err != nil {
			return HostCheck{
				Connected:       false,
				Status:          "invalid_endpoint",
				Host:            spec.ID,
				Protocol:        MCPAppProtocol,
				UISupport:       spec.UISupport,
				FallbackSupport: spec.FallbackSupport,
				ApprovalSupport: spec.ApprovalSupport,
				Version:         apitypes.ReleaseVersion,
				Hint:            SanitizeString(err.Error()),
			}
		}
	}

	status := "ready"
	hint := fmt.Sprintf("Host %s supports %s (%s UI, progressive fallback enabled).", spec.ID, MCPAppProtocol, spec.UISupport)
	if spec.ID == "doubao" {
		status = "manual_setup_required"
		hint = "Configure Doubao via print-form fields and upload the Skill ZIP built by PackSkillZip."
	} else if spec.ID == "dsh" {
		hint = "DSH web profile connector ready (targets profiles/web/package.json only)."
	}
	return HostCheck{
		Connected:       true,
		Status:          status,
		Host:            spec.ID,
		Protocol:        MCPAppProtocol,
		UISupport:       spec.UISupport,
		FallbackSupport: spec.FallbackSupport,
		ApprovalSupport: spec.ApprovalSupport,
		Version:         apitypes.ReleaseVersion,
		Hint:            SanitizeString(hint),
	}
}

// PackSkillZip packages SKILL.md and optional references/ from skillDir into a deterministic ZIP archive
// using pure Go archive/zip. Supports hostTarget layouts: "doubao", "workbuddy", "aaif" (default),
// and flat mode via hostTarget "flat" or "<target>:flat" (or PackSkillZipWithOptions).
// Rejects path traversal and symlink escapes.
func PackSkillZip(skillDir, slug, hostTarget, outPath string) (SkillZipResult, error) {
	opts := SkillZipOptions{}
	target := strings.ToLower(strings.TrimSpace(hostTarget))
	if target == "flat" {
		opts.Flat = true
		target = "aaif"
	} else if strings.HasSuffix(target, ":flat") {
		opts.Flat = true
		target = strings.TrimSuffix(target, ":flat")
	}
	return PackSkillZipWithOptions(skillDir, slug, target, outPath, opts)
}

// PackSkillZipWithOptions packages SKILL.md and optional references/ with explicit SkillZipOptions.
func PackSkillZipWithOptions(skillDir, slug, hostTarget string, outPath string, opts SkillZipOptions) (SkillZipResult, error) {
	cleanSlug := strings.TrimSpace(slug)
	if !domain.ValidSlug(cleanSlug) || strings.ContainsAny(cleanSlug, `/\`) || strings.Contains(cleanSlug, "..") {
		return SkillZipResult{}, domain.NewError(domain.ErrInvalidArgument, "invalid skill slug")
	}
	target := strings.ToLower(strings.TrimSpace(hostTarget))
	if target == "" {
		target = "aaif"
	}
	switch target {
	case "aaif", "doubao", "workbuddy":
	default:
		return SkillZipResult{}, domain.NewError(domain.ErrInvalidArgument, "unsupported skill zip hostTarget: "+SanitizeString(hostTarget))
	}
	if strings.TrimSpace(skillDir) == "" || strings.TrimSpace(outPath) == "" {
		return SkillZipResult{}, domain.NewError(domain.ErrInvalidArgument, "skillDir and outPath are required")
	}

	absRoot, err := filepath.Abs(skillDir)
	if err != nil {
		return SkillZipResult{}, err
	}
	rootInfo, err := os.Lstat(absRoot)
	if err != nil {
		return SkillZipResult{}, domain.NewError(domain.ErrNotFound, "skill directory not found")
	}
	if rootInfo.Mode()&os.ModeSymlink != 0 {
		return SkillZipResult{}, domain.NewError(domain.ErrPathDenied, "symlink skill directory is forbidden")
	}
	if !rootInfo.IsDir() {
		return SkillZipResult{}, domain.NewError(domain.ErrInvalidArgument, "skillDir must be a directory")
	}

	type zipEntry struct {
		relPath string
		absPath string
	}
	var entries []zipEntry

	// 1. Required SKILL.md
	skillMDPath := filepath.Join(absRoot, "SKILL.md")
	skillMDInfo, err := os.Lstat(skillMDPath)
	if err != nil {
		return SkillZipResult{}, domain.NewError(domain.ErrNotFound, "SKILL.md not found in skill directory")
	}
	if skillMDInfo.Mode()&os.ModeSymlink != 0 || !skillMDInfo.Mode().IsRegular() {
		return SkillZipResult{}, domain.NewError(domain.ErrPathDenied, "SKILL.md must be a regular non-symlink file")
	}
	entries = append(entries, zipEntry{relPath: "SKILL.md", absPath: skillMDPath})

	// 2. Optional references/ directory
	refsDir := filepath.Join(absRoot, "references")
	if refInfo, rErr := os.Lstat(refsDir); rErr == nil {
		if refInfo.Mode()&os.ModeSymlink != 0 {
			return SkillZipResult{}, domain.NewError(domain.ErrPathDenied, "symlink references directory is forbidden")
		}
		if !refInfo.IsDir() {
			return SkillZipResult{}, domain.NewError(domain.ErrInvalidArgument, "references must be a directory")
		}
		walkErr := filepath.WalkDir(refsDir, func(path string, d os.DirEntry, wErr error) error {
			if wErr != nil {
				return wErr
			}
			info, lErr := os.Lstat(path)
			if lErr != nil {
				return lErr
			}
			if info.Mode()&os.ModeSymlink != 0 {
				return domain.NewError(domain.ErrPathDenied, "symlink inside references/ is forbidden")
			}
			if info.IsDir() {
				return nil
			}
			if !info.Mode().IsRegular() {
				return domain.NewError(domain.ErrPathDenied, "non-regular file inside references/ is forbidden")
			}
			rel, relErr := filepath.Rel(absRoot, path)
			if relErr != nil {
				return relErr
			}
			relSlash := filepath.ToSlash(filepath.Clean(rel))
			if relSlash == "." || strings.HasPrefix(relSlash, "..") || strings.Contains(relSlash, "/../") || filepath.IsAbs(rel) {
				return domain.NewError(domain.ErrPathDenied, "path traversal detected in skill archive")
			}
			entries = append(entries, zipEntry{relPath: relSlash, absPath: path})
			return nil
		})
		if walkErr != nil {
			return SkillZipResult{}, walkErr
		}
	}

	sort.Slice(entries, func(i, j int) bool { return entries[i].relPath < entries[j].relPath })

	prefix := ""
	if !opts.Flat {
		switch target {
		case "doubao", "workbuddy":
			prefix = cleanSlug + "/"
		case "aaif":
			prefix = "skills/" + cleanSlug + "/"
		}
	}

	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return SkillZipResult{}, err
	}
	tmp, err := os.CreateTemp(filepath.Dir(outPath), ".weft-skillzip-*.tmp")
	if err != nil {
		return SkillZipResult{}, err
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	hasher := sha256.New()
	mw := io.MultiWriter(tmp, hasher)
	zw := zip.NewWriter(mw)
	packedFiles := make([]string, 0, len(entries))
	for _, ent := range entries {
		zipName := prefix + ent.relPath
		if strings.HasPrefix(zipName, "/") || strings.Contains(zipName, "..") {
			_ = zw.Close()
			_ = tmp.Close()
			return SkillZipResult{}, domain.NewError(domain.ErrPathDenied, "unsafe zip entry path")
		}
		raw, rErr := os.ReadFile(ent.absPath)
		if rErr != nil {
			_ = zw.Close()
			_ = tmp.Close()
			return SkillZipResult{}, rErr
		}
		hdr := &zip.FileHeader{
			Name:     zipName,
			Method:   zip.Deflate,
			Modified: time.Unix(0, 0).UTC(),
		}
		w, cErr := zw.CreateHeader(hdr)
		if cErr != nil {
			_ = zw.Close()
			_ = tmp.Close()
			return SkillZipResult{}, cErr
		}
		if _, wErr := w.Write(raw); wErr != nil {
			_ = zw.Close()
			_ = tmp.Close()
			return SkillZipResult{}, wErr
		}
		packedFiles = append(packedFiles, zipName)
	}
	if err := zw.Close(); err != nil {
		_ = tmp.Close()
		return SkillZipResult{}, err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return SkillZipResult{}, err
	}
	stat, err := tmp.Stat()
	if err != nil {
		_ = tmp.Close()
		return SkillZipResult{}, err
	}
	if err := tmp.Close(); err != nil {
		return SkillZipResult{}, err
	}
	if err := os.Chmod(tmpPath, 0o600); err != nil {
		return SkillZipResult{}, err
	}
	if err := os.Rename(tmpPath, outPath); err != nil {
		return SkillZipResult{}, err
	}
	cleanup = false

	return SkillZipResult{
		Slug:       cleanSlug,
		HostTarget: target,
		Flat:       opts.Flat,
		Files:      packedFiles,
		Bytes:      stat.Size(),
		SHA256:     hex.EncodeToString(hasher.Sum(nil)),
		OutputPath: outPath,
	}, nil
}
