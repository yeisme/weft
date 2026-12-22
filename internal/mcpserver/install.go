package mcpserver

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// ListToolSchemasForProfile returns deterministically ordered tool schemas with standard
// MCP 2025/2026 ToolAnnotations, optionally scoped to a token-saving toolset profile:
//   - "core": 8 high-leverage tools (~2k tokens)
//   - "creator": 14 tools covering vault, design systems, prototypes, playbook, build, and tasks
//   - "full" (or empty): all 22 whitelisted tools
func ListToolSchemasForProfile(allowWrite bool, profile string) []ToolSchema {
	all := ListToolSchemas(allowWrite)
	for i := range all {
		all[i].Annotations = annotateTool(all[i])
	}
	sort.Slice(all, func(i, j int) bool { return all[i].Name < all[j].Name })

	p := strings.ToLower(strings.TrimSpace(profile))
	if p == "" || p == "full" || p == "all" {
		return all
	}
	var allowed map[string]bool
	switch p {
	case "core":
		allowed = map[string]bool{
			ToolWorkspaceSnapshot: true,
			ToolSearch:            true,
			ToolFind:              true,
			ToolAssetGet:          true,
			ToolDesignSystem:      true,
			ToolPrototypeManage:   true,
			ToolPlaybookQuery:     true,
			ToolCapture:           true,
		}
	case "creator":
		allowed = map[string]bool{
			ToolWorkspaceSnapshot: true,
			ToolSearch:            true,
			ToolFind:              true,
			ToolAssetGet:          true,
			ToolDesignSystem:      true,
			ToolPrototypeManage:   true,
			ToolPlaybookQuery:     true,
			ToolPlaybookDistill:   true,
			ToolAssetCompare:      true,
			ToolProjectManage:     true,
			ToolCanvasManage:      true,
			ToolTaskManage:        true,
			ToolCapture:           true,
			ToolHistoryUndo:       true,
		}
	default:
		return all
	}
	out := make([]ToolSchema, 0, len(allowed))
	for _, sc := range all {
		if allowed[sc.Name] {
			out = append(out, sc)
		}
	}
	return out
}

func annotateTool(sc ToolSchema) *ToolAnnotations {
	ro := sc.ReadOnly
	destructive := false
	switch sc.Name {
	case ToolCollectionManage, ToolTaskManage, ToolCanvasManage, ToolProjectManage, ToolPrototypeManage, ToolTagMutate:
		destructive = true
	}
	return &ToolAnnotations{
		Title:           sc.Name,
		ReadOnlyHint:    ro,
		DestructiveHint: destructive,
		IdempotentHint:  ro || sc.Name == ToolDesignSystem,
		OpenWorldHint:   sc.Name == ToolCapture,
	}
}

// ListResourceTemplates advertises standard URI templates for MCP 2025/2026 clients.
func ListResourceTemplates() []ResourceTemplateEntry {
	out := []ResourceTemplateEntry{
		{URITemplate: "weft://asset/{id}", Name: "Vault Asset", Description: "Inspect asset metadata, tags, summary, and palette", MimeType: "application/json"},
		{URITemplate: "weft://project/{id}", Name: "Creator Project", Description: "Read Build project Markdown blueprint and linked assets", MimeType: "application/json"},
		{URITemplate: "weft://smart-folder/{id}", Name: "Smart Folder", Description: "Evaluate a live SOOTY Smart Folder query", MimeType: "application/json"},
		{URITemplate: "weft://design-system/{id}", Name: "Design System (DESIGN.md)", Description: "Read portable DESIGN.md and CSS tokens", MimeType: "text/markdown"},
		{URITemplate: "weft://prototype/{id}", Name: "Interactive Prototype", Description: "Read prototype screens, flow graph, and handoff spec", MimeType: "application/json"},
	}
	for _, app := range ListMCPApps() {
		out = append(out, ResourceTemplateEntry{
			URITemplate: app.URITemplate,
			Name:        app.Name,
			Description: app.Description,
			MimeType:    app.MimeType,
		})
	}
	return out
}

// DefaultClientConfigPath resolves the standard MCP config file path for supported clients.
func DefaultClientConfigPath(client, homeDir string) (string, error) {
	if strings.TrimSpace(homeDir) == "" {
		var err error
		homeDir, err = os.UserHomeDir()
		if err != nil {
			return "", err
		}
	}
	switch strings.ToLower(strings.TrimSpace(client)) {
	case "claude":
		if runtime.GOOS == "darwin" {
			return filepath.Join(homeDir, "Library", "Application Support", "Claude", "claude_desktop_config.json"), nil
		}
		return filepath.Join(homeDir, ".config", "Claude", "claude_desktop_config.json"), nil
	case "claude-code":
		return filepath.Join(homeDir, ".claude.json"), nil
	case "cursor":
		return filepath.Join(homeDir, ".cursor", "mcp.json"), nil
	case "windsurf":
		return filepath.Join(homeDir, ".codeium", "windsurf", "mcp_config.json"), nil
	case "agy", "antigravity":
		return filepath.Join(homeDir, ".gemini", "antigravity", "mcp_config.json"), nil
	case "codex":
		return filepath.Join(homeDir, ".codex", "config.toml"), nil
	case "vscode":
		if runtime.GOOS == "darwin" {
			return filepath.Join(homeDir, "Library", "Application Support", "Code", "User", "mcp.json"), nil
		}
		return filepath.Join(homeDir, ".config", "Code", "User", "mcp.json"), nil
	case "zed":
		return filepath.Join(homeDir, ".config", "zed", "settings.json"), nil
	case "opencode":
		return filepath.Join(homeDir, ".config", "opencode", "opencode.json"), nil
	case "dsh":
		dshHome := strings.TrimSpace(os.Getenv("DSH_HOME"))
		if dshHome == "" {
			dshHome = filepath.Join(homeDir, ".dsh")
		}
		return filepath.Join(dshHome, "profiles", "web", "package.json"), nil
	case "workbuddy":
		return filepath.Join(homeDir, ".workbuddy", "mcp.json"), nil
	case "qwenwork":
		return filepath.Join(homeDir, ".qwenwork", "mcp.json"), nil
	case "qoder":
		return filepath.Join(homeDir, ".qoder", "mcp.json"), nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, "unsupported client for --install: "+client)
	}
}

// InstallClientConfig safely backs up an existing client MCP config and merges Weft's
// server entry idempotently without removing unrelated MCP servers.
func InstallClientConfig(client, configPath, endpoint string, httpMode, write bool, toolset string) (string, error) {
	c := strings.ToLower(strings.TrimSpace(client))
	if strings.TrimSpace(configPath) == "" {
		var err error
		configPath, err = DefaultClientConfigPath(c, "")
		if err != nil {
			return "", err
		}
	}
	if err := os.MkdirAll(filepath.Dir(configPath), 0o755); err != nil {
		return "", err
	}

	var backupPath string
	existing, readErr := os.ReadFile(configPath)
	if readErr == nil && len(existing) > 0 {
		backupPath = configPath + ".bak"
		if err := os.WriteFile(backupPath, existing, 0o600); err != nil {
			return "", fmt.Errorf("create config backup: %w", err)
		}
	}

	args := []string{"mcp"}
	if write {
		args = append(args, "--allow-write")
	}
	if ts := strings.TrimSpace(toolset); ts != "" && ts != "full" {
		args = append(args, "--toolset", ts)
	}

	if c == "codex" {
		var block string
		if httpMode {
			block = "[mcp_servers.weft]\nurl = " + strconv.Quote(endpoint) + "\n"
		} else {
			aJSON, _ := json.Marshal(args)
			block = "[mcp_servers.weft]\ncommand = \"weft\"\nargs = " + string(aJSON) + "\n"
		}
		updated := upsertTOMLSection(string(existing), "[mcp_servers.weft]", block)
		if err := os.WriteFile(configPath, []byte(updated), 0o600); err != nil {
			return backupPath, err
		}
		return backupPath, nil
	}

	root := map[string]any{}
	if len(strings.TrimSpace(string(existing))) > 0 {
		if err := json.Unmarshal(existing, &root); err != nil {
			return backupPath, fmt.Errorf("existing JSON config is invalid: %w", err)
		}
	}
	servers, _ := root["mcpServers"].(map[string]any)
	if servers == nil {
		servers = map[string]any{}
	}
	entry := map[string]any{"command": "weft", "args": args}
	if httpMode {
		if c == "agy" || c == "antigravity" {
			entry = map[string]any{"serverUrl": endpoint}
		} else {
			entry = map[string]any{"url": endpoint}
			if c == "claude" || c == "claude-code" {
				entry["type"] = "http"
			}
		}
	}
	servers["weft"] = entry
	root["mcpServers"] = servers

	out, err := json.MarshalIndent(root, "", "  ")
	if err != nil {
		return backupPath, err
	}
	if err := os.WriteFile(configPath, append(out, '\n'), 0o600); err != nil {
		return backupPath, err
	}
	return backupPath, nil
}

func upsertTOMLSection(src, header, block string) string {
	lines := strings.Split(strings.ReplaceAll(src, "\r\n", "\n"), "\n")
	start := -1
	end := len(lines)
	for i, ln := range lines {
		trimmed := strings.TrimSpace(ln)
		if trimmed == header {
			start = i
			continue
		}
		if start >= 0 && strings.HasPrefix(trimmed, "[") && strings.HasSuffix(trimmed, "]") {
			end = i
			break
		}
	}
	if start >= 0 {
		var merged []string
		merged = append(merged, lines[:start]...)
		merged = append(merged, strings.TrimRight(block, "\n"))
		merged = append(merged, lines[end:]...)
		return strings.TrimSpace(strings.Join(merged, "\n")) + "\n"
	}
	trimmed := strings.TrimSpace(src)
	if trimmed == "" {
		return block
	}
	return trimmed + "\n\n" + block
}
