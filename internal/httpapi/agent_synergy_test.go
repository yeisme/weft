package httpapi_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestAgentNativeToolSynergyEndToEnd(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"

	// 1. Seed a broken Prototype Screen + record live browser telemetry via HTTP API
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/prototypes", tok, map[string]any{
		"title":        "Synergy Checkout",
		"summary":      "Checkout flow for creator bundles.",
		"seed_starter": false,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create prototype = %d: %s", rec.Code, rec.Body.String())
	}
	var proto apitypes.PrototypeDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &proto)

	brokenHTML := `<html><head><script src="https://cdn.example.com/x.js"></script></head><body><img src="banner.png"><button></button><p>Lorem ipsum dolor sit amet.</p></body></html>`
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/prototypes/"+proto.ID+"/screens", tok, map[string]any{
		"title": "Checkout",
		"slug":  "checkout",
		"html":  brokenHTML,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("add screen = %d: %s", rec.Code, rec.Body.String())
	}
	var screen apitypes.PrototypeScreenDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &screen)

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/prototypes/"+proto.ID+"/screens/"+screen.ID+":observe", tok, map[string]any{
		"device":              "mobile",
		"viewport_width":      390,
		"viewport_height":     844,
		"scroll_width":        920,
		"scroll_height":       844,
		"horizontal_overflow": true,
		"overflow_selectors":  []string{"div.wide"},
		"runtime_errors":      []map[string]any{{"kind": "error", "message": "TypeError: boom", "line": 4}},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("observe screen = %d: %s", rec.Code, rec.Body.String())
	}

	// 2. Prompt built-in Agent with WorkspaceContext pointing at that Prototype Screen -> observe & get prototype_autofix proposal
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok",
		"locale":     "en",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create session = %d: %s", rec.Code, rec.Body.String())
	}
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &sess)

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", tok, map[string]any{
		"prompt": "Inspect this screen and check for issues",
		"locale": "en",
		"workspace_context": map[string]any{
			"route":        "/prototypes/" + proto.ID,
			"prototype_id": proto.ID,
			"screen_id":    screen.ID,
		},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("prompt session = %d: %s", rec.Code, rec.Body.String())
	}
	var promptRes apitypes.AgentPromptResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &promptRes)
	if promptRes.Message == nil || promptRes.Message.ProviderMode != "native_tools" {
		t.Fatalf("expected native_tools mode, got %+v", promptRes.Message)
	}
	if !strings.Contains(promptRes.Message.ContentMarkdown, "When opened: 1 script failed and the content is wider than the screen.") {
		t.Fatalf("expected what the running screen showed in the reply, got:\n%s", promptRes.Message.ContentMarkdown)
	}
	var autofixPropID string
	for _, p := range promptRes.Message.Proposals {
		if p.Kind == "prototype_autofix" {
			autofixPropID = p.ID
			break
		}
	}
	if autofixPropID == "" || promptRes.RunID == "" {
		t.Fatalf("expected prototype_autofix proposal and run_id, got run=%q props=%+v", promptRes.RunID, promptRes.Message.Proposals)
	}

	// 3. Apply the Agent's prototype_autofix proposal -> verify screen actually improved!
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/runs/"+promptRes.RunID+":apply-proposal", tok, map[string]any{
		"proposal_id": autofixPropID,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("apply prototype_autofix = %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/prototypes/"+proto.ID, tok, nil)
	var updatedProto apitypes.PrototypeDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &updatedProto)
	if strings.Contains(updatedProto.Screens[0].HTML, "cdn.example.com") || !strings.Contains(updatedProto.Screens[0].HTML, "<h1") {
		t.Fatalf("expected autofixed HTML persisted, got: %s", updatedProto.Screens[0].HTML)
	}

	// 4. Spatial Canvas overlap observation -> Agent proposal -> Apply auto_layout -> verify 0 overlaps!
	doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/nodes", tok, map[string]any{
		"board_id": "board-syn", "kind": "note", "title": "Card A", "x": 100, "y": 100, "w": 260, "h": 160,
	})
	doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/nodes", tok, map[string]any{
		"board_id": "board-syn", "kind": "note", "title": "Card B", "x": 120, "y": 120, "w": 260, "h": 160,
	})
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", tok, map[string]any{
		"prompt": "Check this canvas layout",
		"locale": "en",
		"workspace_context": map[string]any{
			"route":           "/canvas",
			"canvas_board_id": "board-syn",
		},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("canvas prompt = %d: %s", rec.Code, rec.Body.String())
	}
	var canvasPromptRes apitypes.AgentPromptResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &canvasPromptRes)
	var layoutPropID string
	for _, p := range canvasPromptRes.Message.Proposals {
		if p.Kind == "canvas_auto_layout" {
			layoutPropID = p.ID
			break
		}
	}
	if layoutPropID == "" {
		t.Fatalf("expected canvas_auto_layout proposal, got %+v", canvasPromptRes.Message.Proposals)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/runs/"+canvasPromptRes.RunID+":apply-proposal", tok, map[string]any{
		"proposal_id": layoutPropID,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("apply canvas_auto_layout = %d: %s", rec.Code, rec.Body.String())
	}
	// Verify via MCP weft_canvas_manage:get_board that overlap_count is now 0
	mcpRes := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", tok, map[string]any{
		"jsonrpc": "2.0", "id": 1, "method": "tools/call",
		"params": map[string]any{"name": "weft_canvas_manage", "arguments": map[string]any{"action": "get_board", "board_id": "board-syn"}},
	})
	if mcpRes.Code != http.StatusOK || !strings.Contains(mcpRes.Body.String(), `\"overlap_count\":0`) {
		t.Fatalf("expected 0 overlaps after auto-layout, got %d: %s", mcpRes.Code, mcpRes.Body.String())
	}

	// 5. MCP Project surgical patch + checklist sync + revision restore
	projMCP := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", tok, map[string]any{
		"jsonrpc": "2.0", "id": 2, "method": "tools/call",
		"params": map[string]any{
			"name": "weft_project_manage",
			"arguments": map[string]any{
				"action":       "create",
				"title":        "Launch Spec",
				"stage":        "building",
				"markdown_doc": "# Launch Spec\n\n- [ ] Verify live telemetry\n",
			},
		},
	})
	if projMCP.Code != http.StatusOK {
		t.Fatalf("mcp project create = %d: %s", projMCP.Code, projMCP.Body.String())
	}
	var rpcWrap struct {
		Result struct {
			Content []struct{ Text string } `json:"content"`
		} `json:"result"`
	}
	_ = json.Unmarshal(projMCP.Body.Bytes(), &rpcWrap)
	var createdProj struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal([]byte(rpcWrap.Result.Content[0].Text), &createdProj)
	if createdProj.ID == "" {
		t.Fatalf("expected project id from MCP create, got %s", projMCP.Body.String())
	}
	// Surgical patch_doc
	patchMCP := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", tok, map[string]any{
		"jsonrpc": "2.0", "id": 3, "method": "tools/call",
		"params": map[string]any{
			"name": "weft_project_manage",
			"arguments": map[string]any{
				"action":     "patch_doc",
				"project_id": createdProj.ID,
				"edits":      []map[string]any{{"old_text": "Verify live telemetry", "new_text": "Verify live telemetry & auto-fix"}},
			},
		},
	})
	if patchMCP.Code != http.StatusOK || !strings.Contains(patchMCP.Body.String(), "previous_revision_id") {
		t.Fatalf("expected surgical patch_doc with revision saved, got %d: %s", patchMCP.Code, patchMCP.Body.String())
	}
	// Sync checklist -> creates real task
	syncMCP := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", tok, map[string]any{
		"jsonrpc": "2.0", "id": 4, "method": "tools/call",
		"params": map[string]any{
			"name": "weft_project_manage",
			"arguments": map[string]any{"action": "sync_checklist", "project_id": createdProj.ID},
		},
	})
	if syncMCP.Code != http.StatusOK || !strings.Contains(syncMCP.Body.String(), `\"created\":1`) {
		t.Fatalf("expected sync_checklist created=1, got %d: %s", syncMCP.Code, syncMCP.Body.String())
	}
}

func TestLiveBYOKMultiStepToolLoopWithSelfCorrection(t *testing.T) {
	round := 0
	var seenToolOutputs []string
	mockLLM := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
			Tools []any `json:"tools"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		if len(req.Tools) < 22 {
			t.Errorf("expected >= 22 native tools passed to LLM, got %d", len(req.Tools))
		}
		for _, m := range req.Messages {
			if m.Role == "tool" {
				seenToolOutputs = append(seenToolOutputs, m.Content)
			}
		}
		round++
		w.Header().Set("Content-Type", "application/json")
		switch round {
		case 1:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []any{map[string]any{
					"message": map[string]any{
						"role": "assistant",
						"tool_calls": []any{map[string]any{
							"id":   "call_1",
							"type": "function",
							"function": map[string]any{
								"name":      "weft_workspace_snapshot",
								"arguments": `{}`,
							},
						}},
					},
				}},
			})
		case 2:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []any{map[string]any{
					"message": map[string]any{
						"role": "assistant",
						"tool_calls": []any{map[string]any{
							"id":   "call_2",
							"type": "function",
							"function": map[string]any{
								"name":      "weft_task_manage",
								"arguments": `{"action":"create","title":"Tool-loop created task","priority":"high"}`,
							},
						}},
					},
				}},
			})
		default:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []any{map[string]any{
					"message": map[string]any{
						"role":    "assistant",
						"content": "Observed workspace snapshot and created the high-priority task.",
					},
				}},
			})
		}
	}))
	defer mockLLM.Close()

	ctx := context.Background()
	dir := t.TempDir()
	hub := events.NewHub(64)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	tok := "test-token"
	srv := httpapi.NewServer(core, httpapi.Options{
		DataDir:         dir,
		APIToken:        tok,
		VaultService:    vaultSvc,
		AgentHTTPClient: mockLLM.Client(),
	})

	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers", tok, map[string]any{
		"name":          "Local Mock OpenAI",
		"kind":          "openai_compatible",
		"base_url":      mockLLM.URL + "/v1",
		"default_model": "mock-tool-model",
		"is_default":    true,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create provider = %d: %s", rec.Code, rec.Body.String())
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok",
		"locale":     "en",
	})
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &sess)

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", tok, map[string]any{
		"prompt": "Check workspace and create a follow-up task",
		"locale": "en",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("tool-loop prompt = %d: %s", rec.Code, rec.Body.String())
	}
	var res apitypes.AgentPromptResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &res)
	if res.Message == nil || res.Message.ProviderMode != "live_llm_tools" {
		t.Fatalf("expected live_llm_tools, got %+v", res.Message)
	}
	if round != 3 || len(seenToolOutputs) < 2 {
		t.Fatalf("expected 3 rounds and >=2 real tool observations fed back, got round=%d obs=%d", round, len(seenToolOutputs))
	}
	tasksRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/tasks", tok, nil)
	if !strings.Contains(tasksRec.Body.String(), "Tool-loop created task") {
		t.Fatalf("expected task created by live tool loop, got: %s", tasksRec.Body.String())
	}

	// Verify persisted tool_calls are hydrated when reloading the session!
	sessGet := doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/sessions/"+sess.ID, tok, nil)
	if sessGet.Code != http.StatusOK {
		t.Fatalf("get session = %d: %s", sessGet.Code, sessGet.Body.String())
	}
	var reloaded apitypes.AgentSessionDTO
	_ = json.Unmarshal(sessGet.Body.Bytes(), &reloaded)
	var assistantCalls int
	for _, m := range reloaded.Messages {
		if m.Role == "assistant" {
			assistantCalls += len(m.ToolCalls)
		}
	}
	if assistantCalls < 2 {
		t.Fatalf("expected >= 2 persisted tool_calls on reloaded session, got %d (%+v)", assistantCalls, reloaded.Messages)
	}
}

func TestRound2MultiTurnHistoryAndAnthropicGeminiToolLoops(t *testing.T) {
	// 1. Anthropic native tool_use / tool_result + multi-turn memory
	anthRound := 0
	var anthSeenTurn1 bool
	var anthSeenToolResult bool
	mockAnth := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Messages []struct {
				Role    string          `json:"role"`
				Content json.RawMessage `json:"content"`
			} `json:"messages"`
			Tools []any `json:"tools"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		if len(req.Tools) < 22 {
			t.Errorf("anthropic expected >= 22 tools, got %d", len(req.Tools))
		}
		for _, m := range req.Messages {
			s := string(m.Content)
			if strings.Contains(s, "Codename Nebula") {
				anthSeenTurn1 = true
			}
			if strings.Contains(s, `"tool_result"`) {
				anthSeenToolResult = true
			}
		}
		anthRound++
		w.Header().Set("Content-Type", "application/json")
		if anthRound == 1 {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"content": []any{
					map[string]any{
						"type": "tool_use", "id": "tu_1", "name": "weft_topic_manage",
						"input": map[string]any{"action": "create", "title": "Codename Nebula Research", "summary": "Tracked by Anthropic tool loop"},
					},
				},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"content": []any{
				map[string]any{"type": "text", "text": "Anthropic created topic Codename Nebula Research."},
			},
		})
	}))
	defer mockAnth.Close()

	ctx := context.Background()
	dir := t.TempDir()
	hub := events.NewHub(64)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	tok := "test-token"
	srv := httpapi.NewServer(core, httpapi.Options{
		DataDir: dir, APIToken: tok, VaultService: vaultSvc, AgentHTTPClient: mockAnth.Client(),
	})

	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers", tok, map[string]any{
		"name": "Mock Anthropic", "kind": "anthropic", "base_url": mockAnth.URL + "/v1",
		"default_model": "claude-mock", "api_key": "sk-ant-test", "is_default": true,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create anthropic provider = %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok", "locale": "en",
	})
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &sess)

	// Turn 1: creates topic via Anthropic native tool_use
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", tok, map[string]any{
		"prompt": "Create a research topic for Codename Nebula", "locale": "en",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("anthropic turn 1 = %d: %s", rec.Code, rec.Body.String())
	}
	var turn1Res apitypes.AgentPromptResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &turn1Res)
	if turn1Res.Message == nil || turn1Res.Message.ProviderMode != "live_llm_tools" || len(turn1Res.Message.ToolCalls) != 1 {
		t.Fatalf("expected live_llm_tools + 1 tool call, got %+v", turn1Res.Message)
	}
	if !anthSeenToolResult {
		t.Fatalf("expected anthropic mock to receive tool_result in round 2")
	}
	topicsGet := doJSONReq(t, srv, http.MethodGet, "/api/v1/topics", tok, nil)
	if !strings.Contains(topicsGet.Body.String(), "Codename Nebula Research") {
		t.Fatalf("expected topic actually persisted by Anthropic tool loop, got: %s", topicsGet.Body.String())
	}

	// Turn 2: follow-up checks multi-turn memory reaches provider
	anthSeenTurn1 = false
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", tok, map[string]any{
		"prompt": "Summarize what we just set up", "locale": "en",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("anthropic turn 2 = %d: %s", rec.Code, rec.Body.String())
	}
	if !anthSeenTurn1 {
		t.Fatalf("expected Turn 2 LLM request to include Turn 1 conversation history")
	}

	// 2. Gemini native functionCall / functionResponse loop
	gemRound := 0
	var gemSeenFuncResp bool
	mockGem := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Contents []json.RawMessage `json:"contents"`
			Tools    []any             `json:"tools"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		for _, c := range req.Contents {
			if strings.Contains(string(c), `"functionResponse"`) {
				gemSeenFuncResp = true
			}
		}
		gemRound++
		w.Header().Set("Content-Type", "application/json")
		if gemRound == 1 {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"candidates": []any{map[string]any{
					"content": map[string]any{
						"role": "model",
						"parts": []any{map[string]any{
							"functionCall": map[string]any{
								"name": "weft_search",
								"args": map[string]any{"q": "Nebula"},
							},
						}},
					},
				}},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"candidates": []any{map[string]any{
				"content": map[string]any{
					"role":  "model",
					"parts": []any{map[string]any{"text": "Gemini searched the vault and found Codename Nebula Research."}},
				},
			}},
		})
	}))
	defer mockGem.Close()

	srv2 := httpapi.NewServer(core, httpapi.Options{
		DataDir: dir, APIToken: tok, VaultService: vaultSvc, AgentHTTPClient: mockGem.Client(),
	})
	rec = doJSONReq(t, srv2, http.MethodPost, "/api/v1/agent/providers", tok, map[string]any{
		"name": "Mock Gemini", "kind": "gemini", "base_url": mockGem.URL + "/v1beta",
		"default_model": "gemini-2.5-mock", "api_key": "AIza-mock", "is_default": true,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create gemini provider = %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv2, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok", "locale": "en",
	})
	var sess2 apitypes.AgentSessionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &sess2)
	rec = doJSONReq(t, srv2, http.MethodPost, "/api/v1/agent/sessions/"+sess2.ID+":prompt", tok, map[string]any{
		"prompt": "Find Nebula across the workspace", "locale": "en",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("gemini prompt = %d: %s", rec.Code, rec.Body.String())
	}
	var gemRes apitypes.AgentPromptResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &gemRes)
	if gemRes.Message == nil || gemRes.Message.ProviderMode != "live_llm_tools" || !gemSeenFuncResp {
		t.Fatalf("expected gemini live_llm_tools with functionResponse, got gemSeenFuncResp=%v msg=%+v", gemSeenFuncResp, gemRes.Message)
	}
}

func TestRound2ProjectToPrototypeUnifiedSearchDiffAndTopics(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"

	// 1. Create a Build PRD Project
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/projects", tok, map[string]any{
		"title": "Creator Studio Launch PRD",
		"stage": "building",
		"markdown_doc": `# Creator Studio Launch PRD

## Hero Overview
- Instant workspace sync
- Local-first visual library

## Pricing & Plans
- Solo plan for indie creators
- Team sync bundle

- [ ] Verify contrast ratio
- [ ] Test interactive screen navigation
`,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create project = %d: %s", rec.Code, rec.Body.String())
	}
	var proj struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &proj)

	// 2. Ask built-in Agent on that Build project to generate an interactive prototype -> verify proposal -> apply!
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok", "locale": "en",
	})
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &sess)

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", tok, map[string]any{
		"prompt": "Generate an interactive prototype from this PRD document",
		"locale": "en",
		"workspace_context": map[string]any{
			"route":      "/build/" + proj.ID,
			"project_id": proj.ID,
		},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("build->prototype prompt = %d: %s", rec.Code, rec.Body.String())
	}
	var pRes apitypes.AgentPromptResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &pRes)
	var synthPropID string
	for _, p := range pRes.Message.Proposals {
		if p.Kind == "project_to_prototype" {
			synthPropID = p.ID
			break
		}
	}
	if synthPropID == "" {
		t.Fatalf("expected project_to_prototype proposal, got %+v", pRes.Message.Proposals)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/runs/"+pRes.RunID+":apply-proposal", tok, map[string]any{
		"proposal_id": synthPropID,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("apply project_to_prototype = %d: %s", rec.Code, rec.Body.String())
	}

	// 3. Unified Search (HTTP + MCP weft_search) finds the newly synthesized prototype!
	searchHTTP := doJSONReq(t, srv, http.MethodGet, "/api/v1/search?q=Creator+Studio&scope=prototypes", tok, nil)
	if searchHTTP.Code != http.StatusOK {
		t.Fatalf("unified search prototypes = %d: %s", searchHTTP.Code, searchHTTP.Body.String())
	}
	var sRes apitypes.UnifiedSearchResponse
	_ = json.Unmarshal(searchHTTP.Body.Bytes(), &sRes)
	if sRes.Counts.Prototypes < 1 || len(sRes.Hits) < 1 || sRes.Hits[0].EntityKind != "prototype" {
		t.Fatalf("expected prototype hit in unified search, got %+v", sRes)
	}
	protoID := sRes.Hits[0].ID

	// 4. Patch screen 1 via MCP and fetch revision diff via HTTP & MCP diff_revisions!
	protoGet := doJSONReq(t, srv, http.MethodGet, "/api/v1/prototypes/"+protoID, tok, nil)
	var proto apitypes.PrototypeDTO
	_ = json.Unmarshal(protoGet.Body.Bytes(), &proto)
	if len(proto.Screens) < 2 {
		t.Fatalf("expected multi-screen prototype from PRD, got %d screens", len(proto.Screens))
	}
	var scrID string
	for _, sc := range proto.Screens {
		if strings.Contains(sc.HTML, "Instant workspace sync") {
			scrID = sc.ID
			break
		}
	}
	if scrID == "" {
		t.Fatalf("expected one of the synthesized screens to contain PRD bullet 'Instant workspace sync'")
	}
	patchMCP := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", tok, map[string]any{
		"jsonrpc": "2.0", "id": 10, "method": "tools/call",
		"params": map[string]any{
			"name": "weft_prototype_manage",
			"arguments": map[string]any{
				"action":       "edit",
				"prototype_id": protoID,
				"screen_id":    scrID,
				"edits":        []map[string]any{{"old_text": "Instant workspace sync", "new_text": "Zero-latency live workspace sync"}},
			},
		},
	})
	if patchMCP.Code != http.StatusOK || strings.Contains(patchMCP.Body.String(), `"isError":true`) {
		t.Fatalf("patch_screen_html failed: %d %s", patchMCP.Code, patchMCP.Body.String())
	}
	diffHTTP := doJSONReq(t, srv, http.MethodGet, "/api/v1/prototypes/"+protoID+"/screens/"+scrID+"/diff", tok, nil)
	if diffHTTP.Code != http.StatusOK {
		t.Fatalf("screen diff HTTP = %d: %s", diffHTTP.Code, diffHTTP.Body.String())
	}
	var diffDTO apitypes.ScreenRevisionDiffResponse
	_ = json.Unmarshal(diffHTTP.Body.Bytes(), &diffDTO)
	if diffDTO.AddedLines < 1 || diffDTO.RemovedLines < 1 || len(diffDTO.Lines) == 0 {
		t.Fatalf("expected added/removed lines in revision diff, got %+v", diffDTO)
	}

	diffMCP := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", tok, map[string]any{
		"jsonrpc": "2.0", "id": 11, "method": "tools/call",
		"params": map[string]any{
			"name": "weft_prototype_manage",
			"arguments": map[string]any{
				"action": "diff_revisions", "prototype_id": protoID, "screen_id": scrID,
			},
		},
	})
	if diffMCP.Code != http.StatusOK || !strings.Contains(diffMCP.Body.String(), "Zero-latency live workspace sync") {
		t.Fatalf("expected MCP diff_revisions to contain patched line, got %s", diffMCP.Body.String())
	}

	// 5. MCP weft_topic_manage create + add_module + list_digests + weft_search
	topCreate := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", tok, map[string]any{
		"jsonrpc": "2.0", "id": 12, "method": "tools/call",
		"params": map[string]any{
			"name":      "weft_topic_manage",
			"arguments": map[string]any{"action": "create", "title": "Spatial Canvas Benchmarks", "summary": "Comparing 60fps interaction patterns"},
		},
	})
	if topCreate.Code != http.StatusOK || strings.Contains(topCreate.Body.String(), `"isError":true`) {
		t.Fatalf("weft_topic_manage create failed: %s", topCreate.Body.String())
	}
	var rpcWrap struct {
		Result struct {
			Content []struct{ Text string } `json:"content"`
		} `json:"result"`
	}
	_ = json.Unmarshal(topCreate.Body.Bytes(), &rpcWrap)
	var createdTopic struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal([]byte(rpcWrap.Result.Content[0].Text), &createdTopic)
	modAdd := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", tok, map[string]any{
		"jsonrpc": "2.0", "id": 13, "method": "tools/call",
		"params": map[string]any{
			"name": "weft_topic_manage",
			"arguments": map[string]any{
				"action": "add_module", "topic_id": createdTopic.ID,
				"title": "Viewport Culling Notes", "content_md": "Only render visible nodes.",
			},
		},
	})
	if modAdd.Code != http.StatusOK || !strings.Contains(modAdd.Body.String(), "Viewport Culling Notes") {
		t.Fatalf("weft_topic_manage add_module failed: %s", modAdd.Body.String())
	}
	searchMCP := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", tok, map[string]any{
		"jsonrpc": "2.0", "id": 14, "method": "tools/call",
		"params": map[string]any{
			"name":      "weft_search",
			"arguments": map[string]any{"q": "Creator Studio", "scope": "all"},
		},
	})
	if searchMCP.Code != http.StatusOK || !strings.Contains(searchMCP.Body.String(), protoID) {
		t.Fatalf("expected MCP weft_search to find prototype %s, got %s", protoID, searchMCP.Body.String())
	}
}

func TestAgentBYOKToolLoopReviewGateAndTasteGrounding(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"

	// 1. Seed a TASTE.md rule so buildRichContextPrompt auto-injects personal taste guardrails
	tasteRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/playbook/taste", tok, map[string]any{
		"kind":      "prefer",
		"title":     "Swiss Warm Paper Discipline",
		"rule_text": "Prefer warm off-white surfaces and strict 4.5:1 text contrast.",
	})
	if tasteRec.Code != http.StatusCreated && tasteRec.Code != http.StatusOK {
		t.Fatalf("seed taste rule = %d: %s", tasteRec.Code, tasteRec.Body.String())
	}

	// 2. Mock OpenAI-compatible provider that invokes a mutating tool (weft_task_manage:create)
	round := 0
	var seenTasteInPrompt bool
	var seenQueuedNotice bool
	mockLLM := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		round++
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		rawBody, _ := json.Marshal(body)
		if strings.Contains(string(rawBody), "Swiss Warm Paper Discipline") {
			seenTasteInPrompt = true
		}
		if strings.Contains(string(rawBody), "queued_for_approval") {
			seenQueuedNotice = true
		}
		w.Header().Set("Content-Type", "application/json")
		if round == 1 {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []map[string]any{{
					"message": map[string]any{
						"role":    "assistant",
						"content": "",
						"tool_calls": []map[string]any{{
							"id":   "call_1",
							"type": "function",
							"function": map[string]any{
								"name":      "weft_task_manage",
								"arguments": `{"action":"create","title":"Review-gated task from LLM","priority":"high"}`,
							},
						}},
					},
				}},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []map[string]any{{
				"message": map[string]any{
					"role":    "assistant",
					"content": "Queued the proposed task for your review.",
				},
			}},
		})
	}))
	defer mockLLM.Close()

	// 3. Register mock provider as default
	provRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers", tok, map[string]any{
		"name":          "Mock Local OpenAI",
		"kind":          "openai_compatible",
		"base_url":      mockLLM.URL,
		"default_model": "mock-gpt",
		"is_default":    true,
	})
	if provRec.Code != http.StatusCreated && provRec.Code != http.StatusOK {
		t.Fatalf("create provider = %d: %s", provRec.Code, provRec.Body.String())
	}

	// 3b. Switch built-in weft-byok to confirm_all sandbox_mode to enforce Approve-Before-Apply review gate
	patchAgentRec := doJSONReq(t, srv, http.MethodPatch, "/api/v1/acp/agents/weft-byok", tok, map[string]any{
		"sandbox_mode": "confirm_all",
	})
	if patchAgentRec.Code != http.StatusOK {
		t.Fatalf("patch weft-byok sandbox_mode = %d: %s", patchAgentRec.Code, patchAgentRec.Body.String())
	}

	// 4. Create session and run prompt -> verify write was intercepted into an Approve-Before-Apply proposal
	sessRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok",
		"locale":     "en",
	})
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(sessRec.Body.Bytes(), &sess)

	promptRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", tok, map[string]any{
		"prompt": "Create a follow-up task for polishing contrast",
		"locale": "en",
	})
	if promptRec.Code != http.StatusOK {
		t.Fatalf("prompt = %d: %s", promptRec.Code, promptRec.Body.String())
	}
	var promptRes apitypes.AgentPromptResponse
	_ = json.Unmarshal(promptRec.Body.Bytes(), &promptRes)

	if !seenTasteInPrompt {
		t.Fatalf("expected TASTE.md rule to be auto-injected into BYOK agent prompt")
	}
	if !seenQueuedNotice {
		t.Fatalf("expected review gate to intercept weft_task_manage:create with queued_for_approval")
	}
	// Verify task was NOT silently written to SQLite!
	tasksRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/tasks", tok, nil)
	if strings.Contains(tasksRec.Body.String(), "Review-gated task from LLM") {
		t.Fatalf("mutating tool bypassed Approve-Before-Apply review gate and wrote directly to SQLite!")
	}
	// Verify reviewable task_create proposal was attached to the assistant message
	foundProposal := false
	for _, p := range promptRes.Message.Proposals {
		if p.Kind == "task_create" && strings.Contains(p.Title, "Review-gated task from LLM") && !p.Applied {
			foundProposal = true
			break
		}
	}
	if !foundProposal {
		t.Fatalf("expected intercepted task_create proposal on message, got %+v", promptRes.Message.Proposals)
	}
}

func TestAgentBYOKToolLoopTrueSSEStreaming(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"

	round := 0
	mockSSE := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		round++
		w.Header().Set("Content-Type", "text/event-stream")
		flusher, _ := w.(http.Flusher)
		writeEvent := func(data string) {
			_, _ = w.Write([]byte("data: " + data + "\n\n"))
			if flusher != nil {
				flusher.Flush()
			}
		}
		if round == 1 {
			writeEvent(`{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_sse_1","type":"function","function":{"name":"weft_","arguments":""}}]}}]}`)
			writeEvent(`{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"insights","arguments":"{}"}}]}}]}`)
			writeEvent(`[DONE]`)
			return
		}
		writeEvent(`{"choices":[{"delta":{"content":"Streamed "}}]}`)
		writeEvent(`{"choices":[{"delta":{"content":"workspace "}}]}`)
		writeEvent(`{"choices":[{"delta":{"content":"insight ready."}}]}`)
		writeEvent(`[DONE]`)
	}))
	defer mockSSE.Close()

	doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers", tok, map[string]any{
		"name":          "Mock SSE OpenAI",
		"kind":          "openai_compatible",
		"base_url":      mockSSE.URL,
		"default_model": "mock-sse-gpt",
		"is_default":    true,
	})
	sessRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok",
		"locale":     "en",
	})
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(sessRec.Body.Bytes(), &sess)

	promptRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", tok, map[string]any{
		"prompt": "Summarize workspace insights",
		"locale": "en",
	})
	if promptRec.Code != http.StatusOK {
		t.Fatalf("sse prompt = %d: %s", promptRec.Code, promptRec.Body.String())
	}
	var res apitypes.AgentPromptResponse
	_ = json.Unmarshal(promptRec.Body.Bytes(), &res)
	if res.Message == nil || res.Message.ContentMarkdown != "Streamed workspace insight ready." {
		t.Fatalf("expected assembled SSE reply, got %+v", res.Message)
	}
	if len(res.Message.ToolCalls) != 1 || res.Message.ToolCalls[0].Tool != "weft_insights" {
		t.Fatalf("expected streamed tool_call weft_insights, got %+v", res.Message.ToolCalls)
	}
}

func TestAgentAnthropicAndGeminiTrueSSEStreaming(t *testing.T) {
	tok := "test-token"

	// 1. Anthropic SSE: streamed input_json_delta tool_use + streamed text_delta reply
	anthRound := 0
	mockAnth := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		anthRound++
		w.Header().Set("Content-Type", "text/event-stream")
		flusher, _ := w.(http.Flusher)
		writeEvent := func(ev, data string) {
			_, _ = w.Write([]byte("event: " + ev + "\ndata: " + data + "\n\n"))
			if flusher != nil {
				flusher.Flush()
			}
		}
		if anthRound == 1 {
			writeEvent("content_block_start", `{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_sse_1","name":"weft_search","input":{}}}`)
			writeEvent("content_block_delta", `{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"q\":\"SSE\"}"}}`)
			writeEvent("message_stop", `{"type":"message_stop"}`)
			return
		}
		writeEvent("content_block_start", `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`)
		writeEvent("content_block_delta", `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Anthropic "}}`)
		writeEvent("content_block_delta", `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"streamed reply."}}`)
		writeEvent("message_stop", `{"type":"message_stop"}`)
	}))
	defer mockAnth.Close()

	srv1, _ := newTestServer(t)
	doJSONReq(t, srv1, http.MethodPost, "/api/v1/agent/providers", tok, map[string]any{
		"name": "Mock Anthropic SSE", "kind": "anthropic", "base_url": mockAnth.URL + "/v1",
		"default_model": "claude-mock-sse", "api_key": "sk-ant-sse", "is_default": true,
	})
	sess1Rec := doJSONReq(t, srv1, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok", "locale": "en",
	})
	var sess1 apitypes.AgentSessionDTO
	_ = json.Unmarshal(sess1Rec.Body.Bytes(), &sess1)
	p1 := doJSONReq(t, srv1, http.MethodPost, "/api/v1/agent/sessions/"+sess1.ID+":prompt", tok, map[string]any{
		"prompt": "Search SSE", "locale": "en",
	})
	if p1.Code != http.StatusOK {
		t.Fatalf("anthropic sse prompt = %d: %s", p1.Code, p1.Body.String())
	}
	var res1 apitypes.AgentPromptResponse
	_ = json.Unmarshal(p1.Body.Bytes(), &res1)
	if res1.Message == nil || res1.Message.ContentMarkdown != "Anthropic streamed reply." {
		t.Fatalf("expected assembled Anthropic SSE reply, got %+v", res1.Message)
	}
	if len(res1.Message.ToolCalls) != 1 || res1.Message.ToolCalls[0].Tool != "weft_search" {
		t.Fatalf("expected Anthropic streamed tool_use weft_search, got %+v", res1.Message.ToolCalls)
	}

	// 2. Gemini SSE: streamGenerateContent?alt=sse with functionCall + chunked text
	gemRound := 0
	mockGem := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gemRound++
		w.Header().Set("Content-Type", "text/event-stream")
		flusher, _ := w.(http.Flusher)
		writeData := func(data string) {
			_, _ = w.Write([]byte("data: " + data + "\n\n"))
			if flusher != nil {
				flusher.Flush()
			}
		}
		if gemRound == 1 {
			writeData(`{"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"weft_insights","args":{}}}]}}]}`)
			return
		}
		writeData(`{"candidates":[{"content":{"role":"model","parts":[{"text":"Gemini "}]}}]}`)
		writeData(`{"candidates":[{"content":{"role":"model","parts":[{"text":"SSE complete."}]}}]}`)
	}))
	defer mockGem.Close()

	srv2, _ := newTestServer(t)
	doJSONReq(t, srv2, http.MethodPost, "/api/v1/agent/providers", tok, map[string]any{
		"name": "Mock Gemini SSE", "kind": "gemini", "base_url": mockGem.URL + "/v1beta",
		"default_model": "gemini-2.5-sse", "api_key": "AIza-sse", "is_default": true,
	})
	sess2Rec := doJSONReq(t, srv2, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok", "locale": "en",
	})
	var sess2 apitypes.AgentSessionDTO
	_ = json.Unmarshal(sess2Rec.Body.Bytes(), &sess2)
	p2 := doJSONReq(t, srv2, http.MethodPost, "/api/v1/agent/sessions/"+sess2.ID+":prompt", tok, map[string]any{
		"prompt": "Check insights", "locale": "en",
	})
	if p2.Code != http.StatusOK {
		t.Fatalf("gemini sse prompt = %d: %s", p2.Code, p2.Body.String())
	}
	var res2 apitypes.AgentPromptResponse
	_ = json.Unmarshal(p2.Body.Bytes(), &res2)
	if res2.Message == nil || res2.Message.ContentMarkdown != "Gemini SSE complete." {
		t.Fatalf("expected assembled Gemini SSE reply, got %+v", res2.Message)
	}
	if len(res2.Message.ToolCalls) != 1 || res2.Message.ToolCalls[0].Tool != "weft_insights" {
		t.Fatalf("expected Gemini streamed functionCall weft_insights, got %+v", res2.Message.ToolCalls)
	}
}

type sseFrame struct {
	Event string
	Data  map[string]any
}

func readSSEFrames(t *testing.T, body io.Reader) []sseFrame {
	t.Helper()
	var frames []sseFrame
	sc := bufio.NewScanner(body)
	sc.Buffer(make([]byte, 0, 64*1024), 1<<20)
	curEvent := ""
	var dataLines []string
	flush := func() {
		if len(dataLines) == 0 {
			curEvent = ""
			return
		}
		raw := strings.Join(dataLines, "\n")
		var m map[string]any
		_ = json.Unmarshal([]byte(raw), &m)
		frames = append(frames, sseFrame{Event: curEvent, Data: m})
		curEvent = ""
		dataLines = nil
	}
	for sc.Scan() {
		line := sc.Text()
		if line == "" {
			flush()
			continue
		}
		if strings.HasPrefix(line, "event:") {
			curEvent = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
		} else if strings.HasPrefix(line, "data:") {
			dataLines = append(dataLines, strings.TrimSpace(strings.TrimPrefix(line, "data:")))
		}
	}
	flush()
	return frames
}

func TestAgentMessagesSSEOfflineNativeToolsAndStatusRecovery(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"
	ts := httptest.NewServer(srv)
	defer ts.Close()

	// Seed a Build project so we can test real offline Build doc editing + revision saving.
	projRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/projects", tok, map[string]any{
		"title":        "Launch Blueprint",
		"stage":        "building",
		"markdown_doc": "# Launch Blueprint\n\n## Goals\n- Ship real telemetry\n",
	})
	if projRec.Code != http.StatusCreated {
		t.Fatalf("create project = %d: %s", projRec.Code, projRec.Body.String())
	}
	var proj struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(projRec.Body.Bytes(), &proj)

	sessRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok",
		"locale":     "en",
	})
	if sessRec.Code != http.StatusCreated {
		t.Fatalf("create session = %d: %s", sessRec.Code, sessRec.Body.String())
	}
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(sessRec.Body.Bytes(), &sess)

	postSSE := func(payload map[string]any) []sseFrame {
		t.Helper()
		raw, _ := json.Marshal(payload)
		req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, ts.URL+"/api/v1/agent/sessions/"+sess.ID+"/messages", bytes.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "text/event-stream")
		req.Header.Set("X-Weft-Token", tok)
		resp, err := ts.Client().Do(req)
		if err != nil {
			t.Fatalf("POST /messages SSE: %v", err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK || !strings.Contains(resp.Header.Get("Content-Type"), "text/event-stream") {
			b, _ := io.ReadAll(resp.Body)
			t.Fatalf("POST /messages SSE = %d (%s): %s", resp.StatusCode, resp.Header.Get("Content-Type"), string(b))
		}
		return readSSEFrames(t, resp.Body)
	}

	// 1. Offline task creation over real SSE -> emits phase, tool_start, tool_result, artifact, text, done + creates real SQLite task!
	frames := postSSE(map[string]any{"prompt": "Create task Ship live telemetry", "locale": "en"})
	var sawPhases = map[string]bool{}
	var sawToolStart, sawToolResult, sawTaskArtifact, sawText, sawDone bool
	for _, f := range frames {
		switch f.Event {
		case "phase":
			if ph, _ := f.Data["phase"].(string); ph != "" {
				sawPhases[ph] = true
			}
		case "tool_start":
			if f.Data["tool_name"] == "weft_task_manage" {
				sawToolStart = true
			}
		case "tool_result":
			if f.Data["tool_name"] == "weft_task_manage" && f.Data["status"] == "ok" {
				sawToolResult = true
			}
		case "artifact":
			if art, ok := f.Data["artifact"].(map[string]any); ok && art["kind"] == "task" && art["action"] == "created" {
				sawTaskArtifact = true
			}
		case "text":
			sawText = true
		case "done":
			sawDone = true
		}
	}
	if !sawPhases["context"] || !sawPhases["thinking"] || !sawPhases["tools"] || !sawPhases["synthesizing"] {
		t.Fatalf("expected all 4 live phases over SSE, got %+v", sawPhases)
	}
	if !sawToolStart || !sawToolResult || !sawTaskArtifact || !sawText || !sawDone {
		t.Fatalf("missing SSE events: tool_start=%v tool_result=%v artifact=%v text=%v done=%v", sawToolStart, sawToolResult, sawTaskArtifact, sawText, sawDone)
	}
	tasksRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/tasks", tok, nil)
	if !strings.Contains(tasksRec.Body.String(), "Ship live telemetry") {
		t.Fatalf("expected real task created in SQLite, got: %s", tasksRec.Body.String())
	}

	statusRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/sessions/"+sess.ID+"/status", tok, nil)
	if statusRec.Code != http.StatusOK {
		t.Fatalf("GET /status = %d: %s", statusRec.Code, statusRec.Body.String())
	}
	var stDTO apitypes.AgentSessionStatusResponse
	_ = json.Unmarshal(statusRec.Body.Bytes(), &stDTO)
	if stDTO.Active || stDTO.Phase != "done" || len(stDTO.Artifacts) == 0 || stDTO.Artifacts[0].Kind != "task" {
		t.Fatalf("unexpected /status after task creation: %+v", stDTO)
	}

	// 2. Offline folder creation -> real collection persisted + folder artifact returned on /status
	postSSE(map[string]any{"prompt": "Create folder Brand Moodboard", "locale": "en"})
	colsRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/collections", tok, nil)
	if !strings.Contains(colsRec.Body.String(), "Brand Moodboard") {
		t.Fatalf("expected real folder persisted, got: %s", colsRec.Body.String())
	}
	statusRec = doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/sessions/"+sess.ID+"/status", tok, nil)
	_ = json.Unmarshal(statusRec.Body.Bytes(), &stDTO)
	if len(stDTO.Artifacts) == 0 || stDTO.Artifacts[0].Kind != "folder" {
		t.Fatalf("expected folder artifact on /status, got: %+v", stDTO.Artifacts)
	}

	// 3. Offline Build doc edit -> appends section to real project + saves revision + project artifact
	postSSE(map[string]any{
		"prompt":            "Edit doc: Launch verification checklist complete",
		"locale":            "en",
		"workspace_context": map[string]any{"route": "/build/" + proj.ID, "project_id": proj.ID},
	})
	projGet := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects/"+proj.ID, tok, nil)
	if !strings.Contains(projGet.Body.String(), "Launch verification checklist complete") {
		t.Fatalf("expected Build doc updated in SQLite, got: %s", projGet.Body.String())
	}
	statusRec = doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/sessions/"+sess.ID+"/status", tok, nil)
	_ = json.Unmarshal(statusRec.Body.Bytes(), &stDTO)
	hasProjArtifact := false
	for _, a := range stDTO.Artifacts {
		if a.Kind == "project" && a.ID == proj.ID && a.Action == "updated" {
			hasProjArtifact = true
		}
	}
	if !hasProjArtifact {
		t.Fatalf("expected updated project artifact on /status, got: %+v", stDTO.Artifacts)
	}

	// 4. Offline unified search -> executes real weft_search tool
	searchFrames := postSSE(map[string]any{"prompt": "Search Launch Blueprint", "locale": "en"})
	sawSearchTool := false
	for _, f := range searchFrames {
		if f.Event == "tool_result" && f.Data["tool_name"] == "weft_search" && f.Data["status"] == "ok" {
			sawSearchTool = true
		}
	}
	if !sawSearchTool {
		t.Fatalf("expected weft_search tool_result in offline search SSE")
	}

	// 5. Offline standalone prototype creation -> creates real prototype + prototype artifact
	sessProtoRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok",
		"locale":     "en",
	})
	var sessProto apitypes.AgentSessionDTO
	_ = json.Unmarshal(sessProtoRec.Body.Bytes(), &sessProto)
	protoPromptRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sessProto.ID+"/messages", tok, map[string]any{
		"prompt": "Create prototype Pricing Sandbox",
		"locale": "en",
	})
	if protoPromptRec.Code != http.StatusOK {
		t.Fatalf("create prototype message = %d: %s", protoPromptRec.Code, protoPromptRec.Body.String())
	}
	protosRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/prototypes", tok, nil)
	if !strings.Contains(protosRec.Body.String(), "Pricing Sandbox") {
		t.Fatalf("expected real prototype created, got: %s", protosRec.Body.String())
	}
	protoStatusRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/sessions/"+sessProto.ID+"/status", tok, nil)
	var protoSt apitypes.AgentSessionStatusResponse
	_ = json.Unmarshal(protoStatusRec.Body.Bytes(), &protoSt)
	if len(protoSt.Artifacts) == 0 || protoSt.Artifacts[0].Kind != "prototype" {
		t.Fatalf("expected prototype artifact on /status, got %+v", protoSt)
	}
}

func TestAgentSessionRealHTTPCancellationInterruptsStream(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	hub := events.NewHub(128)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })

	llmCancelled := make(chan struct{}, 1)
	mockSlowLLM := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		flusher, _ := w.(http.Flusher)
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"Streaming partial...\"}}]}\n\n")
		if flusher != nil {
			flusher.Flush()
		}
		<-r.Context().Done()
		select {
		case llmCancelled <- struct{}{}:
		default:
		}
	}))
	defer mockSlowLLM.Close()

	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	tok := "test-token"
	srv := httpapi.NewServer(core, httpapi.Options{
		DataDir:         dir,
		APIToken:        tok,
		VaultService:    vaultSvc,
		AgentHTTPClient: mockSlowLLM.Client(),
	})
	t.Cleanup(func() { srv.Close() })

	ts := httptest.NewServer(srv)
	defer ts.Close()

	doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers", tok, map[string]any{
		"name": "Slow Mock", "kind": "openai_compatible", "base_url": mockSlowLLM.URL + "/v1",
		"default_model": "slow-model", "is_default": true,
	})
	sessRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", tok, map[string]any{
		"agent_slug": "weft-byok", "locale": "en",
	})
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(sessRec.Body.Bytes(), &sess)

	reqBody, _ := json.Marshal(map[string]any{"prompt": "Draft a long report", "locale": "en"})
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, ts.URL+"/api/v1/agent/sessions/"+sess.ID+"/messages", bytes.NewReader(reqBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("X-Weft-Token", tok)
	resp, err := ts.Client().Do(req)
	if err != nil {
		t.Fatalf("open SSE stream: %v", err)
	}
	defer resp.Body.Close()

	// Read frames until the first text chunk arrives, then inspect live /status and POST /cancel.
	sc := bufio.NewScanner(resp.Body)
	curEvent := ""
	sawCancelled := false
	triggeredCancel := false
	var cancelRes apitypes.CancelAgentSessionResponse
	for sc.Scan() {
		line := sc.Text()
		if strings.HasPrefix(line, "event:") {
			curEvent = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
			continue
		}
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		if curEvent == "text" && !triggeredCancel {
			triggeredCancel = true
			// Confirm live status is active and synthesizing
			stRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/sessions/"+sess.ID+"/status", tok, nil)
			var liveSt apitypes.AgentSessionStatusResponse
			_ = json.Unmarshal(stRec.Body.Bytes(), &liveSt)
			if !liveSt.Active || liveSt.Phase != "synthesizing" || liveSt.RunID == "" {
				t.Fatalf("expected active synthesizing status before cancel, got %+v", liveSt)
			}
			cRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+"/cancel", tok, map[string]any{})
			if cRec.Code != http.StatusOK {
				t.Fatalf("POST /cancel = %d: %s", cRec.Code, cRec.Body.String())
			}
			_ = json.Unmarshal(cRec.Body.Bytes(), &cancelRes)
		}
		if curEvent == "cancelled" {
			sawCancelled = true
			break
		}
	}

	if !triggeredCancel || !cancelRes.Cancelled || cancelRes.SessionID != sess.ID || cancelRes.RunID == "" {
		t.Fatalf("expected real cancel response, got triggered=%v res=%+v", triggeredCancel, cancelRes)
	}
	if !sawCancelled {
		t.Fatal("expected SSE stream to emit event: cancelled")
	}

	select {
	case <-llmCancelled:
	case <-time.After(2 * time.Second):
		t.Fatal("mock upstream LLM request context was not cancelled")
	}

	// Verify /status settled to cancelled and second /cancel reports cancelled=false
	afterRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/sessions/"+sess.ID+"/status", tok, nil)
	var afterSt apitypes.AgentSessionStatusResponse
	_ = json.Unmarshal(afterRec.Body.Bytes(), &afterSt)
	if afterSt.Active || afterSt.Phase != "cancelled" || afterSt.Status != "cancelled" {
		t.Fatalf("expected settled cancelled status, got %+v", afterSt)
	}

	idleCancelRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+"/cancel", tok, map[string]any{})
	var idleCancel apitypes.CancelAgentSessionResponse
	_ = json.Unmarshal(idleCancelRec.Body.Bytes(), &idleCancel)
	if idleCancel.Cancelled {
		t.Fatalf("expected idle cancel to return cancelled=false, got %+v", idleCancel)
	}
}
