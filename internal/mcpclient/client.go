package mcpclient

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"time"

	"github.com/yeisme/weft/pkg/apitypes"
)

// DiscoveredTool represents a single tool returned by an external MCP server's tools/list.
type DiscoveredTool struct {
	ServerID    string          `json:"server_id"`
	Name        string          `json:"name"`
	FullName    string          `json:"full_name"` // ext__<server_id>__<name>
	Description string          `json:"description,omitempty"`
	InputSchema json.RawMessage `json:"input_schema,omitempty"`
	ReadOnly    bool            `json:"read_only"`
}

// CallResult is the normalized output of tools/call against an external MCP server.
type CallResult struct {
	Text    string `json:"text"`
	IsError bool   `json:"is_error"`
}

type rpcRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      int    `json:"id,omitempty"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

type rpcResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

// sessionClient executes MCP JSON-RPC calls over either stdio or Streamable HTTP.
type sessionClient struct {
	cfg        ServerConfig
	bearer     string
	httpClient *http.Client
}

func (c *sessionClient) listTools(ctx context.Context) ([]DiscoveredTool, error) {
	if c.cfg.Transport == TransportHTTP {
		return c.listToolsHTTP(ctx)
	}
	return c.listToolsStdio(ctx)
}

func (c *sessionClient) callTool(ctx context.Context, toolName string, rawArgs json.RawMessage) (CallResult, error) {
	if len(rawArgs) == 0 {
		rawArgs = json.RawMessage(`{}`)
	}
	if c.cfg.Transport == TransportHTTP {
		return c.callToolHTTP(ctx, toolName, rawArgs)
	}
	return c.callToolStdio(ctx, toolName, rawArgs)
}

func (c *sessionClient) initParams() map[string]any {
	return map[string]any{
		"protocolVersion": "2025-06-18",
		"capabilities":    map[string]any{},
		"clientInfo": map[string]any{
			"name":    "weft",
			"version": apitypes.ReleaseVersion,
		},
	}
}

func (c *sessionClient) doHTTP(ctx context.Context, sessionID string, payload rpcRequest) (rpcResponse, string, error) {
	if err := ValidateHTTPEndpoint(c.cfg.URL); err != nil {
		return rpcResponse{}, sessionID, err
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return rpcResponse{}, sessionID, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.URL, bytes.NewReader(raw))
	if err != nil {
		return rpcResponse{}, sessionID, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	if sessionID != "" {
		req.Header.Set("Mcp-Session-Id", sessionID)
	}
	for k, v := range c.cfg.Headers {
		req.Header.Set(k, v)
	}
	if c.bearer != "" {
		req.Header.Set("Authorization", "Bearer "+c.bearer)
	}
	hc := c.httpClient
	if hc == nil {
		hc = &http.Client{Timeout: 25 * time.Second}
	}
	resp, err := hc.Do(req)
	if err != nil {
		return rpcResponse{}, sessionID, err
	}
	defer resp.Body.Close()

	if nextSession := strings.TrimSpace(resp.Header.Get("Mcp-Session-Id")); nextSession != "" {
		sessionID = nextSession
	}
	if resp.StatusCode/100 != 2 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return rpcResponse{}, sessionID, fmt.Errorf("http %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "text/event-stream") {
		scanner := bufio.NewScanner(io.LimitReader(resp.Body, 4<<20))
		scanner.Buffer(make([]byte, 0, 64*1024), 1<<20)
		var lastResp rpcResponse
		found := false
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if data == "" || data == "[DONE]" {
				continue
			}
			var r rpcResponse
			if json.Unmarshal([]byte(data), &r) == nil && (len(r.Result) > 0 || r.Error != nil) {
				lastResp = r
				found = true
			}
		}
		if !found {
			return rpcResponse{}, sessionID, errors.New("empty SSE response from external MCP server")
		}
		return lastResp, sessionID, nil
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return rpcResponse{}, sessionID, err
	}
	var out rpcResponse
	if err := json.Unmarshal(body, &out); err != nil {
		return rpcResponse{}, sessionID, fmt.Errorf("invalid JSON-RPC response: %w", err)
	}
	return out, sessionID, nil
}

func (c *sessionClient) listToolsHTTP(ctx context.Context) ([]DiscoveredTool, error) {
	_, sid, err := c.doHTTP(ctx, "", rpcRequest{
		JSONRPC: "2.0", ID: 1, Method: "initialize", Params: c.initParams(),
	})
	if err != nil {
		return nil, fmt.Errorf("initialize failed: %w", err)
	}
	resp, _, err := c.doHTTP(ctx, sid, rpcRequest{
		JSONRPC: "2.0", ID: 2, Method: "tools/list", Params: map[string]any{},
	})
	if err != nil {
		return nil, fmt.Errorf("tools/list failed: %w", err)
	}
	if resp.Error != nil {
		return nil, fmt.Errorf("tools/list error %d: %s", resp.Error.Code, resp.Error.Message)
	}
	return parseToolsList(c.cfg.ID, resp.Result)
}

func (c *sessionClient) callToolHTTP(ctx context.Context, toolName string, rawArgs json.RawMessage) (CallResult, error) {
	_, sid, err := c.doHTTP(ctx, "", rpcRequest{
		JSONRPC: "2.0", ID: 1, Method: "initialize", Params: c.initParams(),
	})
	if err != nil {
		return CallResult{IsError: true}, fmt.Errorf("initialize failed: %w", err)
	}
	var argsObj any
	if json.Unmarshal(rawArgs, &argsObj) != nil || argsObj == nil {
		argsObj = map[string]any{}
	}
	resp, _, err := c.doHTTP(ctx, sid, rpcRequest{
		JSONRPC: "2.0", ID: 2, Method: "tools/call",
		Params: map[string]any{"name": toolName, "arguments": argsObj},
	})
	if err != nil {
		return CallResult{IsError: true}, err
	}
	if resp.Error != nil {
		return CallResult{Text: resp.Error.Message, IsError: true}, nil
	}
	return parseCallResult(resp.Result), nil
}

func (c *sessionClient) filteredEnv() []string {
	// Strict env isolation: only pass minimal system vars + explicitly allowlisted keys.
	baseKeys := []string{"PATH", "HOME", "USER", "TMPDIR", "LANG", "LC_ALL"}
	out := make([]string, 0, len(baseKeys)+len(c.cfg.EnvAllowlist))
	seen := map[string]bool{}
	for _, k := range append(baseKeys, c.cfg.EnvAllowlist...) {
		if seen[k] {
			continue
		}
		seen[k] = true
		if val, ok := os.LookupEnv(k); ok {
			out = append(out, k+"="+val)
		}
	}
	return out
}

func (c *sessionClient) runStdioSequence(ctx context.Context, reqs []rpcRequest) (rpcResponse, error) {
	runCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	cmd := exec.CommandContext(runCtx, c.cfg.Command, c.cfg.Args...)
	cmd.Env = c.filteredEnv()
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return rpcResponse{}, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return rpcResponse{}, err
	}
	var stderrBuf bytes.Buffer
	cmd.Stderr = &stderrBuf

	if err := cmd.Start(); err != nil {
		return rpcResponse{}, fmt.Errorf("spawn %q: %w", c.cfg.Command, err)
	}
	defer func() {
		_ = stdin.Close()
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	}()

	reader := bufio.NewScanner(io.LimitReader(stdout, 4<<20))
	reader.Buffer(make([]byte, 0, 64*1024), 1<<20)

	var last rpcResponse
	for _, r := range reqs {
		raw, err := json.Marshal(r)
		if err != nil {
			return rpcResponse{}, err
		}
		if _, err := stdin.Write(append(raw, '\n')); err != nil {
			return rpcResponse{}, fmt.Errorf("write stdio request: %w", err)
		}
		if r.ID == 0 {
			// Notification — no response expected.
			continue
		}
		// Read until we find the JSON-RPC response matching r.ID.
		matched := false
		for reader.Scan() {
			line := strings.TrimSpace(reader.Text())
			if line == "" || !strings.HasPrefix(line, "{") {
				continue
			}
			var resp rpcResponse
			if json.Unmarshal([]byte(line), &resp) != nil {
				continue
			}
			if len(resp.ID) == 0 {
				continue
			}
			last = resp
			matched = true
			break
		}
		if !matched {
			errMsg := strings.TrimSpace(stderrBuf.String())
			if errMsg != "" {
				return rpcResponse{}, fmt.Errorf("stdio MCP server exited without response: %s", errMsg)
			}
			return rpcResponse{}, errors.New("stdio MCP server closed stdout before responding")
		}
	}
	return last, nil
}

func (c *sessionClient) listToolsStdio(ctx context.Context) ([]DiscoveredTool, error) {
	resp, err := c.runStdioSequence(ctx, []rpcRequest{
		{JSONRPC: "2.0", ID: 1, Method: "initialize", Params: c.initParams()},
		{JSONRPC: "2.0", Method: "notifications/initialized"},
		{JSONRPC: "2.0", ID: 2, Method: "tools/list", Params: map[string]any{}},
	})
	if err != nil {
		return nil, err
	}
	if resp.Error != nil {
		return nil, fmt.Errorf("tools/list error %d: %s", resp.Error.Code, resp.Error.Message)
	}
	return parseToolsList(c.cfg.ID, resp.Result)
}

func (c *sessionClient) callToolStdio(ctx context.Context, toolName string, rawArgs json.RawMessage) (CallResult, error) {
	var argsObj any
	if json.Unmarshal(rawArgs, &argsObj) != nil || argsObj == nil {
		argsObj = map[string]any{}
	}
	resp, err := c.runStdioSequence(ctx, []rpcRequest{
		{JSONRPC: "2.0", ID: 1, Method: "initialize", Params: c.initParams()},
		{JSONRPC: "2.0", Method: "notifications/initialized"},
		{JSONRPC: "2.0", ID: 2, Method: "tools/call", Params: map[string]any{"name": toolName, "arguments": argsObj}},
	})
	if err != nil {
		return CallResult{IsError: true}, err
	}
	if resp.Error != nil {
		return CallResult{Text: resp.Error.Message, IsError: true}, nil
	}
	return parseCallResult(resp.Result), nil
}

func parseToolsList(serverID string, raw json.RawMessage) ([]DiscoveredTool, error) {
	var payload struct {
		Tools []struct {
			Name        string          `json:"name"`
			Description string          `json:"description"`
			InputSchema json.RawMessage `json:"inputSchema"`
			Annotations *struct {
				ReadOnlyHint *bool `json:"readOnlyHint"`
			} `json:"annotations"`
		} `json:"tools"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, fmt.Errorf("parse tools/list result: %w", err)
	}
	out := make([]DiscoveredTool, 0, len(payload.Tools))
	for _, t := range payload.Tools {
		if strings.TrimSpace(t.Name) == "" {
			continue
		}
		schema := t.InputSchema
		if len(schema) == 0 {
			schema = json.RawMessage(`{"type":"object","properties":{}}`)
		}
		// Safe by default: external tools are treated as mutating unless explicitly annotated readOnlyHint: true.
		readOnly := t.Annotations != nil && t.Annotations.ReadOnlyHint != nil && *t.Annotations.ReadOnlyHint
		out = append(out, DiscoveredTool{
			ServerID:    serverID,
			Name:        t.Name,
			FullName:    PrefixedToolName(serverID, t.Name),
			Description: fmt.Sprintf("[%s] %s", serverID, strings.TrimSpace(t.Description)),
			InputSchema: schema,
			ReadOnly:    readOnly,
		})
	}
	return out, nil
}

func parseCallResult(raw json.RawMessage) CallResult {
	var payload struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
		IsError bool `json:"isError"`
	}
	if json.Unmarshal(raw, &payload) != nil {
		return CallResult{Text: string(raw)}
	}
	var parts []string
	for _, c := range payload.Content {
		if c.Text != "" {
			parts = append(parts, c.Text)
		}
	}
	return CallResult{
		Text:    strings.Join(parts, "\n"),
		IsError: payload.IsError,
	}
}
