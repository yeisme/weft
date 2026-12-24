package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestM14CanvasPowerEndpoints(t *testing.T) {
	srv, vaultSvc := newTestServer(t)

	// Seed zh-CN starter workspace (topics, tasks, assets, default canvas board, digest)
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=zh-CN", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("starter:seed -> %d: %s", rec.Code, rec.Body.String())
	}

	// Add 2 standalone loose cards overlapping each other + scramble a node inside a frame
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/nodes", "test-token", apitypes.CreateCanvasNodeRequest{
		BoardID: "default", Kind: "note", Title: "Loose Note Alpha", BodyMD: "Check grid rhythm", X: 10, Y: 10, W: 260, H: 150,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create loose note 1 -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/nodes", "test-token", apitypes.CreateCanvasNodeRequest{
		BoardID: "default", Kind: "note", Title: "Loose Note Beta", BodyMD: "Compare dark contrast", X: 15, Y: 15, W: 260, H: 150,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create loose note 2 -> %d: %s", rec.Code, rec.Body.String())
	}

	// 1. POST /api/v1/canvas/boards/default:auto-layout
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/boards/default:auto-layout", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST :auto-layout -> %d: %s", rec.Code, rec.Body.String())
	}
	var layout1 apitypes.AutoLayoutCanvasBoardResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &layout1); err != nil {
		t.Fatalf("decode auto-layout: %v", err)
	}
	if layout1.BoardID != "default" || layout1.Updated != len(layout1.Nodes) || len(layout1.Nodes) < 10 || len(layout1.Edges) < 4 {
		t.Fatalf("unexpected auto-layout response: board=%s updated=%d nodes=%d edges=%d", layout1.BoardID, layout1.Updated, len(layout1.Nodes), len(layout1.Edges))
	}

	// Assert ZERO overlapping non-frame cards and ZERO overlapping frames
	assertNoOverlappingCardsOrFrames(t, layout1.Nodes)

	// Assert determinism: calling :auto-layout twice yields identical coordinates
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/boards/default:auto-layout", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST :auto-layout (2) -> %d: %s", rec.Code, rec.Body.String())
	}
	var layout2 apitypes.AutoLayoutCanvasBoardResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &layout2)
	posByID := map[string][2]float64{}
	for _, n := range layout1.Nodes {
		posByID[n.ID] = [2]float64{n.X, n.Y}
	}
	for _, n := range layout2.Nodes {
		if prev := posByID[n.ID]; prev[0] != n.X || prev[1] != n.Y {
			t.Fatalf("non-deterministic auto-layout for node %s: (%v) vs (%v, %v)", n.ID, prev, n.X, n.Y)
		}
	}

	// 2. POST /api/v1/canvas/boards/default:export-markdown
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/boards/default:export-markdown", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST :export-markdown -> %d: %s", rec.Code, rec.Body.String())
	}
	var mdResp apitypes.ExportCanvasMarkdownResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &mdResp); err != nil {
		t.Fatalf("decode export-markdown: %v", err)
	}
	if mdResp.BoardID != "default" || mdResp.Title == "" || mdResp.NodeCount != len(layout1.Nodes) {
		t.Fatalf("unexpected export-markdown metadata: %+v", mdResp)
	}
	for _, want := range []string{"# ", "## ", "@[", "](weft://asset/", "> **", "## 关联脉络 / Relations", "->"} {
		if !strings.Contains(mdResp.Markdown, want) {
			t.Fatalf("exported markdown missing %q:\n%s", want, mdResp.Markdown)
		}
	}
	if !strings.Contains(mdResp.Markdown, "- [ ] ") && !strings.Contains(mdResp.Markdown, "- [x] ") {
		t.Fatalf("exported markdown missing task checklist lines:\n%s", mdResp.Markdown)
	}

	// 3. POST /api/v1/canvas/boards/default:export-project
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/boards/default:export-project", "test-token", apitypes.ExportCanvasProjectRequest{
		Title: "画布落地蓝图",
		Stage: "build",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST :export-project -> %d: %s", rec.Code, rec.Body.String())
	}
	var projResp apitypes.ExportCanvasProjectResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &projResp); err != nil {
		t.Fatalf("decode export-project: %v", err)
	}
	if projResp.Project.ID == "" || projResp.Project.Stage != "building" || projResp.LinkedAssetCount < 3 || projResp.Markdown != mdResp.Markdown {
		t.Fatalf("unexpected export-project response: %+v", projResp)
	}
	// Calling again with same title safely generates a unique slug
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/boards/default:export-project", "test-token", apitypes.ExportCanvasProjectRequest{
		Title: "画布落地蓝图",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST :export-project (2nd) -> %d: %s", rec.Code, rec.Body.String())
	}
	var projResp2 apitypes.ExportCanvasProjectResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &projResp2)
	if projResp2.Project.Slug == projResp.Project.Slug {
		t.Fatalf("expected unique slug on second export-project, both got %q", projResp2.Project.Slug)
	}

	// 4. POST /api/v1/canvas/boards/topic:{id}:hydrate-topic (colon-containing boardId + idempotency!)
	topics, err := vaultSvc.Store().ListTopics(context.Background(), "")
	if err != nil || len(topics) == 0 {
		t.Fatalf("expected seeded topics, got %d err=%v", len(topics), err)
	}
	topicBoardID := "topic:" + topics[0].ID
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/boards/"+topicBoardID+":hydrate-topic", "test-token", apitypes.HydrateTopicCanvasRequest{
		TopicID: topics[0].ID,
		Locale:  "zh-CN",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST :hydrate-topic -> %d: %s", rec.Code, rec.Body.String())
	}
	var hyd1 apitypes.HydrateTopicCanvasResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &hyd1); err != nil {
		t.Fatalf("decode hydrate-topic: %v", err)
	}
	if hyd1.BoardID != topicBoardID || hyd1.CreatedCount < 5 || len(hyd1.Nodes) != hyd1.CreatedCount || len(hyd1.Edges) == 0 {
		t.Fatalf("unexpected hydrate-topic response: board=%s created=%d nodes=%d edges=%d", hyd1.BoardID, hyd1.CreatedCount, len(hyd1.Nodes), len(hyd1.Edges))
	}
	assertNoOverlappingCardsOrFrames(t, hyd1.Nodes)

	// Calling :hydrate-topic a second time (including percent-encoded topic%3A... matching browser encodePathSegment) MUST be idempotent (created_count == 0)
	encodedTopicBoard := strings.Replace(topicBoardID, ":", "%3A", 1)
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/boards/"+encodedTopicBoard+":hydrate-topic", "test-token", apitypes.HydrateTopicCanvasRequest{
		TopicID: topics[0].ID,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST :hydrate-topic (idempotent, percent-encoded) -> %d: %s", rec.Code, rec.Body.String())
	}
	var hyd2 apitypes.HydrateTopicCanvasResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &hyd2)
	if hyd2.BoardID != topicBoardID || hyd2.CreatedCount != 0 || len(hyd2.Nodes) != len(hyd1.Nodes) || len(hyd2.Edges) != len(hyd1.Edges) {
		t.Fatalf("expected idempotent hydrate-topic, got board=%s created=%d nodes=%d (want %d)", hyd2.BoardID, hyd2.CreatedCount, len(hyd2.Nodes), len(hyd1.Nodes))
	}

	// Percent-encoded :auto-layout on topic:<id> board
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/canvas/boards/"+encodedTopicBoard+":auto-layout", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST :auto-layout (percent-encoded topic board) -> %d: %s", rec.Code, rec.Body.String())
	}
	var topicLayout apitypes.AutoLayoutCanvasBoardResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &topicLayout); err != nil {
		t.Fatalf("decode topic auto-layout: %v", err)
	}
	if topicLayout.BoardID != topicBoardID || len(topicLayout.Nodes) != len(hyd1.Nodes) {
		t.Fatalf("unexpected topic auto-layout response: board=%s nodes=%d", topicLayout.BoardID, len(topicLayout.Nodes))
	}
}

func assertNoOverlappingCardsOrFrames(t *testing.T, nodes []apitypes.CanvasNodeDTO) {
	t.Helper()
	var frames, cards []apitypes.CanvasNodeDTO
	for _, n := range nodes {
		if n.Kind == "frame" {
			frames = append(frames, n)
		} else {
			cards = append(cards, n)
		}
	}
	checkNoOverlap := func(label string, list []apitypes.CanvasNodeDTO) {
		for i := 0; i < len(list); i++ {
			for j := i + 1; j < len(list); j++ {
				a, b := list[i], list[j]
				overlapX := a.X < b.X+b.W && b.X < a.X+a.W
				overlapY := a.Y < b.Y+b.H && b.Y < a.Y+a.H
				if overlapX && overlapY {
					t.Fatalf("%s overlap detected: %s (%.0f,%.0f %.0fx%.0f) vs %s (%.0f,%.0f %.0fx%.0f)",
						label, a.ID, a.X, a.Y, a.W, a.H, b.ID, b.X, b.Y, b.W, b.H)
				}
			}
		}
	}
	checkNoOverlap("frame", frames)
	checkNoOverlap("card", cards)

	// Verify sibling cards on the same horizontal row have >= 108px horizontal separation
	for i := 0; i < len(cards); i++ {
		for j := i + 1; j < len(cards); j++ {
			a, b := cards[i], cards[j]
			sameRow := a.Y < b.Y+b.H && b.Y < a.Y+a.H
			if !sameRow {
				continue
			}
			var gap float64
			if a.X+a.W <= b.X {
				gap = b.X - (a.X + a.W)
			} else if b.X+b.W <= a.X {
				gap = a.X - (b.X + b.W)
			}
			if gap < 104 { // frames have 48px gap + 28px padding each side = 104px across frames; 108px inside frames
				t.Fatalf("horizontal gap too small (%.0fpx) between %s and %s", gap, a.ID, b.ID)
			}
		}
	}
}

func TestM14SimilarAssetsEndpoint(t *testing.T) {
	srv, vaultSvc := newTestServer(t)
	ctx := context.Background()
	st := vaultSvc.Store()

	makeAsset := func(title, shaChar, mediaKind string, tags []string, palette []string, hash *uint64) domain.Asset {
		t.Helper()
		var dTags []domain.AssetTag
		for _, raw := range tags {
			pt, _ := domain.ParseTag(raw)
			dTags = append(dTags, pt)
		}
		a, err := st.CreateAsset(ctx, domain.Asset{
			Title:      title,
			Stage:      domain.StageSpark,
			SourceType: domain.SourceLocal,
			Rights:     domain.RightsInternal,
			Tags:       dTags,
		}, domain.BlobMeta{
			SHA256:    strings.Repeat(shaChar, 64),
			Size:      512,
			MIME:      map[string]string{"image": "image/png", "document": "text/plain"}[mediaKind],
			MediaKind: mediaKind,
			Palette:   palette,
			PHash:     hash,
			CreatedAt: time.Now().UTC(),
		})
		if err != nil {
			t.Fatalf("create asset %s: %v", title, err)
		}
		if hash != nil {
			_ = phash.PersistBlobPHash(ctx, st, a.BlobSHA256, *hash)
		}
		srv.Index().SyncAssetFromStore(ctx, st, a.ID)
		return a
	}

	hTarget := uint64(0xAAAAAAAAAAAAAAAA)
	hNear := uint64(0xAAAAAAAAAAAAAAAB) // Hamming distance 1 -> visual_phash
	hFar := uint64(0x5555555555555555)  // Hamming distance 64 -> 0 phash similarity

	target := makeAsset("Target Poster", "1", "image", []string{"swiss", "grid", "paper"}, []string{"#F5F2EB", "#1A1A1A"}, &hTarget)
	nearVisual := makeAsset("Near Visual Poster", "2", "image", []string{"swiss"}, []string{"#F4F1EA"}, &hNear)
	tagTwin := makeAsset("Tag Twin Snippet", "3", "document", []string{"swiss", "grid", "paper"}, nil, nil)
	paletteMate := makeAsset("Same Palette Photo", "4", "image", []string{"nature"}, []string{"#F5F2EB"}, &hFar)

	rec := doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets/"+target.ID+"/similar?limit=8", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /similar -> %d: %s", rec.Code, rec.Body.String())
	}
	var sim apitypes.SimilarAssetsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &sim); err != nil {
		t.Fatalf("decode similar response: %v", err)
	}
	if sim.AssetID != target.ID || len(sim.Items) != 3 {
		t.Fatalf("expected 3 similar assets excluding self, got %+v", sim)
	}
	for _, it := range sim.Items {
		if it.Asset.ID == target.ID {
			t.Fatal("target asset must be excluded from similar results")
		}
	}
	if sim.Items[0].Asset.ID != nearVisual.ID || sim.Items[0].Reason != "visual_phash" || sim.Items[0].SimilarityScore < 0.6 {
		t.Fatalf("expected nearVisual first with visual_phash, got %+v", sim.Items[0])
	}
	if sim.Items[1].Asset.ID != tagTwin.ID || sim.Items[1].Reason != "shared_tags" || sim.Items[1].SimilarityScore < 0.29 {
		t.Fatalf("expected tagTwin second with shared_tags, got %+v", sim.Items[1])
	}
	if sim.Items[2].Asset.ID != paletteMate.ID || sim.Items[2].Reason != "same_kind_palette" || sim.Items[2].SimilarityScore <= 0 {
		t.Fatalf("expected paletteMate third with same_kind_palette, got %+v", sim.Items[2])
	}

	// Verify limit clamping works
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets/"+target.ID+"/similar?limit=2", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /similar?limit=2 -> %d", rec.Code)
	}
	var limited apitypes.SimilarAssetsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &limited)
	if len(limited.Items) != 2 {
		t.Fatalf("expected 2 items for limit=2, got %d", len(limited.Items))
	}

	// Non-existent asset returns 404
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets/ast_missing_999/similar", "", nil)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unknown asset, got %d", rec.Code)
	}
}

func TestM14InsightsStudioPulseAndEngineHTTP(t *testing.T) {
	t.Setenv("WEFT_ENTITLEMENT_MODE", "soft")
	srv, vaultSvc := newTestServer(t)

	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=zh-CN", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("starter:seed -> %d: %s", rec.Code, rec.Body.String())
	}

	// Enroll a remote ACP node and record an automation run
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/remote/nodes:enroll", "test-token", apitypes.EnrollRemoteACPNodeRequest{
		Name: "Pulse Worker", Transport: "wss", AllowedRiskTier: "R1",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("enroll remote node -> %d: %s", rec.Code, rec.Body.String())
	}
	_, _ = vaultSvc.Store().RecordAutomationRun(context.Background(), domain.AutomationRun{
		RuleID: "rul_builtin_research_canvas", RuleName: "Research Digest to Canvas",
		TriggerEvent: "research.digest", TriggerRef: "rdg_1", Status: "ok", Summary: "pinned", DurationMS: 11,
	})

	// 1. GET /api/v1/insights contains studio_pulse with all M13/M14 live counters
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/insights", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/insights -> %d: %s", rec.Code, rec.Body.String())
	}
	var ins apitypes.CreatorInsightsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &ins); err != nil {
		t.Fatalf("decode insights: %v", err)
	}
	if ins.StudioPulse == nil {
		t.Fatalf("expected studio_pulse in GET /api/v1/insights, got nil: %s", rec.Body.String())
	}
	p := ins.StudioPulse
	if p.TasksTotal < 6 || p.CanvasBoards < 1 || p.CanvasNodes < 8 || p.CanvasEdges < 4 ||
		p.ResearchWatchesActive < 1 || p.ResearchDigestsTotal < 1 || p.ResearchUnread < 1 ||
		p.RemoteACPNodes != 1 || p.AutomationRuns7D < 1 {
		t.Fatalf("unexpected studio_pulse counts: %+v", p)
	}

	// Adding a new task invalidates cache immediately so studio_pulse reflects live total
	prevTasks := p.TasksTotal
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/tasks", "test-token", apitypes.CreateTaskRequest{
		Title: "Pulse Freshness Task", Priority: "p1", Status: "in_progress",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/tasks -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/insights", "", nil)
	var ins2 apitypes.CreatorInsightsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &ins2)
	if ins2.StudioPulse == nil || ins2.StudioPulse.TasksTotal != prevTasks+1 {
		t.Fatalf("expected studio_pulse.tasks_total=%d immediately after task create, got %+v", prevTasks+1, ins2.StudioPulse)
	}

	// 2. Engine rules HTTP parity: 5 disabled built-in templates + :test dry-run on M14 templates + create_task creation
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/engine/rules", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/engine/rules -> %d", rec.Code)
	}
	var ruleList apitypes.ListAutomationRulesResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &ruleList)
	if len(ruleList.Items) < 5 {
		t.Fatalf("expected >=5 builtin rules, got %d", len(ruleList.Items))
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/engine/rules/research-digest-to-canvas:test", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST research-digest-to-canvas:test -> %d: %s", rec.Code, rec.Body.String())
	}
	var dry apitypes.AutomationRuleTestResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &dry)
	if dry.MatchedCount < 1 || !strings.Contains(dry.PlannedAction, "add_canvas_node") {
		t.Fatalf("unexpected dry-run for research-digest-to-canvas: %+v", dry)
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/engine/rules", "test-token", apitypes.CreateAutomationRuleRequest{
		Slug:         "digest-to-task-http",
		Name:         "Digest Follow-Up Task",
		TriggerEvent: "research.digest",
		ActionKind:   "create_task",
		ActionConfig: map[string]any{"title": "Follow up {{title}}", "priority": "p1"},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/engine/rules (create_task) -> %d: %s", rec.Code, rec.Body.String())
	}
}
