package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestM14CLIOfflineParityAndDoctor(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)
	ctx := context.Background()

	// Seed rich local workspace entities directly via app.OpenLocal
	b, err := app.OpenLocal(ctx, dataDir, false)
	if err != nil {
		t.Fatalf("OpenLocal: %v", err)
	}
	st := b.Vault.Store()
	tp, err := st.CreateTopic(ctx, domain.Topic{
		Name: "瑞士网格排版系统", Description: "Swiss warm paper layout", Tags: []string{"swiss", "grid"},
	})
	if err != nil {
		t.Fatal(err)
	}
	tsk, err := st.CreateTask(ctx, domain.CreatorTask{
		Title: "校验瑞士网格对比度", DescriptionMD: "Verify AA contrast", Status: domain.TaskInProgress,
		Priority: domain.PriorityP0, TopicID: tp.ID, Tags: []string{"swiss"},
	})
	if err != nil {
		t.Fatal(err)
	}
	frame, err := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeFrame, RefID: tp.ID, Title: "瑞士网格分组", X: 40, Y: 40, W: 700, H: 420,
	})
	if err != nil {
		t.Fatal(err)
	}
	taskCard, err := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeTask, RefID: tsk.ID, Title: tsk.Title, BodyMD: "Check contrast", X: 80, Y: 120, W: 260, H: 150,
	})
	if err != nil {
		t.Fatal(err)
	}
	noteCard, err := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeNote, Title: "网格备注", BodyMD: "8px rhythm", X: 440, Y: 120, W: 260, H: 150,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateCanvasEdge(ctx, domain.CanvasEdge{
		BoardID: "default", SourceNodeID: noteCard.ID, TargetNodeID: taskCard.ID, Label: "supports", Style: domain.CanvasEdgeSolid,
	}); err != nil {
		t.Fatal(err)
	}
	_ = frame
	_ = b.Close()

	// 0. Help output includes all 4 M14 CLI commands
	code, helpOut, _ := execCLI(t, "", "--help")
	if code != 0 {
		t.Fatalf("--help exit=%d", code)
	}
	for _, cmd := range []string{"weft search", "weft research", "weft canvas", "weft remote"} {
		if !strings.Contains(helpOut, cmd) {
			t.Fatalf("help text missing %q:\n%s", cmd, helpOut)
		}
	}

	// 1. weft search
	code, out, errOut := execCLI(t, "", "search", "瑞士", "--scope", "all", "--limit", "20", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft search failed (%d): %s", code, errOut)
	}
	var searchResp apitypes.UnifiedSearchResponse
	if err := json.Unmarshal([]byte(out), &searchResp); err != nil {
		t.Fatalf("decode search json: %v (%s)", err, out)
	}
	if searchResp.Total < 2 || searchResp.Counts.Topics < 1 || searchResp.Counts.Tasks < 1 {
		t.Fatalf("unexpected search results: %+v", searchResp)
	}
	code, out, errOut = execCLI(t, "", "search", "瑞士", "--scope", "tasks", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft search --scope tasks failed (%d): %s", code, errOut)
	}
	var taskSearch apitypes.UnifiedSearchResponse
	_ = json.Unmarshal([]byte(out), &taskSearch)
	if len(taskSearch.Hits) != 1 || taskSearch.Hits[0].EntityKind != "task" {
		t.Fatalf("unexpected task-scoped search: %+v", taskSearch)
	}

	// 2. weft research <add|list|run|digests>
	code, out, errOut = execCLI(t, "", "research", "add", "--topic", tp.ID, "--name", "瑞士设计监测", "--schedule", "manual", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft research add failed (%d): %s", code, errOut)
	}
	var watchDTO apitypes.ResearchWatchDTO
	if err := json.Unmarshal([]byte(out), &watchDTO); err != nil || watchDTO.ID == "" {
		t.Fatalf("decode watch add: %v (%s)", err, out)
	}

	code, out, errOut = execCLI(t, "", "research", "list", "--topic", tp.ID, "--no-daemon", "--json")
	if code != 0 || !strings.Contains(out, watchDTO.ID) {
		t.Fatalf("weft research list = (%d, %s, %s)", code, out, errOut)
	}

	code, out, errOut = execCLI(t, "", "research", "run", watchDTO.ID, "--force", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft research run failed (%d): %s", code, errOut)
	}
	var runResp apitypes.RunResearchWatchResponse
	if err := json.Unmarshal([]byte(out), &runResp); err != nil || runResp.Digest.ID == "" {
		t.Fatalf("decode research run: %v (%s)", err, out)
	}

	code, out, errOut = execCLI(t, "", "research", "digests", "--watch", watchDTO.ID, "--no-daemon", "--json")
	if code != 0 || !strings.Contains(out, runResp.Digest.ID) {
		t.Fatalf("weft research digests = (%d, %s, %s)", code, out, errOut)
	}

	// 3. weft canvas <boards|show|export-md>
	code, out, errOut = execCLI(t, "", "canvas", "boards", "--no-daemon", "--json")
	if code != 0 || !strings.Contains(out, `"default"`) {
		t.Fatalf("weft canvas boards = (%d, %s, %s)", code, out, errOut)
	}
	code, out, errOut = execCLI(t, "", "canvas", "show", "--board", "default", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft canvas show failed (%d): %s", code, errOut)
	}
	var boardResp apitypes.CanvasBoardResponse
	if err := json.Unmarshal([]byte(out), &boardResp); err != nil || len(boardResp.Nodes) != 3 || len(boardResp.Edges) != 1 {
		t.Fatalf("unexpected canvas show: %+v (%v)", boardResp, err)
	}
	code, out, errOut = execCLI(t, "", "canvas", "export-md", "--board", "default", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft canvas export-md failed (%d): %s", code, errOut)
	}
	var mdResp apitypes.ExportCanvasMarkdownResponse
	if err := json.Unmarshal([]byte(out), &mdResp); err != nil || !strings.Contains(mdResp.Markdown, "## 瑞士网格分组") || !strings.Contains(mdResp.Markdown, "->") {
		t.Fatalf("unexpected canvas export-md: %+v (%v)", mdResp, err)
	}
	// Text mode prints raw markdown directly
	code, rawMD, _ := execCLI(t, "", "canvas", "export-md", "--board", "default", "--no-daemon")
	if code != 0 || !strings.HasPrefix(rawMD, "# ") {
		t.Fatalf("unexpected raw canvas export-md: (%d) %q", code, rawMD)
	}

	// 4. weft remote <engines|enroll|nodes|risk|scrub|revoke>
	code, out, errOut = execCLI(t, "", "remote", "engines", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft remote engines failed (%d): %s", code, errOut)
	}
	if strings.Contains(out, "/U"+"sers/") {
		t.Fatalf("raw host path leaked in weft remote engines: %s", out)
	}
	var engResp apitypes.ListRemoteACPEnginesResponse
	if err := json.Unmarshal([]byte(out), &engResp); err != nil || len(engResp.Engines) != 6 {
		t.Fatalf("expected 6 remote ACP engines, got %+v (%v)", engResp, err)
	}
	foundAGYLocked := false
	for _, e := range engResp.Engines {
		if e.EngineID == "agy-acp" && e.LocalOnlyNonRoute {
			foundAGYLocked = true
		}
	}
	if !foundAGYLocked {
		t.Fatalf("expected agy-acp local_only_non_route=true in %+v", engResp.Engines)
	}

	code, out, errOut = execCLI(t, "", "remote", "enroll", "--name", "CLI Node", "--engine", "codex-acp", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft remote enroll failed (%d): %s", code, errOut)
	}
	var enrollResp apitypes.EnrollRemoteACPNodeResponse
	if err := json.Unmarshal([]byte(out), &enrollResp); err != nil || !strings.HasPrefix(enrollResp.EnrollmentToken, "enr_") {
		t.Fatalf("unexpected remote enroll: %+v (%v)", enrollResp, err)
	}

	code, out, errOut = execCLI(t, "", "remote", "nodes", "--no-daemon", "--json")
	if code != 0 || !strings.Contains(out, enrollResp.Node.ID) || strings.Contains(out, enrollResp.EnrollmentToken) {
		t.Fatalf("weft remote nodes = (%d, %s, %s)", code, out, errOut)
	}

	code, out, errOut = execCLI(t, "", "remote", "risk", "--engine", "agy-acp", "--tool", "shell", "--remote", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft remote risk failed (%d): %s", code, errOut)
	}
	var riskResp apitypes.ClassifyRiskResponse
	if err := json.Unmarshal([]byte(out), &riskResp); err != nil || riskResp.RiskTier != "R4" || !riskResp.HardBlocked || riskResp.ReasonCode != "agy_reverse_proxy_prohibited" {
		t.Fatalf("unexpected remote risk response: %+v (%v)", riskResp, err)
	}

	code, out, errOut = execCLI(t, "", "remote", "scrub", "--text", "Token sk-proj-abcdefghijklmnopqrstuvwxyz1234 and AKIAIOSFODNN7EXAMPLE", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft remote scrub failed (%d): %s", code, errOut)
	}
	var scrubResp apitypes.ScrubPreviewResponse
	if err := json.Unmarshal([]byte(out), &scrubResp); err != nil || scrubResp.TotalHitCount < 2 || strings.Contains(scrubResp.ScrubbedText, "AKIAIOSFODNN7EXAMPLE") {
		t.Fatalf("unexpected remote scrub response: %+v (%v)", scrubResp, err)
	}

	code, out, errOut = execCLI(t, "", "remote", "revoke", enrollResp.Node.ID, "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("weft remote revoke failed (%d): %s", code, errOut)
	}
	var revResp apitypes.RemoteACPNodeRevokeResponse
	if err := json.Unmarshal([]byte(out), &revResp); err != nil || !revResp.Revoked || revResp.CloseCode != 4003 {
		t.Fatalf("unexpected remote revoke response: %+v (%v)", revResp, err)
	}

	// 5. Upgraded weft doctor --json
	code, out, errOut = execCLI(t, "", "doctor", "--json")
	if code != 0 {
		t.Fatalf("weft doctor --json failed (%d): %s", code, errOut)
	}
	if strings.Contains(out, dataDir) || strings.Contains(out, "/U"+"sers/") {
		t.Fatalf("weft doctor leaked raw host path: %s", out)
	}
	var doc DoctorReportM14
	if err := json.Unmarshal([]byte(out), &doc); err != nil {
		t.Fatalf("decode doctor json: %v (%s)", err, out)
	}
	if !doc.OK || doc.SchemaVersion != 11 || doc.CanvasBoards < 1 || doc.CanvasNodes < 3 ||
		doc.ResearchWatches < 1 || doc.RemoteACPEngines != 6 || !doc.AGYLocalOnlyLocked || doc.RemoteACPNodes < 1 {
		t.Fatalf("unexpected upgraded doctor report: %+v", doc)
	}
}

func TestM14CLIViaRunningLeaderDaemon(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)
	ctx := context.Background()

	rt, err := app.StartServer(ctx, app.ServerConfig{
		Addr:                     "127.0.0.1:0",
		DataDir:                  dataDir,
		DisableResearchScheduler: true,
	})
	if err != nil {
		t.Fatalf("StartServer: %v", err)
	}
	defer func() {
		sCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = rt.Shutdown(sCtx)
	}()

	// All 4 new CLI commands + doctor work seamlessly over the running leader daemon!
	if code, out, errOut := execCLI(t, "", "search", "", "--limit", "5", "--json"); code != 0 || !strings.Contains(out, `"hits"`) {
		t.Fatalf("daemon search = (%d, %s, %s)", code, out, errOut)
	}
	if code, out, errOut := execCLI(t, "", "research", "list", "--json"); code != 0 || !strings.Contains(out, `"watches"`) {
		t.Fatalf("daemon research list = (%d, %s, %s)", code, out, errOut)
	}
	if code, out, errOut := execCLI(t, "", "canvas", "boards", "--json"); code != 0 || !strings.Contains(out, `"default"`) {
		t.Fatalf("daemon canvas boards = (%d, %s, %s)", code, out, errOut)
	}
	if code, out, errOut := execCLI(t, "", "canvas", "export-md", "--board", "default", "--json"); code != 0 || !strings.Contains(out, `"markdown"`) {
		t.Fatalf("daemon canvas export-md = (%d, %s, %s)", code, out, errOut)
	}
	if code, out, errOut := execCLI(t, "", "remote", "engines", "--json"); code != 0 || !strings.Contains(out, `"agy-acp"`) {
		t.Fatalf("daemon remote engines = (%d, %s, %s)", code, out, errOut)
	}
	if code, out, errOut := execCLI(t, "", "doctor", "--json"); code != 0 || !strings.Contains(out, `"agy_local_only_locked": true`) || !strings.Contains(out, `"running": true`) {
		t.Fatalf("daemon doctor = (%d, %s, %s)", code, out, errOut)
	}
}
