package mcpserver

import (
	"encoding/json"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// ClientSnippet returns a paste-ready client configuration without local paths or credentials.
func ClientSnippet(client, endpoint string, httpMode, write bool) (string, error) {
	args := []string{"mcp"}
	if write {
		args = append(args, "--allow-write")
	}
	config := map[string]any{"command": "weft", "args": args}
	if httpMode {
		config = map[string]any{"url": endpoint}
		switch client {
		case "agy":
			config = map[string]any{"serverUrl": endpoint}
		case "claude", "json":
			config["type"] = "http"
		}
	}
	switch client {
	case "codex":
		if httpMode {
			return "[mcp_servers.weft]\nurl = " + strconv.Quote(endpoint), nil
		}
		a, _ := json.Marshal(args)
		return "[mcp_servers.weft]\ncommand = \"weft\"\nargs = " + string(a), nil
	case "claude", "cursor", "agy", "json", "http":
		b, _ := json.MarshalIndent(map[string]any{"mcpServers": map[string]any{"weft": config}}, "", "  ")
		return strings.TrimSpace(string(b)), nil
	}
	return "", domain.NewError(domain.ErrInvalidArgument, "unknown MCP client")
}
