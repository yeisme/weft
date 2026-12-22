package mcpclient

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const toolPrefix = "ext__"

// PrefixedToolName formats an external MCP tool name as ext__<server_id>__<tool_name>.
func PrefixedToolName(serverID, toolName string) string {
	return toolPrefix + serverID + "__" + toolName
}

// ParsePrefixedToolName splits ext__<server_id>__<tool_name> into (serverID, toolName, true).
func ParsePrefixedToolName(full string) (string, string, bool) {
	if !strings.HasPrefix(full, toolPrefix) {
		return "", "", false
	}
	rest := strings.TrimPrefix(full, toolPrefix)
	idx := strings.Index(rest, "__")
	if idx <= 0 || idx+2 >= len(rest) {
		return "", "", false
	}
	return rest[:idx], rest[idx+2:], true
}

// TestReport summarizes a live connectivity + tool-discovery check against an external MCP server.
type TestReport struct {
	OK        bool             `json:"ok"`
	ServerID  string           `json:"server_id"`
	LatencyMS int64            `json:"latency_ms"`
	ToolCount int              `json:"tool_count"`
	Tools     []DiscoveredTool `json:"tools"`
	Error     string           `json:"error,omitempty"`
}

// Manager coordinates configured external MCP servers, cached tool schemas, and tool invocation.
type Manager struct {
	store      *Store
	httpClient *http.Client

	mu       sync.RWMutex
	cache    map[string][]DiscoveredTool
	cacheAt  map[string]time.Time
	cacheTTL time.Duration
}

// NewManager creates an external MCP client manager backed by dataDir/mcp_clients.json.
func NewManager(dataDir string, httpClient *http.Client) *Manager {
	return &Manager{
		store:      NewStore(dataDir),
		httpClient: httpClient,
		cache:      map[string][]DiscoveredTool{},
		cacheAt:    map[string]time.Time{},
		cacheTTL:   2 * time.Minute,
	}
}

func (m *Manager) Store() *Store { return m.store }

func (m *Manager) InvalidateCache(serverID string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if serverID == "" {
		m.cache = map[string][]DiscoveredTool{}
		m.cacheAt = map[string]time.Time{}
		return
	}
	delete(m.cache, serverID)
	delete(m.cacheAt, serverID)
}

// TestServer performs a live initialize + tools/list probe against the named server and refreshes its cache.
func (m *Manager) TestServer(ctx context.Context, serverID string) TestReport {
	start := time.Now()
	cfg, ok, err := m.store.Get(serverID)
	if err != nil {
		return TestReport{OK: false, ServerID: serverID, LatencyMS: time.Since(start).Milliseconds(), Error: err.Error()}
	}
	if !ok {
		return TestReport{OK: false, ServerID: serverID, LatencyMS: time.Since(start).Milliseconds(), Error: "server not found"}
	}
	sc := &sessionClient{cfg: cfg, bearer: m.store.BearerToken(cfg), httpClient: m.httpClient}
	tools, err := sc.listTools(ctx)
	if err != nil {
		return TestReport{OK: false, ServerID: serverID, LatencyMS: time.Since(start).Milliseconds(), Error: err.Error()}
	}
	m.mu.Lock()
	m.cache[serverID] = tools
	m.cacheAt[serverID] = time.Now()
	m.mu.Unlock()
	return TestReport{
		OK:        true,
		ServerID:  serverID,
		LatencyMS: time.Since(start).Milliseconds(),
		ToolCount: len(tools),
		Tools:     tools,
	}
}

// ListEnabledTools returns all discovered tools across enabled external MCP servers (using short TTL cache).
func (m *Manager) ListEnabledTools(ctx context.Context) []DiscoveredTool {
	list, err := m.store.List()
	if err != nil || len(list) == 0 {
		return nil
	}
	var out []DiscoveredTool
	for _, cfg := range list {
		if !cfg.Enabled {
			continue
		}
		m.mu.RLock()
		cached, ok := m.cache[cfg.ID]
		fresh := ok && time.Since(m.cacheAt[cfg.ID]) < m.cacheTTL
		m.mu.RUnlock()
		if fresh {
			out = append(out, cached...)
			continue
		}
		probeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		sc := &sessionClient{cfg: cfg, bearer: m.store.BearerToken(cfg), httpClient: m.httpClient}
		tools, err := sc.listTools(probeCtx)
		cancel()
		if err != nil {
			continue
		}
		m.mu.Lock()
		m.cache[cfg.ID] = tools
		m.cacheAt[cfg.ID] = time.Now()
		m.mu.Unlock()
		out = append(out, tools...)
	}
	return out
}

// IsToolReadOnly reports whether a cached external tool declared readOnlyHint: true.
// Defaults to false (write/confirm-required) when unknown.
func (m *Manager) IsToolReadOnly(prefixedName string) bool {
	serverID, toolName, ok := ParsePrefixedToolName(prefixedName)
	if !ok {
		return false
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	for _, t := range m.cache[serverID] {
		if t.Name == toolName {
			return t.ReadOnly
		}
	}
	return false
}

// CallPrefixedTool routes ext__<server_id>__<tool_name> to the owning external MCP server.
func (m *Manager) CallPrefixedTool(ctx context.Context, prefixedName string, rawArgs json.RawMessage) (string, bool) {
	serverID, toolName, ok := ParsePrefixedToolName(prefixedName)
	if !ok {
		return fmt.Sprintf(`{"error":{"message":"invalid external tool name %q"}}`, prefixedName), true
	}
	cfg, exists, err := m.store.Get(serverID)
	if err != nil || !exists {
		return fmt.Sprintf(`{"error":{"message":"external MCP server %q not configured"}}`, serverID), true
	}
	if !cfg.Enabled {
		return fmt.Sprintf(`{"error":{"message":"external MCP server %q is disabled"}}`, serverID), true
	}
	sc := &sessionClient{cfg: cfg, bearer: m.store.BearerToken(cfg), httpClient: m.httpClient}
	res, err := sc.callTool(ctx, toolName, rawArgs)
	if err != nil {
		return fmt.Sprintf(`{"error":{"message":%q}}`, err.Error()), true
	}
	return res.Text, res.IsError
}

var (
	unixHostPathRe = regexp.MustCompile(`(?i)/(?:Users|home|var|tmp|private|opt|etc|Volumes)/[^\s"'` + "`" + `,;:\)\]]+`)
	winHostPathRe  = regexp.MustCompile(`(?i)[A-Z]:\\[^\s"'` + "`" + `,;:\)\]]+`)
	bearerSecretRe = regexp.MustCompile(`(?i)bearer\s+[A-Za-z0-9._~+/=-]+`)
	tokenPathKVRe  = regexp.MustCompile(`(?i)token_path\s*[:=]\s*\S+`)
)

// redactHostCheckMessage strips host filesystem paths, bearer tokens, and token_path references.
func redactHostCheckMessage(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	s = domain.RedactSensitiveText(s)
	s = bearerSecretRe.ReplaceAllString(s, "Bearer [redacted]")
	s = tokenPathKVRe.ReplaceAllString(s, "token_path=[redacted]")
	s = unixHostPathRe.ReplaceAllString(s, "[redacted-path]")
	s = winHostPathRe.ReplaceAllString(s, "[redacted-path]")
	if len(s) > 240 {
		s = s[:240]
	}
	return s
}

func classifyHostCheckError(err error) string {
	if err == nil {
		return "online"
	}
	lower := strings.ToLower(err.Error())
	for _, needle := range []string{
		"connection refused",
		"no such host",
		"deadline exceeded",
		"i/o timeout",
		"timed out",
		"executable file not found",
		"no such file or directory",
		"eof",
		"network is unreachable",
		"connect:",
	} {
		if strings.Contains(lower, needle) {
			return "offline"
		}
	}
	return "error"
}

// HostCheck performs a redacted logical connectivity check against a configured MCP connector.
// It never returns tokens, token_path, or host filesystem paths.
func (m *Manager) HostCheck(ctx context.Context, serverID string) domain.HostCheckResult {
	start := time.Now()
	now := start.UTC().Format(time.RFC3339)
	cfg, ok, err := m.store.Get(serverID)
	if err != nil {
		return domain.HostCheckResult{
			ServerID:  serverID,
			Status:    "error",
			LatencyMS: time.Since(start).Milliseconds(),
			CheckedAt: now,
			Message:   redactHostCheckMessage(err.Error()),
		}
	}
	if !ok {
		return domain.HostCheckResult{
			ServerID:  serverID,
			Status:    "offline",
			LatencyMS: time.Since(start).Milliseconds(),
			CheckedAt: now,
			Message:   "connector not configured",
		}
	}
	if !cfg.Enabled {
		return domain.HostCheckResult{
			ServerID:  cfg.ID,
			Name:      cfg.Name,
			Transport: cfg.Transport,
			Status:    "disabled",
			LatencyMS: time.Since(start).Milliseconds(),
			CheckedAt: now,
			Message:   "connector is disabled",
		}
	}
	probeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	sc := &sessionClient{cfg: cfg, bearer: m.store.BearerToken(cfg), httpClient: m.httpClient}
	tools, err := sc.listTools(probeCtx)
	if err != nil {
		return domain.HostCheckResult{
			ServerID:  cfg.ID,
			Name:      cfg.Name,
			Transport: cfg.Transport,
			Status:    classifyHostCheckError(err),
			LatencyMS: time.Since(start).Milliseconds(),
			CheckedAt: now,
			Message:   redactHostCheckMessage(err.Error()),
		}
	}
	m.mu.Lock()
	m.cache[cfg.ID] = tools
	m.cacheAt[cfg.ID] = time.Now()
	m.mu.Unlock()
	return domain.HostCheckResult{
		ServerID:  cfg.ID,
		Name:      cfg.Name,
		Transport: cfg.Transport,
		Status:    "online",
		ToolCount: len(tools),
		LatencyMS: time.Since(start).Milliseconds(),
		CheckedAt: now,
	}
}

// HostCheckAll runs redacted HostCheck across all configured connectors.
func (m *Manager) HostCheckAll(ctx context.Context) []domain.HostCheckResult {
	list, err := m.store.List()
	if err != nil || len(list) == 0 {
		return []domain.HostCheckResult{}
	}
	out := make([]domain.HostCheckResult, 0, len(list))
	for _, cfg := range list {
		out = append(out, m.HostCheck(ctx, cfg.ID))
	}
	return out
}
