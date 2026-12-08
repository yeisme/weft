package engine_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/engine"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestEngineEventTriggerDedupeDryRunAndHotReload(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	hub := events.NewHub(64)
	idx := index.New()
	creds := agent.NewCredentials(dir)
	skillEng := skills.NewEngine(st, idx, creds, nil)
	transSvc := translate.NewService(st, creds, nil, hub, nil)

	// Prepare disk rule + disk skill inside ${WEFT_DATA}/engine/
	if err := os.MkdirAll(filepath.Join(dir, "engine", "rules"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "engine", "skills"), 0o755); err != nil {
		t.Fatal(err)
	}
	yamlRule := `slug: web-auto-tag-file
name: Web Auto Tag YAML
description: Adds #web-clip on web asset
trigger_event: vault.asset
filter_query: "source:web -has:tag"
action_kind: add_tags
enabled: true
action_config:
  tags: [web-clip]
`
	if err := os.WriteFile(filepath.Join(dir, "engine", "rules", "web_tag.yaml"), []byte(yamlRule), 0o600); err != nil {
		t.Fatal(err)
	}
	jsonSkill := `{"slug":"custom-yaml-skill","name":"Custom File Skill","description":"Loaded from engine/skills","system_prompt":"Summarize","allowed_tools":["weft_find"],"enabled":true}`
	if err := os.WriteFile(filepath.Join(dir, "engine", "skills", "custom.json"), []byte(jsonSkill), 0o600); err != nil {
		t.Fatal(err)
	}

	eng := engine.New(engine.Config{
		Store: st, Index: idx, Hub: hub, Skills: skillEng, Translate: transSvc,
		DataDir: dir, DedupeWindow: 30 * time.Second,
	})
	reloadResp, err := eng.Reload(ctx)
	if err != nil || reloadResp.LoadedRules != 1 || reloadResp.LoadedSkills != 1 {
		t.Fatalf("Reload = (%+v, %v)", reloadResp, err)
	}
	loadedRule, err := st.GetAutomationRule(ctx, "web-auto-tag-file")
	if err != nil || loadedRule.SourceFile != "rules/web_tag.yaml" || strings.Contains(loadedRule.SourceFile, "/Users/") {
		t.Fatalf("loaded rule = (%+v, %v)", loadedRule, err)
	}

	// Create matching untagged web asset and hydrate index
	asset, err := st.CreateAsset(ctx, domain.Asset{
		Title: "Swiss Grid Reference", Stage: domain.StageSpark, SourceType: domain.SourceWeb, Rights: domain.RightsLicensed,
	}, domain.BlobMeta{SHA256: strings.Repeat("c", 64), Size: 256, MIME: "text/markdown", CreatedAt: time.Now().UTC()})
	if err != nil {
		t.Fatal(err)
	}
	idx.UpsertAsset(asset)

	// Dry-run test returns match count & sample_asset_ids without mutating asset
	dry, err := eng.TestRule(ctx, loadedRule.ID)
	if err != nil || dry.MatchedCount != 1 || len(dry.SampleAssetIDs) != 1 || dry.SampleAssetIDs[0] != asset.ID {
		t.Fatalf("TestRule = (%+v, %v)", dry, err)
	}

	// Subscribe to capture engine.run broadcast, then start engine and publish 2 duplicate events
	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	if err := eng.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer eng.Stop()

	_, _ = hub.Publish(ctx, domain.EventVaultAsset, domain.VaultAssetPayload{Op: "created", AssetID: asset.ID, Revision: 1})
	_, _ = hub.Publish(ctx, domain.EventVaultAsset, domain.VaultAssetPayload{Op: "updated", AssetID: asset.ID, Revision: 2})

	sawEngineRun := false
	deadline := time.After(1 * time.Second)
	for !sawEngineRun {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventEngineRun {
				sawEngineRun = true
			}
		case <-deadline:
			t.Fatal("timed out waiting for engine.run SSE event")
		}
	}

	// Wait briefly to confirm 30s dedupe prevented a second run
	time.Sleep(80 * time.Millisecond)
	runs, err := st.ListAutomationRuns(ctx, loadedRule.ID, 10)
	if err != nil || len(runs) != 1 {
		t.Fatalf("expected exactly 1 deduplicated run, got %d (%+v) err=%v", len(runs), runs, err)
	}
	updatedAsset, err := st.GetAsset(ctx, asset.ID)
	if err != nil || len(updatedAsset.Tags) != 1 || updatedAsset.Tags[0].Value != "web-clip" {
		t.Fatalf("expected #web-clip tag applied by engine, got %+v err=%v", updatedAsset.Tags, err)
	}
}

func TestEngineM14M13EventsActionsDryRunAndLoopSafety(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	// 1. Verify 5 disabled-by-default built-in rule templates including M14 additions
	rules, err := st.ListAutomationRules(ctx)
	if err != nil || len(rules) != 5 {
		t.Fatalf("expected 5 builtin rules, got %d err=%v", len(rules), err)
	}
	bySlug := map[string]domain.AutomationRule{}
	for _, r := range rules {
		bySlug[r.Slug] = r
		if !r.Builtin || r.Enabled {
			t.Fatalf("expected builtin disabled rule, got %+v", r)
		}
	}
	rDigestCanvas, ok1 := bySlug["research-digest-to-canvas"]
	rP0Task, ok2 := bySlug["high-priority-task-agent"]
	if !ok1 || rDigestCanvas.TriggerEvent != string(domain.EventResearchDigest) || rDigestCanvas.ActionKind != domain.RuleActionAddCanvasNode {
		t.Fatalf("unexpected research-digest-to-canvas template: %+v", rDigestCanvas)
	}
	if !ok2 || rP0Task.TriggerEvent != string(domain.EventCreatorTask) || rP0Task.ActionKind != domain.RuleActionRunAgent {
		t.Fatalf("unexpected high-priority-task-agent template: %+v", rP0Task)
	}

	// Seed a topic, research watch + digest, and a P0 + P2 task
	tp, err := st.CreateTopic(ctx, domain.Topic{Name: "Visual Systems", Description: "Grid research"})
	if err != nil {
		t.Fatal(err)
	}
	watch, err := st.CreateResearchWatch(ctx, domain.ResearchWatch{
		TargetKind: domain.ResearchTargetTopic, TargetID: tp.ID, Name: "Grid Watch", Schedule: domain.ResearchScheduleManual, Enabled: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	digest, err := st.CreateResearchDigest(ctx, domain.ResearchDigest{
		WatchID: watch.ID, TargetKind: "topic", TargetID: tp.ID,
		Title: "Grid Baseline Digest", SummaryMD: "## Summary\nCrisp 8px rhythm", DiffHighlights: []string{"1px hairline borders"},
	})
	if err != nil {
		t.Fatal(err)
	}
	p0Task, err := st.CreateTask(ctx, domain.CreatorTask{
		Title: "Ship Contrast Audit", Priority: domain.PriorityP0, Status: domain.TaskTodo, TopicID: tp.ID,
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = st.CreateTask(ctx, domain.CreatorTask{
		Title: "Low Priority Cleanup", Priority: domain.PriorityP2, Status: domain.TaskTodo, TopicID: tp.ID,
	})
	if err != nil {
		t.Fatal(err)
	}

	hub := events.NewHub(64)
	idx := index.New()
	eng := engine.New(engine.Config{
		Store: st, Index: idx, Hub: hub, DataDir: dir, DedupeWindow: 30 * time.Second,
	})

	// 2. Dry-run TestRule on research-digest-to-canvas & high-priority-task-agent (ZERO DB mutation!)
	dryDigest, err := eng.TestRule(ctx, rDigestCanvas.ID)
	if err != nil || dryDigest.MatchedCount != 1 || len(dryDigest.SampleAssetIDs) != 1 || dryDigest.SampleAssetIDs[0] != digest.ID || !strings.Contains(dryDigest.PlannedAction, "add_canvas_node") {
		t.Fatalf("TestRule(research-digest-to-canvas) = (%+v, %v)", dryDigest, err)
	}
	nodesBefore, _, _ := st.GetCanvasBoard(ctx, "default")
	if len(nodesBefore) != 0 {
		t.Fatalf("dry-run must not mutate canvas, found %d nodes", len(nodesBefore))
	}

	dryP0, err := eng.TestRule(ctx, rP0Task.ID)
	if err != nil || dryP0.MatchedCount != 1 || len(dryP0.SampleAssetIDs) != 1 || dryP0.SampleAssetIDs[0] != p0Task.ID || !strings.Contains(dryP0.PlannedAction, "run_agent") {
		t.Fatalf("TestRule(high-priority-task-agent) = (%+v, %v)", dryP0, err)
	}

	// 3. Enable research-digest-to-canvas + create custom canvas->create_task rule
	rDigestCanvas.Enabled = true
	if _, err := st.SaveAutomationRule(ctx, rDigestCanvas); err != nil {
		t.Fatal(err)
	}
	canvasTaskRule, err := st.SaveAutomationRule(ctx, domain.AutomationRule{
		Slug: "canvas-digest-followup-task", Name: "Canvas Digest Follow-up",
		TriggerEvent: string(domain.EventCanvasUpdated), FilterQuery: "kind:digest",
		ActionKind:   domain.RuleActionCreateTask,
		ActionConfig: map[string]any{"title": "Review {{title}}", "priority": "p1", "tags": []string{"auto"}},
		Enabled:      true,
	})
	if err != nil {
		t.Fatal(err)
	}

	// Start engine, publish research.digest -> creates 1 canvas digest card -> chains to canvas.updated (depth 2) -> creates 1 follow-up task!
	if err := eng.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer eng.Stop()

	_, _ = hub.Publish(ctx, domain.EventResearchDigest, map[string]any{
		"watch_id": watch.ID, "digest_id": digest.ID, "target_kind": "topic", "target_id": tp.ID,
	})
	// Duplicate publish within 30s dedupe window MUST NOT create a second card
	_, _ = hub.Publish(ctx, domain.EventResearchDigest, map[string]any{
		"watch_id": watch.ID, "digest_id": digest.ID, "target_kind": "topic", "target_id": tp.ID,
	})

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		nodes, _, _ := st.GetCanvasBoard(ctx, "default")
		tasks, _ := st.ListTasks(ctx, store.TaskFilter{})
		if len(nodes) == 1 && len(tasks) == 3 {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	time.Sleep(80 * time.Millisecond)

	nodes, _, _ := st.GetCanvasBoard(ctx, "default")
	if len(nodes) != 1 || nodes[0].Kind != domain.CanvasNodeDigest || nodes[0].RefID != digest.ID {
		t.Fatalf("expected exactly 1 digest canvas node with ref_id=%s, got %+v", digest.ID, nodes)
	}
	tasks, _ := st.ListTasks(ctx, store.TaskFilter{})
	if len(tasks) != 3 {
		t.Fatalf("expected 3 tasks (2 initial + 1 follow-up), got %d: %+v", len(tasks), tasks)
	}
	foundFollowup := false
	for _, tsk := range tasks {
		if tsk.Title == "Review Grid Baseline Digest" {
			foundFollowup = true
		}
	}
	if !foundFollowup {
		t.Fatalf("expected follow-up task 'Review Grid Baseline Digest', got %+v", tasks)
	}

	// 4. Dry-run TestRule on create_task rule works without mutating tasks
	dryCreateTask, err := eng.TestRule(ctx, canvasTaskRule.ID)
	if err != nil || dryCreateTask.MatchedCount != 1 || !strings.Contains(dryCreateTask.PlannedAction, "create_task") {
		t.Fatalf("TestRule(create_task) = (%+v, %v)", dryCreateTask, err)
	}
	tasksAfterDry, _ := st.ListTasks(ctx, store.TaskFilter{})
	if len(tasksAfterDry) != 3 {
		t.Fatalf("dry-run mutated tasks: got %d", len(tasksAfterDry))
	}

	// 5. Verify ref_id dedupe holds even with a fresh engine (after 30s dedupe window expires)
	eng2 := engine.New(engine.Config{
		Store: st, Index: idx, Hub: hub, DataDir: dir, DedupeWindow: time.Millisecond,
	})
	eng2.HandleEvent(ctx, domain.Event{
		Type: domain.EventResearchDigest,
		Data: []byte(`{"digest_id":"` + digest.ID + `"}`),
	})
	nodesAfterDup, _, _ := st.GetCanvasBoard(ctx, "default")
	if len(nodesAfterDup) != 1 {
		t.Fatalf("ref_id dedupe failed: expected 1 canvas node, got %d", len(nodesAfterDup))
	}

	// 6. Recursion safety: self-triggering canvas.updated -> add_canvas_node MUST stop at MaxRecursionDepth <= 2
	selfLoopRule, err := st.SaveAutomationRule(ctx, domain.AutomationRule{
		Slug: "canvas-self-loop-guard", Name: "Loop Guard Test",
		TriggerEvent: string(domain.EventCanvasUpdated), FilterQuery: "",
		ActionKind:   domain.RuleActionAddCanvasNode,
		ActionConfig: map[string]any{"board_id": "loop-test", "kind": "note"},
		Enabled:      true,
	})
	if err != nil {
		t.Fatal(err)
	}
	// Emit event already at MaxRecursionDepth -> MUST be ignored immediately
	eng2.HandleEvent(ctx, domain.Event{
		Type: domain.EventCanvasUpdated,
		Data: []byte(`{"op":"node_created","node_id":"` + nodes[0].ID + `","engine_depth":2}`),
	})
	loopNodes, _, _ := st.GetCanvasBoard(ctx, "loop-test")
	if len(loopNodes) != 0 {
		t.Fatalf("expected recursion guard to block engine_depth=2 event, got %d nodes", len(loopNodes))
	}
	// Cleanly verify rule itself was not executed for depth=2
	loopRuns, _ := st.ListAutomationRuns(ctx, selfLoopRule.ID, 10)
	if len(loopRuns) != 0 {
		t.Fatalf("expected 0 runs at depth=2, got %d", len(loopRuns))
	}
}
