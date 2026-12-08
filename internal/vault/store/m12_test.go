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

func TestM12TopicsModulesTasksSyncTagsAndDeployments(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	// Seed an asset + project with checklist items
	asset, err := st.CreateAsset(ctx, domain.Asset{
		Title:      "Warm Paper Grid",
		Stage:      domain.StageCurated,
		SourceType: domain.SourceLocal,
		Rights:     domain.RightsLicensed,
		Tags:       []domain.AssetTag{{NS: "tag", Value: "design"}, {NS: "tag", Value: "swiss"}},
	}, domain.BlobMeta{
		SHA256: strings.Repeat("c", 64), Size: 256, MIME: "text/markdown", CreatedAt: time.Now().UTC(),
	})
	if err != nil {
		t.Fatal(err)
	}
	proj, err := st.CreateProject(ctx, domain.CreatorProject{
		Title: "Design Kit",
		MarkdownDoc: strings.Join([]string{
			"# Blueprint",
			"- [x] Collect typography swatches",
			"- [ ] Audit dark mode contrast",
			"```md",
			"- [ ] Ignore checklist inside code fence",
			"```",
		}, "\n"),
		Tags: []string{"design", "swiss"},
	}, []string{asset.ID})
	if err != nil {
		t.Fatal(err)
	}

	// 1. Topics & Modules CRUD
	topic, err := st.CreateTopic(ctx, domain.Topic{
		Name:         "Visual System",
		Description:  "Core grid & color rules",
		CoverAssetID: asset.ID,
		Tags:         []string{"#Design", "swiss"},
	})
	if err != nil || topic.ID == "" || topic.Slug != "visual-system" {
		t.Fatalf("CreateTopic = (%+v, %v)", topic, err)
	}
	mod, err := st.CreateModule(ctx, domain.TopicModule{
		TopicID:   topic.ID,
		ProjectID: proj.ID,
		Name:      "Palette Calibration",
		Kind:      domain.ModuleDesign,
		Status:    domain.ModuleActive,
		AssetIDs:  []string{asset.ID},
		Tags:      []string{"design", "color"},
	})
	if err != nil || mod.ID == "" || mod.SortOrder != 1 {
		t.Fatalf("CreateModule = (%+v, %v)", mod, err)
	}

	// 2. Tasks CRUD + automatic TopicID inheritance from ModuleID + filtering
	agentTask, err := st.CreateTask(ctx, domain.CreatorTask{
		Title:        "Review grid rhythm",
		ModuleID:     mod.ID, // TopicID intentionally omitted -> inherited from mod!
		Priority:     domain.PriorityP0,
		AssigneeKind: domain.AssigneeAgent,
		Tags:         []string{"design", "ai"},
	})
	if err != nil || agentTask.TopicID != topic.ID || agentTask.AssigneeAgentID != "weft-byok" {
		t.Fatalf("CreateTask = (%+v, %v)", agentTask, err)
	}

	// Verify hydrated Topic counts
	topics, err := st.ListTopics(ctx, domain.TopicActive)
	if err != nil || len(topics) != 1 || len(topics[0].Modules) != 1 || topics[0].OpenTaskCount != 1 || topics[0].TotalTaskCount != 1 {
		t.Fatalf("ListTopics hydrated = (%+v, %v)", topics, err)
	}

	// Filter tasks by assignee_kind & tag
	filtered, err := st.ListTasks(ctx, store.TaskFilter{AssigneeKind: domain.AssigneeAgent, Tag: "DESIGN"})
	if err != nil || len(filtered) != 1 || filtered[0].ID != agentTask.ID {
		t.Fatalf("ListTasks filtered = (%+v, %v)", filtered, err)
	}

	// 3. Two-Way Project Markdown Checklist Sync
	sync1, err := st.SyncProjectChecklistTasks(ctx, proj.ID, true)
	if err != nil || sync1.Synced != 2 || sync1.Created != 2 || sync1.Updated != 0 || len(sync1.Items) != 2 {
		t.Fatalf("sync1 = (%+v, %v)", sync1, err)
	}
	if sync1.Items[0].Status != domain.TaskDone || sync1.Items[1].Status != domain.TaskTodo {
		t.Fatalf("unexpected synced statuses: %+v", sync1.Items)
	}
	// Idempotent second sync creates/updates 0
	sync2, err := st.SyncProjectChecklistTasks(ctx, proj.ID, true)
	if err != nil || sync2.Created != 0 || sync2.Updated != 0 {
		t.Fatalf("sync2 not idempotent: (%+v, %v)", sync2, err)
	}
	// Complete task #2 in /tasks -> sync-back updates markdown_doc to `- [x]`!
	time.Sleep(5 * time.Millisecond)
	doneSt := domain.TaskDone
	if _, err := st.UpdateTask(ctx, sync1.Items[1].ID, store.TaskPatch{Status: &doneSt}); err != nil {
		t.Fatal(err)
	}
	sync3, err := st.SyncProjectChecklistTasks(ctx, proj.ID, true)
	if err != nil || !sync3.MarkdownUpdated {
		t.Fatalf("sync3 expected MarkdownUpdated=true: (%+v, %v)", sync3, err)
	}
	reloadedProj, _ := st.GetProject(ctx, proj.ID)
	if !strings.Contains(reloadedProj.MarkdownDoc, "- [x] Audit dark mode contrast") {
		t.Fatalf("expected markdown checklist synced back to [x], got:\n%s", reloadedProj.MarkdownDoc)
	}

	// 4. Cross-Entity Tag Lookup
	ent, err := st.ListTagEntities(ctx, "design")
	if err != nil {
		t.Fatalf("ListTagEntities: %v", err)
	}
	if len(ent.Assets) != 1 || len(ent.Topics) != 1 || len(ent.Modules) != 1 || len(ent.Tasks) < 3 {
		t.Fatalf("expected cross-entity matches for #design: assets=%d topics=%d modules=%d tasks=%d",
			len(ent.Assets), len(ent.Topics), len(ent.Modules), len(ent.Tasks))
	}

	// 5. Deployments persistence & secret redaction
	dep, err := st.CreateDeployment(ctx, domain.Deployment{
		Provider:   domain.DeployProviderBundle,
		TargetKind: domain.DeployTargetHub,
		SiteName:   "weft-hub",
		Status:     domain.DeployBuilding,
		Summary:    "Building from sk-secret1234567890",
	})
	if err != nil || strings.Contains(dep.Summary, "sk-secret1234567890") {
		t.Fatalf("CreateDeployment redaction failed: (%+v, %v)", dep, err)
	}
	dep.Status = domain.DeployReady
	dep.URL = "https://weft-hub.vercel.app"
	dep.DurationMS = 420
	if _, err := st.UpdateDeployment(ctx, dep); err != nil {
		t.Fatal(err)
	}
	hist, err := st.ListDeployments(ctx, 10)
	if err != nil || len(hist) != 1 || hist[0].Status != domain.DeployReady || hist[0].DurationMS != 420 {
		t.Fatalf("ListDeployments = (%+v, %v)", hist, err)
	}

	// 6. Deleting topic cascades module and nulls task.topic_id
	if err := st.DeleteTopic(ctx, topic.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := st.GetModule(ctx, mod.ID); err == nil {
		t.Fatal("expected module deleted via ON DELETE CASCADE")
	}
	orphanTask, err := st.GetTask(ctx, agentTask.ID)
	if err != nil || orphanTask.TopicID != "" || orphanTask.ModuleID != "" {
		t.Fatalf("expected task topic_id/module_id cleared via ON DELETE SET NULL, got %+v err=%v", orphanTask, err)
	}
}
