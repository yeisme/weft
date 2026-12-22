package httpapi_test

import (
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestAgentTargetConsentHTTP(t *testing.T) {
	srv, _ := newTestServer(t)
	const root = "/api/v1/"
	const providers = root + "agent/providers"
	type body = map[string]any
	call := func(method, path string, input body, expected int, out any) *httptest.ResponseRecorder {
		t.Helper()
		rec := doJSONReq(t, srv, method, path, "test-token", input)
		if rec.Code != expected {
			t.Fatalf("%s %s returned %d, want %d: %.240s", method, path, rec.Code, expected, rec.Body.String())
		}
		if rec.Code == http.StatusPreconditionRequired {
			var failure apitypes.ErrorEnvelope
			if err := json.Unmarshal(rec.Body.Bytes(), &failure); err != nil || failure.Error.Code != "HISTORY_CONFIRMATION_REQUIRED" {
				t.Fatalf("%s returned wrong consent error: %.240s", path, rec.Body.String())
			}
		}
		if out != nil {
			if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
				t.Fatal(err)
			}
		}
		return rec
	}
	var sourceHits, oldHits, newHits atomic.Int32
	loopback := func(counter *atomic.Int32) *httptest.Server {
		peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			counter.Add(1)
			if r.Method != http.MethodPost || r.URL.Path != "/v1/chat/completions" {
				t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
			}
			if counter == &newHits {
				raw, err := io.ReadAll(r.Body)
				if err != nil || !strings.Contains(string(raw), "source-marker") || !strings.Contains(string(raw), "second-marker") || !strings.Contains(string(raw), `"model":"selected"`) {
					t.Errorf("history or model missing in confirmed request, read error %v", err)
				}
			}
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"choices":[{"message":{"content":"accepted"}}]}`)
		}))
		t.Cleanup(peer.Close)
		return peer
	}
	create := func(name string, endpoint *httptest.Server) string {
		t.Helper()
		var p apitypes.AgentProviderDTO
		call("POST", providers, body{"name": name, "kind": "openai_compatible", "base_url": endpoint.URL + "/v1", "default_model": "original"}, 201, &p)
		if p.ID == "" {
			t.Fatal("no provider ID")
		}
		return p.ID
	}
	source := create("Source", loopback(&sourceHits))
	oldPeer := loopback(&oldHits)
	destination := create("Destination", oldPeer)
	replacement := loopback(&newHits)
	var sess apitypes.AgentSessionDTO
	call("POST", root+"agent/sessions", body{"agent_slug": "weft-byok", "model": "--help"}, 400, nil)
	call("POST", root+"acp/agents", body{"slug": "unsafe", "name": "Unsafe", "kind": "byok", "model": "{{prompt}}"}, 400, nil)
	call("POST", root+"agent/sessions", body{"agent_slug": "weft-byok", "provider_id": source, "locale": "en"}, 201, &sess)
	agentPath := root + "agent/sessions/" + sess.ID
	acpPath := root + "acp/sessions/" + sess.ID
	call("POST", agentPath+":prompt", body{"prompt": "source-marker", "locale": "en"}, 200, nil)
	req := body{"prompt": "continue", "locale": "en", "provider_id": destination, "model": "selected"}
	preview := func() body {
		t.Helper()
		var p acp.HistoryPreview
		rec := call("POST", acpPath+":preview", req, 200, &p)
		if rec.Header().Get("Cache-Control") != "no-store" || !p.ConfirmationRequired || p.HistoryToken == "" || p.HistoryCount == 0 || !strings.Contains(p.Target, "Destination") || strings.Contains(rec.Body.String(), "source-marker") {
			t.Fatal("unsafe or incomplete history preview")
		}
		granted := maps.Clone(req)
		granted["history_token"] = p.HistoryToken
		return granted
	}
	assertUnsent := func(turns int) {
		t.Helper()
		var saved apitypes.AgentSessionDTO
		call("GET", agentPath, nil, 200, &saved)
		if oldHits.Load() != 0 || newHits.Load() != 0 || int(sourceHits.Load()) != turns || saved.ProviderID != source || len(saved.Messages) != 2*turns {
			t.Fatalf("unexpected side effect source=%d old=%d new=%d provider=%s messages=%d", sourceHits.Load(), oldHits.Load(), newHits.Load(), saved.ProviderID, len(saved.Messages))
		}
	}
	granted := preview()
	assertUnsent(1)
	for _, path := range []string{agentPath + ":prompt", acpPath + ":prompt", agentPath + "/messages", agentPath + "/messages?stream=true"} {
		call("POST", path, req, http.StatusPreconditionRequired, nil)
	}
	for _, delta := range []body{
		{"prompt": "changed"},
		{"asset_ids": []string{}}, // Clearing assets is different from inheriting them.
		{"asset_ids": []string{"new-asset"}},
		{"model": "other"},
		{"workspace_context": body{"route": "/other"}},
		{"history_token": "tampered"},
	} {
		changed := maps.Clone(granted)
		maps.Copy(changed, delta)
		call("POST", agentPath+"/messages", changed, http.StatusPreconditionRequired, nil)
	}
	assertUnsent(1)
	call("POST", acpPath+":prompt", body{"prompt": "second-marker", "locale": "en"}, 200, nil)
	call("POST", agentPath+":prompt", granted, http.StatusPreconditionRequired, nil)
	assertUnsent(2)
	granted = preview()
	call("PATCH", providers+"/"+destination, body{"base_url": replacement.URL + "/v1"}, 200, nil)
	call("POST", acpPath+":prompt", granted, http.StatusPreconditionRequired, nil)
	assertUnsent(2)
	var result apitypes.AgentPromptResponse
	call("POST", agentPath+"/messages", preview(), 200, &result)
	if result.Message == nil || result.Message.Status != "done" || result.Message.ProviderID != destination || result.Message.Model != "selected" || result.Session.ProviderID != destination || result.Session.Model != "selected" || newHits.Load() != 1 || oldHits.Load() != 0 || sourceHits.Load() != 2 {
		t.Fatalf("confirmed routing failed: source=%d old=%d new=%d message=%+v", sourceHits.Load(), oldHits.Load(), newHits.Load(), result.Message)
	}

	// An already selected provider can also be edited in place.
	call("PATCH", providers+"/"+destination, body{"base_url": oldPeer.URL + "/v1"}, 200, nil)
	call("POST", agentPath+":prompt", body{"prompt": "same ID, different endpoint"}, http.StatusPreconditionRequired, nil)
	if oldHits.Load() != 0 {
		t.Fatal("changed endpoint received history without consent")
	}

	// Identical repeated turns eventually produce the same bounded history text.
	// A new turn must invalidate the grant even after that window stops changing.

	var repeated apitypes.AgentSessionDTO
	call("POST", root+"agent/sessions", body{"provider_id": source, "locale": "en"}, 201, &repeated)
	agentPath = root + "agent/sessions/" + repeated.ID
	acpPath = root + "acp/sessions/" + repeated.ID
	for range 5 {
		call("POST", agentPath+":prompt", body{"prompt": "repeat"}, 200, nil)
	}
	stale := preview()
	call("POST", agentPath+":prompt", body{"prompt": "repeat"}, 200, nil)
	call("POST", acpPath+":prompt", stale, http.StatusPreconditionRequired, nil)
	if oldHits.Load() != 0 {
		t.Fatal("stale history version sent to destination")
	}
}
