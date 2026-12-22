package engine

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/ssrftransport"
)

const (
	defaultCursorRingSize = 512
	defaultWebhookTimeout = 10 * time.Second
)

// MCPCaller abstracts external MCP tool discovery/invocation (satisfied by *mcpclient.Manager).
type MCPCaller interface {
	IsToolReadOnly(prefixedName string) bool
	CallPrefixedTool(ctx context.Context, prefixedName string, rawArgs json.RawMessage) (string, bool)
}

// CursorEvent is a monotonically sequenced, redacted domain event exposed to external consumers.
// It strictly strips host filesystem paths and private TASTE.md or secret fields.
type CursorEvent struct {
	Cursor    uint64           `json:"cursor"`
	EventType domain.EventType `json:"event_type"`
	EntityID  string           `json:"entity_id,omitempty"`
	Op        string           `json:"op,omitempty"`
	Timestamp time.Time        `json:"timestamp"`
	Summary   map[string]any   `json:"summary,omitempty"`
}

var (
	engineUnixPathRe = regexp.MustCompile(`(?i)/(?:Users|home|var|tmp|private|opt|etc|Volumes)/[^\s"'` + "`" + `,;:\)\]]+`)
	engineWinPathRe  = regexp.MustCompile(`(?i)[A-Z]:\\[^\s"'` + "`" + `,;:\)\]]+`)
)

func isSubscribedEvent(t domain.EventType) bool {
	switch t {
	case domain.EventVaultAsset,
		domain.EventCreatorTags,
		domain.EventCreatorProject,
		domain.EventResearchDigest,
		domain.EventCreatorTask,
		domain.EventCanvasUpdated,
		domain.EventPrototypeUpdated,
		domain.EventPlaybookDistilled,
		domain.EventShareExported,
		domain.EventDesignUpdated,
		domain.EventTokensUpdated,
		domain.EventPluginInstalled,
		domain.EventHandoffExported,
		domain.EventConnectorInbound:
		return true
	default:
		return false
	}
}

func isV3EntityEvent(t domain.EventType) bool {
	switch t {
	case domain.EventPrototypeUpdated,
		domain.EventPlaybookDistilled,
		domain.EventShareExported,
		domain.EventDesignUpdated,
		domain.EventTokensUpdated,
		domain.EventPluginInstalled,
		domain.EventHandoffExported,
		domain.EventConnectorInbound:
		return true
	default:
		return false
	}
}

// recordCursorEvent appends a redacted event to the engine's monotonic cursor ring.
func (e *Engine) recordCursorEvent(ev domain.Event, entityID, op string) uint64 {
	ts := ev.Timestamp
	if ts.IsZero() {
		ts = time.Now().UTC()
	}
	summary := redactEventSummary(ev.Data)
	e.cursorMu.Lock()
	defer e.cursorMu.Unlock()
	e.cursorSeq++
	cur := e.cursorSeq
	entry := CursorEvent{
		Cursor:    cur,
		EventType: ev.Type,
		EntityID:  entityID,
		Op:        op,
		Timestamp: ts,
		Summary:   summary,
	}
	e.cursorRing = append(e.cursorRing, entry)
	if len(e.cursorRing) > defaultCursorRingSize {
		e.cursorRing = e.cursorRing[len(e.cursorRing)-defaultCursorRingSize:]
	}
	return cur
}

// LatestCursor returns the current monotonic event cursor.
func (e *Engine) LatestCursor() uint64 {
	e.cursorMu.RLock()
	defer e.cursorMu.RUnlock()
	return e.cursorSeq
}

// EventsSince returns redacted CursorEvents with cursor > since, up to limit (default 100),
// along with the latest monotonic cursor.
func (e *Engine) EventsSince(since uint64, limit int) ([]CursorEvent, uint64) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	e.cursorMu.RLock()
	defer e.cursorMu.RUnlock()
	latest := e.cursorSeq
	out := make([]CursorEvent, 0)
	for _, item := range e.cursorRing {
		if item.Cursor > since {
			out = append(out, item)
			if len(out) >= limit {
				break
			}
		}
	}
	return out, latest
}

func redactEventSummary(raw json.RawMessage) map[string]any {
	if len(raw) == 0 {
		return nil
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil
	}
	out := make(map[string]any, len(m))
	for k, v := range m {
		lk := strings.ToLower(strings.TrimSpace(k))
		if isBlockedSummaryKey(lk) {
			continue
		}
		switch tv := v.(type) {
		case string:
			out[k] = redactEngineString(tv)
		case float64, bool, int, int64:
			out[k] = tv
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func isBlockedSummaryKey(lk string) bool {
	for _, forbidden := range []string{
		"taste", "token", "secret", "password", "api_key", "apikey",
		"authorization", "credential", "path", "dir", "file", "hmac",
	} {
		if strings.Contains(lk, forbidden) {
			return true
		}
	}
	return false
}

func redactEngineString(s string) string {
	s = domain.RedactSensitiveText(s)
	s = engineUnixPathRe.ReplaceAllString(s, "[redacted-path]")
	s = engineWinPathRe.ReplaceAllString(s, "[redacted-path]")
	if len(s) > 240 {
		s = s[:240]
	}
	return s
}

func matchesV3EventQuery(ev domain.Event, entityID, query string) bool {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return true
	}
	hay := strings.ToLower(string(ev.Type) + " " + entityID + " " + string(ev.Data))
	for _, tok := range strings.Fields(q) {
		if !strings.Contains(hay, tok) {
			return false
		}
	}
	return true
}

func (e *Engine) executeCallMCPTool(ctx context.Context, rule domain.AutomationRule, evType domain.EventType, entityID string) (string, string) {
	if e.mcpCaller == nil {
		return "skipped", "mcp caller unavailable"
	}
	fullTool := firstStr(strField(rule.ActionConfig, "tool"), strField(rule.ActionConfig, "prefixed_tool"))
	if fullTool == "" {
		srvID := strField(rule.ActionConfig, "server_id")
		toolName := strField(rule.ActionConfig, "tool_name")
		if srvID != "" && toolName != "" {
			fullTool = "ext__" + srvID + "__" + toolName
		}
	}
	if !strings.HasPrefix(fullTool, "ext__") {
		return "error", "call_mcp_tool requires prefixed tool ext__<server_id>__<tool_name>"
	}

	argsMap := map[string]any{}
	if rawArgs, ok := rule.ActionConfig["arguments"].(map[string]any); ok {
		for k, v := range rawArgs {
			argsMap[k] = v
		}
	}
	if entityID != "" {
		if _, exists := argsMap["entity_id"]; !exists {
			argsMap["entity_id"] = entityID
		}
	}
	argsMap["trigger_event"] = string(evType)
	argsRaw, err := json.Marshal(argsMap)
	if err != nil {
		return "error", "marshal mcp tool arguments failed"
	}

	readOnly := e.mcpCaller.IsToolReadOnly(fullTool)
	dryRun := boolField(rule.ActionConfig, "dry_run")
	confirmed := boolField(rule.ActionConfig, "confirmed")

	// Write tools default to Approve-Before-Apply proposal (never silently mutate).
	if dryRun || (!readOnly && !confirmed) {
		digest := sha256.Sum256(argsRaw)
		return "proposed", fmt.Sprintf("Approval required (dry_run=%v, read_only=%v) for %s [sha256:%s]",
			dryRun, readOnly, fullTool, hex.EncodeToString(digest[:8]))
	}

	out, isErr := e.mcpCaller.CallPrefixedTool(ctx, fullTool, argsRaw)
	clean := redactEngineString(out)
	if isErr {
		return "error", fmt.Sprintf("MCP tool %s failed: %s", fullTool, clean)
	}
	return "ok", fmt.Sprintf("Called MCP tool %s: %s", fullTool, clean)
}

func (e *Engine) executeWebhookPost(ctx context.Context, rule domain.AutomationRule, evType domain.EventType, entityID string) (string, string) {
	rawURL := strField(rule.ActionConfig, "url")
	u, err := validateWebhookURL(rawURL)
	if err != nil {
		return "error", err.Error()
	}

	allowHosts := strSliceField(rule.ActionConfig, "allowed_hosts")
	if len(allowHosts) == 0 {
		allowHosts = e.webhookAllowedHosts
	}
	if !isHostAllowed(u.Hostname(), allowHosts) {
		return "error", fmt.Sprintf("webhook host %q is not in explicit allowed_hosts", u.Hostname())
	}

	payload := map[string]any{
		"rule_id":       rule.ID,
		"rule_slug":     rule.Slug,
		"trigger_event": string(evType),
		"entity_id":     entityID,
		"timestamp":     time.Now().UTC().Format(time.RFC3339),
	}
	if extra, ok := rule.ActionConfig["payload"].(map[string]any); ok {
		cleanExtra := map[string]any{}
		for k, v := range extra {
			if !isBlockedSummaryKey(strings.ToLower(k)) {
				cleanExtra[k] = v
			}
		}
		payload["data"] = cleanExtra
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return "error", "marshal webhook payload failed"
	}

	reqCtx, cancel := context.WithTimeout(ctx, defaultWebhookTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, u.String(), bytes.NewReader(body))
	if err != nil {
		return "error", "build webhook request failed"
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "weft-engine-webhook/1.0")

	if hdrs, ok := rule.ActionConfig["headers"].(map[string]any); ok {
		for k, v := range hdrs {
			ks := strings.TrimSpace(k)
			vs, _ := v.(string)
			vs = strings.TrimSpace(vs)
			if ks == "" || vs == "" || strings.EqualFold(ks, "authorization") || strings.ContainsAny(ks+vs, "\r\n\x00") {
				continue
			}
			req.Header.Set(ks, vs)
		}
	}

	hmacSecret := resolveWebhookHMACSecret(rule.ActionConfig)
	if hmacSecret != "" {
		hdrName := firstStr(strField(rule.ActionConfig, "hmac_header"), "X-Weft-Signature-256")
		mac := hmac.New(sha256.New, []byte(hmacSecret))
		_, _ = mac.Write(body)
		req.Header.Set(hdrName, "sha256="+hex.EncodeToString(mac.Sum(nil)))
	}

	hc := e.webhookClient
	if hc == nil {
		hc = &http.Client{
			Timeout:   defaultWebhookTimeout,
			Transport: ssrftransport.New(defaultWebhookTimeout, isPublicWebhookIP, nil),
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		}
	}

	resp, err := hc.Do(req)
	if err != nil {
		return "error", fmt.Sprintf("webhook_post to %s failed: %s", u.Hostname(), redactEngineString(err.Error()))
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 8192))

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "error", fmt.Sprintf("webhook_post to %s returned HTTP %d", u.Hostname(), resp.StatusCode)
	}
	signedNote := ""
	if hmacSecret != "" {
		signedNote = " (hmac-signed)"
	}
	return "ok", fmt.Sprintf("Posted webhook to %s (HTTP %d)%s", u.Hostname(), resp.StatusCode, signedNote)
}

func validateWebhookURL(raw string) (*url.URL, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" || strings.ContainsAny(raw, "\r\n\t\x00") {
		return nil, fmt.Errorf("webhook_post requires a valid http/https URL")
	}
	u, err := url.Parse(raw)
	if err != nil {
		return nil, fmt.Errorf("webhook_post requires a valid http/https URL")
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return nil, fmt.Errorf("webhook_post requires http or https scheme")
	}
	if u.User != nil {
		return nil, fmt.Errorf("webhook_post URL must not contain embedded credentials")
	}
	if strings.TrimSpace(u.Hostname()) == "" {
		return nil, fmt.Errorf("webhook_post requires a non-empty host")
	}
	return u, nil
}

func isHostAllowed(host string, allowlist []string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if h == "" || len(allowlist) == 0 {
		return false
	}
	for _, entry := range allowlist {
		e := strings.ToLower(strings.TrimSpace(entry))
		if e == "" {
			continue
		}
		if e == h {
			return true
		}
		if strings.HasPrefix(e, "*.") && strings.HasSuffix(h, e[1:]) && len(h) > len(e)-1 {
			return true
		}
	}
	return false
}

func resolveWebhookHMACSecret(cfg map[string]any) string {
	if s := strField(cfg, "hmac_secret"); s != "" {
		return s
	}
	if envKey := strField(cfg, "hmac_secret_env"); envKey != "" {
		if val, ok := os.LookupEnv(envKey); ok {
			return strings.TrimSpace(val)
		}
	}
	return ""
}

func isPublicWebhookIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return false
	}
	// Block CGNAT 100.64.0.0/10 and IPv4-mapped private addresses
	if ip4 := ip.To4(); ip4 != nil {
		if ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127 {
			return false
		}
	}
	return true
}

func boolField(m map[string]any, key string) bool {
	if v, ok := m[key].(bool); ok {
		return v
	}
	return false
}

// RegisterRule validates and registers an automation rule (including V3 call_mcp_tool and webhook_post).
// It persists to SQLite when supported and keeps V3 action rules in-memory so they execute immediately.
func (e *Engine) RegisterRule(ctx context.Context, rule domain.AutomationRule) (domain.AutomationRule, error) {
	if !domain.ValidAutomationActionKind(rule.ActionKind) {
		return domain.AutomationRule{}, domain.NewError(domain.ErrInvalidArgument, "invalid action_kind")
	}
	if strings.TrimSpace(rule.ID) == "" {
		rule.ID = "rule_v3_" + strings.TrimSpace(rule.Slug)
	}
	if e.store != nil && !e.store.ReadOnly() {
		if saved, err := e.store.SaveAutomationRule(ctx, rule); err == nil {
			return saved, nil
		}
	}
	e.v3RulesMu.Lock()
	if e.v3Rules == nil {
		e.v3Rules = make(map[string]domain.AutomationRule)
	}
	e.v3Rules[rule.Slug] = rule
	e.v3RulesMu.Unlock()
	return rule, nil
}

func (e *Engine) listEffectiveRules(ctx context.Context) []domain.AutomationRule {
	var out []domain.AutomationRule
	seen := map[string]bool{}
	if e.store != nil {
		if rules, err := e.store.ListAutomationRules(ctx); err == nil {
			for _, r := range rules {
				out = append(out, r)
				seen[r.Slug] = true
			}
		}
	}
	e.v3RulesMu.RLock()
	for slug, r := range e.v3Rules {
		if !seen[slug] {
			out = append(out, r)
		}
	}
	e.v3RulesMu.RUnlock()
	return out
}
