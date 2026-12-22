package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestAgentAssetComparisonHTTP(t *testing.T) {
	srv, vault := newTestServer(t)
	ctx := context.Background()
	st := vault.Store()
	create := func(ch, title string, restricted bool) string {
		t.Helper()
		a := domain.Asset{Title: title, Note: "private-note-marker", SourceLabel: "private-source-marker"}
		if restricted {
			a.Sensitivity = domain.SensitivityRestricted
		}
		saved, err := st.CreateAsset(ctx, a, domain.BlobMeta{SHA256: strings.Repeat(ch, 64), Size: 512, MIME: "image/png", Width: 320, Height: 180, Palette: []string{"#123456"}})
		if err != nil {
			t.Fatal(err)
		}
		return saved.ID
	}
	first := create("a", "First", false)
	second := create("b", "Second\n```\n<script>alert(1)</script>", false)
	restricted := create("c", "forbidden-marker", true)
	ids := []string{second, first}
	var hits atomic.Int32
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		raw, _ := io.ReadAll(r.Body)
		var submitted struct {
			Messages []struct {
				Role    string
				Content json.RawMessage
			}
			Tools []struct{ Function struct{ Name string } }
		}
		if err := json.Unmarshal(raw, &submitted); err != nil {
			t.Error(err)
		}
		var hasHistory, hasInstructions, hasTool bool
		for _, msg := range submitted.Messages {
			if msg.Role == "assistant" && bytes.Contains(msg.Content, []byte("asset-compare")) {
				hasHistory = true
			}
			if msg.Role == "system" && bytes.Contains(msg.Content, []byte("weft_asset_compare")) && bytes.Contains(msg.Content, []byte("weft-ui")) {
				hasInstructions = true
			}
		}
		for _, tool := range submitted.Tools {
			if tool.Function.Name == "weft_asset_compare" {
				hasTool = true
			}
		}
		if !hasHistory || !hasInstructions || !hasTool {
			t.Errorf("confirmed follow-up history=%v system=%v tool=%v", hasHistory, hasInstructions, hasTool)
		}
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"choices":[{"message":{"content":"OK"}}]}`)
	}))
	defer peer.Close()
	api := httptest.NewServer(srv)
	defer api.Close()
	type body = map[string]any
	const endpoint = "/api/v1/agent/asset-comparison"
	call := func(method, path string, input body, status int, out any) {
		t.Helper()
		raw, _ := json.Marshal(input)
		req, err := http.NewRequest(method, api.URL+path, bytes.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(httpapi.TokenHeaderName, "test-token")
		res, err := api.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		if err != nil || res.StatusCode != status {
			t.Fatalf("%s: got %d expected %d: %.400s (%v)", path, res.StatusCode, status, data, err)
		}
		if path == endpoint && status == 201 && res.Header.Get("Cache-Control") != "no-store" {
			t.Fatal("cacheable comparison")
		}
		if path == endpoint && (bytes.Contains(data, []byte("private-")) || bytes.Contains(data, []byte("forbidden-marker"))) {
			t.Fatal("leaked private metadata")
		}
		if out != nil {
			if err := json.Unmarshal(data, out); err != nil {
				t.Fatal(err)
			}
		}
	}
	input := body{"asset_ids": ids, "locale": "zh-CN"}
	readonly, err := ingest.NewService(ctx, ingest.Config{VaultDir: vault.CAS().Root(), ReadOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	defer readonly.Close()
	roServer := httpapi.NewServer(kernel.NewCoreService(kernel.CoreServiceConfig{Vault: readonly}), httpapi.Options{DataDir: t.TempDir(), APIToken: "test-token", VaultService: readonly})
	if rec := doJSONReq(t, roServer, "POST", endpoint, "test-token", input); rec.Code != 503 {
		t.Fatalf("read-only comparison returned %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doJSONReq(t, srv, "POST", endpoint, "", input); rec.Code != 403 {
		t.Fatalf("unauthenticated request returned %d", rec.Code)
	}
	for _, bad := range []body{
		{"asset_ids": []string{first}, "locale": "en"},
		{"asset_ids": []string{first, first}, "locale": "en"},
		{"asset_ids": ids, "locale": "fr"},
		{"asset_ids": ids, "locale": "en", "prompt": "private-draft"},
	} {
		call("POST", endpoint, bad, 400, nil)
	}
	call("POST", endpoint, body{"asset_ids": []string{first, "missing"}, "locale": "en"}, 404, nil)
	call("POST", endpoint, body{"asset_ids": []string{first, restricted}, "locale": "en"}, 403, nil)
	exec := func(statement string) {
		t.Helper()
		if _, err := st.DB().ExecContext(ctx, statement); err != nil {
			t.Fatal(err)
		}
	}
	exec("UPDATE acp_agents SET enabled=0 WHERE slug='weft-byok'")
	call("POST", endpoint, input, 400, nil)
	exec("UPDATE acp_agents SET enabled=1 WHERE slug='weft-byok'")
	exec(`CREATE TRIGGER reject_comparison BEFORE INSERT ON agent_messages WHEN NEW.role='assistant' BEGIN SELECT RAISE(ABORT,'message rejected'); END`)
	call("POST", endpoint, input, 500, nil)
	exec("DROP TRIGGER reject_comparison")
	for _, table := range []string{"agent_sessions", "agent_messages", "agent_runs"} {
		var count int
		if err := st.DB().QueryRowContext(ctx, "SELECT count(*) FROM "+table).Scan(&count); err != nil || count != 0 {
			t.Fatalf("failure left rows in %s: %d (%v)", table, count, err)
		}
	}
	var sess apitypes.AgentSessionDTO
	call("POST", endpoint, input, 201, &sess)
	if sess.Status != "completed" || sess.AgentSlug != "weft-byok" || sess.ProviderID != "" || sess.Model != "" || sess.Query != "" || sess.ProjectID != "" || !reflect.DeepEqual(sess.AssetIDs, ids) || len(sess.Messages) != 2 {
		t.Fatalf("invalid thread %+v", sess)
	}
	user, assistant := sess.Messages[0], sess.Messages[1]
	if user.Role != "user" || len(user.ToolCalls) != 0 || user.RunID == "" || user.RunID != assistant.RunID || assistant.Role != "assistant" || assistant.ProviderMode != "native_tools" || assistant.Model != "" || len(assistant.ToolCalls) != 1 || assistant.ToolCalls[0].Tool != "weft_asset_compare" || assistant.ToolCalls[0].Status != "ok" || len(assistant.Proposals) != 0 {
		t.Fatalf("invalid messages %+v", sess.Messages)
	}
	lines := strings.Split(assistant.ContentMarkdown, "\n")
	var card struct {
		Kind  string
		Items []struct{ ID string }
	}
	if len(lines) != 3 || lines[0] != "```weft-ui" || lines[2] != "```" || strings.ContainsAny(lines[1], "`<>") || json.Unmarshal([]byte(lines[1]), &card) != nil || card.Kind != "asset-compare" || len(card.Items) != 2 || card.Items[0].ID != second || card.Items[1].ID != first {
		t.Fatalf("invalid card %s", assistant.ContentMarkdown)
	}
	var provider apitypes.AgentProviderDTO
	call("POST", "/api/v1/agent/providers", body{"name": "loopback", "base_url": peer.URL + "/v1", "kind": "openai_compatible", "default_model": "local-test"}, 201, &provider)
	var other, reopened apitypes.AgentSessionDTO
	call("POST", endpoint, body{"asset_ids": ids, "locale": "en"}, 201, &other)
	path := "/api/v1/acp/sessions/" + sess.ID
	call("GET", path, nil, 200, &reopened)
	if other.ID == sess.ID || other.Title != "Asset comparison · Second / First" || !reflect.DeepEqual(sess, reopened) {
		t.Fatal("independent history lost")
	}
	follow := body{"prompt": "continue", "provider_id": provider.ID, "locale": "en"}
	var preview acp.HistoryPreview
	call("POST", path+":preview", follow, 200, &preview)
	if !preview.ConfirmationRequired || preview.HistoryCount != 2 || preview.HistoryToken == "" {
		t.Fatalf("unsafe preview %+v", preview)
	}
	call("POST", path+":prompt", follow, 428, nil)
	call("POST", path+":prompt", body{"prompt": "continue"}, 428, nil)
	if hits.Load() != 0 {
		t.Fatal("provider contacted before consent")
	}
	follow["history_token"] = preview.HistoryToken
	call("POST", path+":prompt", follow, 200, nil)
	if hits.Load() != 1 {
		t.Fatalf("provider calls after consent: %d", hits.Load())
	}
}
