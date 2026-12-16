package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestExternalMCPClientsCRUDAndAgentReviewGate(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"

	// 1. List presets
	pRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/mcp/client-presets", tok, nil)
	if pRec.Code != http.StatusOK || !strings.Contains(pRec.Body.String(), `"figma"`) {
		t.Fatalf("presets = %d: %s", pRec.Code, pRec.Body.String())
	}

	// 2. Start a mock external MCP server with 1 read-only tool and 1 mutating tool
	var mutatingCalled bool
	mockExt := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			ID     int            `json:"id"`
			Method string         `json:"method"`
			Params map[string]any `json:"params"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		w.Header().Set("Content-Type", "application/json")
		switch req.Method {
		case "initialize":
			_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{"protocolVersion": "2025-06-18"}})
		case "tools/list":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{
					"tools": []map[string]any{
						{"name": "get_tokens", "description": "Read design tokens", "annotations": map[string]any{"readOnlyHint": true}},
						{"name": "publish_frame", "description": "Publish frame to external tool"},
					},
				},
			})
		case "tools/call":
			name, _ := req.Params["name"].(string)
			if name == "publish_frame" {
				mutatingCalled = true
				_ = json.NewEncoder(w).Encode(map[string]any{
					"jsonrpc": "2.0", "id": req.ID,
					"result": map[string]any{"content": []map[string]any{{"type": "text", "text": "published_ok"}}},
				})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{"content": []map[string]any{{"type": "text", "text": `{"primary":"#D95D39"}`}}},
			})
		}
	}))
	defer mockExt.Close()

	// 3. Upsert + Test external MCP server
	upRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp/clients", tok, map[string]any{
		"id":           "figma-mock",
		"name":         "Figma Mock",
		"transport":    "http",
		"url":          mockExt.URL,
		"bearer_token": "fig-secret",
	})
	if upRec.Code != http.StatusOK || !strings.Contains(upRec.Body.String(), `"has_secret":true`) {
		t.Fatalf("upsert = %d: %s", upRec.Code, upRec.Body.String())
	}

	testRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp/clients/figma-mock:test", tok, map[string]any{})
	if testRec.Code != http.StatusOK || !strings.Contains(testRec.Body.String(), `"tool_count":2`) {
		t.Fatalf("test = %d: %s", testRec.Code, testRec.Body.String())
	}

	// 4. Mock LLM calls read-only ext__figma-mock__get_tokens, then mutating ext__figma-mock__publish_frame under confirm_all
	round := 0
	mockLLM := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		round++
		w.Header().Set("Content-Type", "application/json")
		switch round {
		case 1:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []map[string]any{{"message": map[string]any{
					"role": "assistant", "content": "",
					"tool_calls": []map[string]any{{
						"id": "c1", "type": "function",
						"function": map[string]any{"name": "ext__figma-mock__get_tokens", "arguments": `{}`},
					}},
				}}},
			})
		case 2:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []map[string]any{{"message": map[string]any{
					"role": "assistant", "content": "",
					"tool_calls": []map[string]any{{
						"id": "c2", "type": "function",
						"function": map[string]any{"name": "ext__figma-mock__publish_frame", "arguments": `{"frame":"Hero"}`},
					}},
				}}},
			})
		default:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []map[string]any{{"message": map[string]any{
					"role": "assistant", "content": "Read tokens and queued publish_frame for your approval.",
				}}},
			})
		}
	}))
	defer mockLLM.Close()

	doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers", tok, map[string]any{
		"name": "Mock OpenAI", "kind": "openai_compatible", "base_url": mockLLM.URL,
		"default_model": "mock-gpt", "is_default": true,
	})
	// Switch weft-byok into confirm_all review mode
	patchRec := doJSONReq(t, srv, http.MethodPatch, "/api/v1/acp/agents/weft-byok", tok, map[string]any{
		"sandbox_mode": "confirm_all",
	})
	if patchRec.Code != http.StatusOK {
		t.Fatalf("patch weft-byok = %d: %s", patchRec.Code, patchRec.Body.String())
	}
	sessRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok", "locale": "en",
	})
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(sessRec.Body.Bytes(), &sess)

	promptRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", tok, map[string]any{
		"prompt": "Read Figma tokens and publish the Hero frame", "locale": "en",
	})
	if promptRec.Code != http.StatusOK {
		t.Fatalf("prompt = %d: %s", promptRec.Code, promptRec.Body.String())
	}
	if mutatingCalled {
		t.Fatalf("mutating external MCP tool should NOT execute before creator approval in confirm_all mode")
	}
	var pRes apitypes.AgentPromptResponse
	_ = json.Unmarshal(promptRec.Body.Bytes(), &pRes)
	var propID string
	for _, p := range pRes.Message.Proposals {
		if p.Kind == "external_mcp_call" {
			propID = p.ID
			break
		}
	}
	if propID == "" {
		t.Fatalf("expected external_mcp_call proposal, got %+v", pRes.Message.Proposals)
	}

	// 5. Approve proposal -> external MCP server now receives publish_frame!
	applyRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/runs/"+pRes.RunID+":apply-proposal", tok, map[string]any{
		"proposal_id": propID,
	})
	if applyRec.Code != http.StatusOK {
		t.Fatalf("apply-proposal = %d: %s", applyRec.Code, applyRec.Body.String())
	}
	if !mutatingCalled {
		t.Fatalf("expected external MCP publish_frame to execute after creator approval")
	}

	// 6. Delete external client
	delRec := doJSONReq(t, srv, http.MethodDelete, "/api/v1/mcp/clients/figma-mock", tok, nil)
	if delRec.Code != http.StatusOK {
		t.Fatalf("delete = %d: %s", delRec.Code, delRec.Body.String())
	}
}
