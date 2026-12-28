package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestM13StarterCanvasSearchResearchAndRemoteACPHTTP(t *testing.T) {
	t.Setenv("WEFT_ENTITLEMENT_MODE", "soft")
	srv, vaultSvc := newTestServer(t)

	// 1. Seed zh-CN starter workspace -> verifies spatial canvas + sample research watch & digest
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=zh-CN", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("starter:seed -> %d: %s", rec.Code, rec.Body.String())
	}
	var seedResp struct {
		Seeded              bool `json:"seeded"`
		CanvasNodeCount     int  `json:"canvas_node_count"`
		CanvasEdgeCount     int  `json:"canvas_edge_count"`
		ResearchWatchCount  int  `json:"research_watch_count"`
		ResearchDigestCount int  `json:"research_digest_count"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &seedResp)
	if !seedResp.Seeded || seedResp.CanvasNodeCount < 8 || seedResp.CanvasEdgeCount < 4 || seedResp.ResearchWatchCount < 1 || seedResp.ResearchDigestCount < 1 {
		t.Fatalf("unexpected M13 starter seed counts: %+v (%s)", seedResp, rec.Body.String())
	}

	// 2. Unified Cross-Entity Search (`GET /api/v1/search?q=瑞士`)
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/search?q=%E7%91%9E%E5%A3%AB", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/search -> %d: %s", rec.Code, rec.Body.String())
	}
	var searchResp apitypes.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &searchResp)
	if searchResp.Total == 0 || len(searchResp.Hits) == 0 {
		t.Fatalf("expected cross-entity search hits for 瑞士, got %+v", searchResp)
	}
	if searchResp.Counts.Assets == 0 || searchResp.Counts.Topics == 0 || searchResp.Counts.Digests == 0 {
		t.Fatalf("expected hits across assets/topics/digests, got counts=%+v", searchResp.Counts)
	}
	// Narrow scope to digests -> counts still reflect all scopes while hits contain only digests
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/search?q=%E7%91%9E%E5%A3%AB&scope=digests", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/search?scope=digests -> %d", rec.Code)
	}
	var digestSearch apitypes.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &digestSearch)
	if len(digestSearch.Hits) == 0 || digestSearch.Hits[0].EntityKind != "digest" || digestSearch.Counts.Assets == 0 {
		t.Fatalf("unexpected digest-scoped search: %+v", digestSearch)
	}

	// 3. Spatial Canvas Boards, Nodes, Batch Layout & Edges
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/canvas/boards", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/canvas/boards -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/canvas/boards/default", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/canvas/boards/default -> %d: %s", rec.Code, rec.Body.String())
	}
	var board apitypes.CanvasBoardResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &board)
	if board.BoardID != "default" || len(board.Nodes) < 8 || len(board.Edges) < 4 {
		t.Fatalf("expected seeded default board with >=8 nodes and >=4 edges, got %d nodes / %d edges", len(board.Nodes), len(board.Edges))
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/nodes", "test-token", apitypes.CreateCanvasNodeRequest{
		BoardID: "default", Kind: "note", Title: "Sticky Note", BodyMD: "Check margins", X: 200, Y: 220,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/canvas/nodes -> %d: %s", rec.Code, rec.Body.String())
	}
	var createdNode apitypes.CanvasNodeDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &createdNode)

	nx, ny := 450.0, 510.0
	nz := 9
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/nodes:batch-layout", "test-token", apitypes.BatchCanvasLayoutRequest{
		BoardID: "default",
		Items:   []apitypes.BatchCanvasLayoutItem{{ID: createdNode.ID, X: &nx, Y: &ny, ZIndex: &nz}},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/canvas/nodes:batch-layout -> %d: %s", rec.Code, rec.Body.String())
	}
	var layoutResp apitypes.BatchCanvasLayoutResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &layoutResp)
	if layoutResp.Updated != 1 || len(layoutResp.Nodes) != 1 || layoutResp.Nodes[0].X != 450.0 {
		t.Fatalf("unexpected batch-layout response: %+v", layoutResp)
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/edges", "test-token", apitypes.CreateCanvasEdgeRequest{
		BoardID: "default", SourceNodeID: board.Nodes[0].ID, TargetNodeID: createdNode.ID, Label: "inspires", Style: "dashed",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/canvas/edges -> %d: %s", rec.Code, rec.Body.String())
	}
	var createdEdge apitypes.CanvasEdgeDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &createdEdge)

	rec = doJSONReq(t, srv, http.MethodDelete, "/api/v1/canvas/edges/"+createdEdge.ID, "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/canvas/edges -> %d", rec.Code)
	}
	rec = doJSONReq(t, srv, http.MethodDelete, "/api/v1/canvas/nodes/"+createdNode.ID, "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/canvas/nodes -> %d", rec.Code)
	}

	// 4. Autonomous Research Watches & Digests
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/research/watches", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/research/watches -> %d: %s", rec.Code, rec.Body.String())
	}
	var watchList apitypes.ListResearchWatchesResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &watchList)
	if len(watchList.Watches) < 1 || watchList.Watches[0].Name != "瑞士排版趋势监测" {
		t.Fatalf("expected seeded zh-CN research watch, got %+v", watchList)
	}

	// Create manual watch with no URLs -> :run produces clean offline_digest immediately
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/research/watches", "test-token", apitypes.CreateResearchWatchRequest{
		TargetKind: "topic", TargetID: watchList.Watches[0].TargetID, Name: "Manual Audit Watch",
		Keywords: []string{"swiss", "grid"}, Prompt: "Summarize weekly notes", Schedule: "manual",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/research/watches -> %d: %s", rec.Code, rec.Body.String())
	}
	var customWatch apitypes.ResearchWatchDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &customWatch)

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/research/watches/"+customWatch.ID+":run", "test-token", apitypes.RunResearchWatchRequest{Force: true})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/research/watches/{id}:run -> %d: %s", rec.Code, rec.Body.String())
	}
	var runResp apitypes.RunResearchWatchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &runResp)
	if runResp.Digest.ID == "" || runResp.Watch.UnreadCount != 1 {
		t.Fatalf("unexpected watch run response: %+v", runResp)
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/research/digests/"+runResp.Digest.ID+":mark-read", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/research/digests/{id}:mark-read -> %d: %s", rec.Code, rec.Body.String())
	}
	var readResp apitypes.MarkResearchDigestReadResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &readResp)
	if readResp.Digest.ReadAt == "" || readResp.Watch == nil || readResp.Watch.UnreadCount != 0 {
		t.Fatalf("expected digest read and watch unread_count=0, got %+v", readResp)
	}

	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/research/digests", "", nil)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"digests"`) {
		t.Fatalf("GET /api/v1/research/digests -> %d: %s", rec.Code, rec.Body.String())
	}

	// 5. Remote ACP (`acp.remote.v1`) Engines, Risk, Scrub Preview, Enroll, Health, Revoke, Zero SQLite Token Leakage
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/acp/remote/engines", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/acp/remote/engines -> %d: %s", rec.Code, rec.Body.String())
	}
	enginesBody := rec.Body.String()
	if !strings.Contains(enginesBody, `"acp.remote.v1"`) || !strings.Contains(enginesBody, `"agy-acp"`) || !strings.Contains(enginesBody, `"local_only_non_route":true`) {
		t.Fatalf("engines response missing locked wire contract fields: %s", enginesBody)
	}
	if strings.Contains(enginesBody, "/U"+"sers/") {
		t.Fatalf("raw host home path leaked in engines response: %s", enginesBody)
	}

	// Risk classify: AGY remote -> R4 agy_reverse_proxy_prohibited
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/remote:classify-risk", "test-token", apitypes.ClassifyRiskRequest{
		EngineID: "agy-acp", Remote: true, ToolName: "shell",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/acp/remote:classify-risk -> %d: %s", rec.Code, rec.Body.String())
	}
	var riskResp apitypes.ClassifyRiskResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &riskResp)
	if riskResp.RiskTier != "R4" || !riskResp.HardBlocked || riskResp.ReasonCode != "agy_reverse_proxy_prohibited" || riskResp.AllowAlwaysAllowed {
		t.Fatalf("unexpected AGY remote risk decision: %+v", riskResp)
	}

	// Scrub preview
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/remote:scrub-preview", "test-token", apitypes.ScrubPreviewRequest{
		Text: "Use AKIAIOSFODNN7EXAMPLE and sk-proj-abcdefghijklmnopqrstuvwxyz1234",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/acp/remote:scrub-preview -> %d: %s", rec.Code, rec.Body.String())
	}
	var scrubResp apitypes.ScrubPreviewResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &scrubResp)
	if scrubResp.Summary.TotalRedactions < 2 || strings.Contains(scrubResp.ScrubbedText, "AKIAIOSFODNN7EXAMPLE") {
		t.Fatalf("unexpected scrub preview: %+v", scrubResp)
	}

	// Enroll remote node -> returns 201 + one-time enr_... + lares-node connect
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/remote/nodes:enroll", "test-token", apitypes.EnrollRemoteACPNodeRequest{
		Name: "Studio Worker", Transport: "wss", AllowedRiskTier: "R2",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/acp/remote/nodes:enroll -> %d: %s", rec.Code, rec.Body.String())
	}
	var enrollResp apitypes.EnrollRemoteACPNodeResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &enrollResp)
	if !strings.HasPrefix(enrollResp.EnrollmentToken, "enr_") || !strings.Contains(enrollResp.ConnectCommand, "lares-node connect") || !enrollResp.Node.HasToken {
		t.Fatalf("unexpected enroll response: %+v", enrollResp)
	}

	// List nodes MUST NOT echo raw enrollment token, and SQLite MUST NOT contain the token anywhere
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/acp/remote/nodes", "", nil)
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), enrollResp.EnrollmentToken) {
		t.Fatalf("enrollment token leaked in GET /api/v1/acp/remote/nodes: %s", rec.Body.String())
	}
	var sqliteMatch int
	_ = vaultSvc.Store().DB().QueryRowContext(context.Background(), `SELECT COUNT(*) FROM remote_acp_nodes WHERE last_error LIKE ? OR endpoint_url LIKE ? OR name LIKE ?`, "%enr_%", "%enr_%", "%enr_%").Scan(&sqliteMatch)
	if sqliteMatch != 0 {
		t.Fatalf("enrollment token must NEVER be persisted in SQLite")
	}

	// Register a live endpoint node, check health, create acp_remote agent, reject agy-acp, revoke (4003), delete
	mockNode := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/health" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true,"protocol":"acp.remote.v1","engines":["codex-acp"]}`))
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer mockNode.Close()

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/remote/nodes", "test-token", apitypes.CreateRemoteACPNodeRequest{
		Name: "Live Worker", EndpointURL: mockNode.URL, Transport: "https_sse", Engines: []string{"codex-acp"}, Token: "tok_live_secret_xyz",
	})
	if rec.Code != http.StatusCreated || strings.Contains(rec.Body.String(), "tok_live_secret_xyz") {
		t.Fatalf("POST /api/v1/acp/remote/nodes -> %d: %s", rec.Code, rec.Body.String())
	}
	var liveNode apitypes.RemoteACPNodeDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &liveNode)
	if !liveNode.HasToken {
		t.Fatalf("expected has_token=true on liveNode")
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/remote/nodes/"+liveNode.ID+":health", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST :health -> %d: %s", rec.Code, rec.Body.String())
	}
	var healthResp apitypes.RemoteACPNodeHealthResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &healthResp)
	if !healthResp.OK || healthResp.State != "online" {
		t.Fatalf("expected online remote node health, got %+v", healthResp)
	}

	// Creating acp_remote agent with agy-acp MUST be rejected
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/agents", "test-token", apitypes.CreateACPAgentRequest{
		Slug: "bad-agy-remote", Name: "Bad AGY", Kind: "acp_remote", RemoteNodeID: liveNode.ID, EngineID: "agy-acp",
	})
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "agy_reverse_proxy_prohibited") {
		t.Fatalf("expected 403 agy_reverse_proxy_prohibited, got %d: %s", rec.Code, rec.Body.String())
	}

	// Revoke returns WSCloseRevoked (4003) and wipes token
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/remote/nodes/"+liveNode.ID+":revoke", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST :revoke -> %d: %s", rec.Code, rec.Body.String())
	}
	var revResp apitypes.RemoteACPNodeRevokeResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &revResp)
	if !revResp.Revoked || revResp.CloseCode != 4003 || revResp.Node.State != "revoked" || revResp.Node.HasToken {
		t.Fatalf("unexpected revoke response: %+v", revResp)
	}

	rec = doJSONReq(t, srv, http.MethodDelete, "/api/v1/acp/remote/nodes/"+liveNode.ID, "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE remote node -> %d", rec.Code)
	}

	// Verify PATCH/DELETE on research watches & PATCH on canvas nodes
	newWatchName := "Updated Audit Watch"
	rec = doJSONReq(t, srv, http.MethodPatch, "/api/v1/research/watches/"+customWatch.ID, "test-token", apitypes.PatchResearchWatchRequest{
		Name: &newWatchName,
	})
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), newWatchName) {
		t.Fatalf("PATCH /api/v1/research/watches/{id} -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodDelete, "/api/v1/research/watches/"+customWatch.ID, "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/research/watches/{id} -> %d", rec.Code)
	}
	newTitle := "Updated Frame Title"
	rec = doJSONReq(t, srv, http.MethodPatch, "/api/v1/canvas/nodes/"+board.Nodes[0].ID, "test-token", apitypes.PatchCanvasNodeRequest{
		Title: &newTitle,
	})
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), newTitle) {
		t.Fatalf("PATCH /api/v1/canvas/nodes/{id} -> %d: %s", rec.Code, rec.Body.String())
	}
}

func TestM13StarterSeedEnglishLocale(t *testing.T) {
	srv, _ := newTestServer(t)
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=en", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("starter:seed en -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/research/watches", "", nil)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "Swiss Editorial Trends Watch") {
		t.Fatalf("expected English sample research watch, got %d: %s", rec.Code, rec.Body.String())
	}
}

// The sample note, the sample watch and the sample digest are about one page, and that page exists: every library with
// the samples opens it once a day and an Agent reads it, so its address must not be one that anybody can register.
func TestStarterSamplesNameOneRealPage(t *testing.T) {
	for locale, want := range map[string]string{
		"zh-CN": "https://zh.wikipedia.org/zh-cn/栅格设计",
		"en":    "https://en.wikipedia.org/wiki/International_Typographic_Style",
	} {
		srv, _ := newTestServer(t)
		get := func(path string, into any) {
			t.Helper()
			rec := doJSONReq(t, srv, http.MethodGet, path, "test-token", nil)
			if err := json.Unmarshal(rec.Body.Bytes(), into); rec.Code != http.StatusOK || err != nil {
				t.Fatalf("GET %s -> %d, %v: %s", path, rec.Code, err, rec.Body.String())
			}
		}
		if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale="+locale, "test-token", nil); rec.Code != http.StatusOK {
			t.Fatalf("starter:seed %s -> %d: %s", locale, rec.Code, rec.Body.String())
		}

		var watches apitypes.ListResearchWatchesResponse
		get("/api/v1/research/watches", &watches)
		if len(watches.Watches) != 1 || !watches.Watches[0].Enabled || len(watches.Watches[0].URLs) != 1 || watches.Watches[0].URLs[0] != want {
			t.Fatalf("%s: sample watch = %+v, want one that is on and reads %s", locale, watches.Watches, want)
		}
		var digests apitypes.ListResearchDigestsResponse
		get("/api/v1/research/digests", &digests)
		if len(digests.Digests) != 1 || len(digests.Digests[0].Sources) != 1 || digests.Digests[0].Sources[0].URL != want {
			t.Fatalf("%s: sample digest = %+v, want its one source to be %s", locale, digests.Digests, want)
		}
		var assets struct {
			Items []apitypes.AssetDTO `json:"items"`
		}
		get("/api/v1/vault/assets?limit=100", &assets)
		sources := []string{}
		for _, a := range assets.Items {
			if a.SourceURL != "" {
				sources = append(sources, a.SourceURL)
			}
		}
		if len(sources) != 1 || sources[0] != want {
			t.Fatalf("%s: the samples come from %q, want the note from %s alone", locale, sources, want)
		}
	}
}
