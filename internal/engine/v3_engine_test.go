package engine_test

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/engine"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/store"
)

type stubMCPCaller struct {
	readOnly map[string]bool
	calls    []string
}

func (s *stubMCPCaller) IsToolReadOnly(name string) bool {
	return s.readOnly[name]
}

func (s *stubMCPCaller) CallPrefixedTool(_ context.Context, name string, _ json.RawMessage) (string, bool) {
	s.calls = append(s.calls, name)
	return `{"ok":true}`, false
}

func TestV3EventSubscriptionsCursorRedactionAndActions(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	hub := events.NewHub(64)

	var seenSig string
	var seenBody []byte
	webhookSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenSig = r.Header.Get("X-Weft-Signature-256")
		seenBody, _ = io.ReadAll(r.Body)
		w.WriteHeader(http.StatusOK)
	}))
	defer webhookSrv.Close()

	caller := &stubMCPCaller{
		readOnly: map[string]bool{
			"ext__astralis__list_boards": true,
			"ext__astralis__publish":     false,
		},
	}

	eng := engine.New(engine.Config{
		Store:             st,
		Hub:               hub,
		MCPCaller:         caller,
		WebhookHTTPClient: webhookSrv.Client(),
		DataDir:           dir,
		DedupeWindow:      30 * time.Second,
	})

	// 1. Register 4 V3 rules: write MCP tool (must propose, not call), read MCP tool (executes), webhook_post (HMAC signed), blocked webhook
	writeRule, err := eng.RegisterRule(ctx, domain.AutomationRule{
		ID:           store.NewRuleID(),
		Slug:         "proto-write-mcp",
		Name:         "Prototype Write MCP",
		TriggerEvent: string(domain.EventPrototypeUpdated),
		ActionKind:   domain.RuleActionCallMCPTool,
		ActionConfig: map[string]any{"tool": "ext__astralis__publish"},
		Enabled:      true,
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = eng.RegisterRule(ctx, domain.AutomationRule{
		ID:           store.NewRuleID(),
		Slug:         "tokens-read-mcp",
		Name:         "Tokens Read MCP",
		TriggerEvent: string(domain.EventTokensUpdated),
		ActionKind:   domain.RuleActionCallMCPTool,
		ActionConfig: map[string]any{"tool": "ext__astralis__list_boards"},
		Enabled:      true,
	})
	if err != nil {
		t.Fatal(err)
	}
	hookRule, err := eng.RegisterRule(ctx, domain.AutomationRule{
		ID:           store.NewRuleID(),
		Slug:         "handoff-webhook",
		Name:         "Handoff Webhook",
		TriggerEvent: string(domain.EventHandoffExported),
		ActionKind:   domain.RuleActionWebhookPost,
		ActionConfig: map[string]any{
			"url":           webhookSrv.URL + "/hook",
			"allowed_hosts": []string{"127.0.0.1"},
			"hmac_secret":   "super_secret_hmac_key_999",
		},
		Enabled: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	// Blocked webhook (host not in allowlist)
	blockedRule, err := eng.RegisterRule(ctx, domain.AutomationRule{
		ID:           store.NewRuleID(),
		Slug:         "blocked-webhook",
		Name:         "Blocked Webhook",
		TriggerEvent: string(domain.EventPluginInstalled),
		ActionKind:   domain.RuleActionWebhookPost,
		ActionConfig: map[string]any{
			"url":           "https://evil.example.com/hook",
			"allowed_hosts": []string{"hooks.allowed.example"},
		},
		Enabled: true,
	})
	if err != nil {
		t.Fatal(err)
	}

	// Emit V3 events including sensitive fields that must be stripped from cursor ring
	eng.HandleEvent(ctx, domain.Event{
		Type: domain.EventPrototypeUpdated,
		Data: json.RawMessage(`{"prototype_id":"prt_1","op":"updated","taste_md":"PRIVATE TASTE SECRET","local_path":"/Users/yeisme/secret.md","note":"Saved /Users/yeisme/a.txt"}`),
	})
	eng.HandleEvent(ctx, domain.Event{
		Type: domain.EventTokensUpdated,
		Data: json.RawMessage(`{"design_system_id":"ds_1","op":"updated"}`),
	})
	eng.HandleEvent(ctx, domain.Event{
		Type: domain.EventHandoffExported,
		Data: json.RawMessage(`{"handoff_id":"hof_1","op":"exported"}`),
	})
	eng.HandleEvent(ctx, domain.Event{
		Type: domain.EventPluginInstalled,
		Data: json.RawMessage(`{"plugin_id":"plg_1","op":"installed"}`),
	})

	// Check monotonic cursor & redaction
	evs, latest := eng.EventsSince(0, 20)
	if latest != 4 || len(evs) != 4 {
		t.Fatalf("expected 4 cursor events, got len=%d latest=%d", len(evs), latest)
	}
	rawEvs, _ := json.Marshal(evs)
	if strings.Contains(string(rawEvs), "PRIVATE TASTE SECRET") || strings.Contains(string(rawEvs), "/Users/yeisme") {
		t.Fatalf("cursor event leaked sensitive content: %s", string(rawEvs))
	}

	// Verify write MCP tool was NOT executed, only read-only tool was executed
	if len(caller.calls) != 1 || caller.calls[0] != "ext__astralis__list_boards" {
		t.Fatalf("expected only read-only MCP call, got %+v", caller.calls)
	}

	// Verify write MCP tool produced a "proposed" run
	writeRuns, _ := st.ListAutomationRuns(ctx, writeRule.ID, 5)
	if len(writeRuns) != 1 || writeRuns[0].Status != "proposed" {
		t.Fatalf("expected proposed status for unconfirmed write MCP tool, got %+v", writeRuns)
	}

	// Verify HMAC signature on webhook_post and zero plaintext secret in run log
	mac := hmac.New(sha256.New, []byte("super_secret_hmac_key_999"))
	_, _ = mac.Write(seenBody)
	wantSig := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	if seenSig != wantSig {
		t.Fatalf("webhook HMAC signature = %q, want %q", seenSig, wantSig)
	}
	hookRuns, _ := st.ListAutomationRuns(ctx, hookRule.ID, 5)
	if len(hookRuns) != 1 || hookRuns[0].Status != "ok" {
		t.Fatalf("expected ok webhook run, got %+v", hookRuns)
	}
	if strings.Contains(hookRuns[0].Summary, "super_secret_hmac_key_999") {
		t.Fatalf("webhook run summary leaked HMAC secret: %q", hookRuns[0].Summary)
	}

	// Verify non-allowlisted webhook failed closed
	blockedRuns, _ := st.ListAutomationRuns(ctx, blockedRule.ID, 5)
	if len(blockedRuns) != 1 || blockedRuns[0].Status != "error" {
		t.Fatalf("expected error for non-allowlisted webhook host, got %+v", blockedRuns)
	}
}
