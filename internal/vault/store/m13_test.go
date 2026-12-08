package store_test

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestM13CanvasResearchAndRemoteACPStore(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	// 1. Canvas boards, nodes, edges, batch layout, cascade delete
	boards, err := st.ListCanvasBoards(ctx)
	if err != nil || len(boards) != 1 || boards[0].BoardID != "default" {
		t.Fatalf("expected default board, got %+v err=%v", boards, err)
	}
	n1, err := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeFrame, Title: "Design Frame", X: 40, Y: 60, W: 520, H: 340, ZIndex: 0,
	})
	if err != nil {
		t.Fatalf("CreateCanvasNode 1: %v", err)
	}
	n2, err := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeTask, Title: "Verify contrast", X: 100, Y: 120,
	})
	if err != nil {
		t.Fatalf("CreateCanvasNode 2: %v", err)
	}
	edge, err := st.CreateCanvasEdge(ctx, domain.CanvasEdge{
		BoardID: "default", SourceNodeID: n1.ID, TargetNodeID: n2.ID, Label: "owns", Style: domain.CanvasEdgeDashed,
	})
	if err != nil {
		t.Fatalf("CreateCanvasEdge: %v", err)
	}
	newX, newY := 240.5, 310.0
	newZ := 5
	updated, err := st.BatchUpdateCanvasLayout(ctx, "default", []store.CanvasLayoutUpdate{
		{ID: n2.ID, X: &newX, Y: &newY, ZIndex: &newZ},
	})
	if err != nil || len(updated) != 1 || updated[0].X != newX || updated[0].ZIndex != 5 {
		t.Fatalf("BatchUpdateCanvasLayout failed: %+v err=%v", updated, err)
	}
	nodes, edges, err := st.GetCanvasBoard(ctx, "default")
	if err != nil || len(nodes) != 2 || len(edges) != 1 || edges[0].ID != edge.ID {
		t.Fatalf("GetCanvasBoard mismatch: nodes=%d edges=%d err=%v", len(nodes), len(edges), err)
	}
	if err := st.DeleteCanvasNode(ctx, n1.ID); err != nil {
		t.Fatalf("DeleteCanvasNode: %v", err)
	}
	_, edgesAfter, err := st.GetCanvasBoard(ctx, "default")
	if err != nil || len(edgesAfter) != 0 {
		t.Fatalf("expected FK cascade delete on canvas_edges, got %d edges err=%v", len(edgesAfter), err)
	}

	// 2. Research watches, due listing, digests, mark-read unread sync
	past := time.Now().UTC().Add(-10 * time.Minute).Format(time.RFC3339Nano)
	watch, err := st.CreateResearchWatch(ctx, domain.ResearchWatch{
		TargetKind: domain.ResearchTargetTopic,
		TargetID:   "top_demo",
		Name:       "Swiss Typography Watch",
		URLs:       []string{"https://example.com/swiss"},
		Keywords:   []string{"swiss", "grid"},
		Schedule:   domain.ResearchScheduleDaily,
		Enabled:    true,
		NextRunAt:  past,
	})
	if err != nil {
		t.Fatalf("CreateResearchWatch: %v", err)
	}
	due, err := st.ListDueResearchWatches(ctx, time.Now().UTC())
	if err != nil || len(due) != 1 || due[0].ID != watch.ID {
		t.Fatalf("ListDueResearchWatches = %+v err=%v", due, err)
	}
	digest, err := st.CreateResearchDigest(ctx, domain.ResearchDigest{
		WatchID: watch.ID, TargetKind: "topic", TargetID: "top_demo",
		Title: "Daily Digest #1", SummaryMD: "# Findings",
		DiffHighlights: []string{"New grid study"},
		Sources:        []domain.ResearchSource{{URL: "https://example.com/swiss", Title: "Swiss Grid", Excerpt: "8px rhythm", Status: "ok"}},
	})
	if err != nil {
		t.Fatalf("CreateResearchDigest: %v", err)
	}
	if err := st.MarkResearchWatchStatus(ctx, watch.ID, domain.ResearchStatusSucceeded, "", time.Now().UTC().Format(time.RFC3339Nano), store.ComputeNextResearchRun(domain.ResearchScheduleDaily, time.Now().UTC()), 1); err != nil {
		t.Fatalf("MarkResearchWatchStatus: %v", err)
	}
	digests, unread, err := st.ListResearchDigests(ctx, store.ResearchDigestFilter{WatchID: watch.ID})
	if err != nil || len(digests) != 1 || unread != 1 {
		t.Fatalf("ListResearchDigests = len:%d unread:%d err=%v", len(digests), unread, err)
	}
	readD, updatedW, err := st.MarkResearchDigestRead(ctx, digest.ID)
	if err != nil || readD.ReadAt == "" || updatedW.UnreadCount != 0 {
		t.Fatalf("MarkResearchDigestRead failed: d=%+v w=%+v err=%v", readD, updatedW, err)
	}

	// 3. Remote ACP nodes & acp_remote agent (plus agy-acp rejection)
	node, err := st.SaveRemoteACPNode(ctx, domain.RemoteACPNode{
		NodeID: "node_mac_studio", Name: "Mac Studio", EndpointURL: "https://node.local/acp",
		Transport: domain.RemoteTransportHTTPSSSE, State: domain.RemoteNodeOnline,
		Engines: []string{"codex-acp", "claude-acp"}, SandboxTier: domain.RemoteSandboxTier1OS, AllowedRiskTier: domain.RemoteRiskR2,
	})
	if err != nil {
		t.Fatalf("SaveRemoteACPNode: %v", err)
	}
	if err := st.IncrementRemoteACPNodeRedactions(ctx, node.ID, 3); err != nil {
		t.Fatalf("IncrementRemoteACPNodeRedactions: %v", err)
	}
	fetchedNode, err := st.GetRemoteACPNode(ctx, node.NodeID)
	if err != nil || fetchedNode.RedactionCount != 3 {
		t.Fatalf("GetRemoteACPNode: %+v err=%v", fetchedNode, err)
	}
	if _, err := st.SaveACPAgent(ctx, domain.ACPAgent{
		Slug: "bad-remote-agy", Name: "Bad AGY", Kind: domain.AgentKindACPRemote, RemoteNodeID: node.ID, EngineID: "agy-acp",
	}); err == nil || !strings.Contains(err.Error(), "agy_reverse_proxy_prohibited") {
		t.Fatalf("expected agy_reverse_proxy_prohibited when saving remote agy-acp agent, got %v", err)
	}
	remAg, err := st.SaveACPAgent(ctx, domain.ACPAgent{
		Slug: "remote-codex", Name: "Remote Codex", Kind: domain.AgentKindACPRemote,
		RemoteNodeID: node.ID, EngineID: "codex-acp", Enabled: true,
	})
	if err != nil || remAg.RemoteNodeID != node.ID || remAg.EngineID != "codex-acp" {
		t.Fatalf("SaveACPAgent acp_remote failed: %+v err=%v", remAg, err)
	}
}
