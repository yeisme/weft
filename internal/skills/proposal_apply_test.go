package skills_test

import (
	"context"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
)

func newProposalBench(t *testing.T) (context.Context, *store.Store, func(kind string, payload map[string]any) error) {
	t.Helper()
	ctx, dir := context.Background(), t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "weft.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	idx := index.New()
	if err := idx.Hydrate(ctx, st); err != nil {
		t.Fatal(err)
	}
	eng := skills.NewEngine(st, idx, agent.NewCredentials(dir), nil)
	n := 0
	return ctx, st, func(kind string, payload map[string]any) error {
		n++
		run := domain.AgentRun{
			ID: "run_" + store.NewULID(), AgentID: "weft-byok", ContextKind: "session", Mode: "live", Status: "succeeded", CreatedAt: time.Now().UTC(), CompletedAt: time.Now().UTC(),
			Proposals: []domain.AgentProposal{{ID: "prop_1", Kind: kind, Title: "From an agent", PatchPayload: payload}},
		}
		if err := st.SaveRun(ctx, run); err != nil {
			t.Fatal(err)
		}
		_, _, _, err := eng.ApplyProposal(ctx, run.ID, "prop_1")
		return err
	}
}

// Accepting "add this to the document" used to save the document empty: the proposal has only the new part.
func TestAcceptedAdditionStandsAtTheEndOfTheDocument(t *testing.T) {
	ctx, st, accept := newProposalBench(t)
	proj, err := st.CreateProject(ctx, domain.CreatorProject{Title: "发布计划", Stage: domain.ProjectBuilding, MarkdownDoc: "# 发布计划\n\n第一段。\n"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	text := func() string {
		cur, err := st.GetProject(ctx, proj.ID)
		if err != nil {
			t.Fatal(err)
		}
		return cur.MarkdownDoc
	}

	if err := accept("project_doc_patch", map[string]any{"action": "patch_doc", "project_id": proj.ID, "append_md": "## 下一步\n\n- [ ] 核对价格\n"}); err != nil {
		t.Fatal(err)
	}
	if got, want := text(), "# 发布计划\n\n第一段。\n\n## 下一步\n\n- [ ] 核对价格\n"; got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
	// What was there before can be brought back.
	revs, err := st.ListProjectRevisions(ctx, proj.ID)
	if err != nil || len(revs) != 1 || !strings.Contains(revs[0].MarkdownDoc, "第一段。") {
		t.Fatalf("revisions = (%+v, %v)", revs, err)
	}

	if err := accept("project_doc_patch", map[string]any{"project_id": proj.ID, "markdown_doc": "# 换了写法\n"}); err != nil || text() != "# 换了写法\n" {
		t.Fatalf("rewriting: %q, %v", text(), err)
	}
	if err := accept("project_doc_patch", map[string]any{"project_id": proj.ID}); err == nil || text() != "# 换了写法\n" {
		t.Fatalf("a proposal without a text must change nothing: %q, %v", text(), err)
	}
}

// Taking tags off and giving one another name were dropped in silence, and the answer was "applied".
func TestAcceptedChangeOfTagsTakesOffWhatItSays(t *testing.T) {
	ctx, st, accept := newProposalBench(t)
	asset, err := st.CreateAsset(ctx, domain.Asset{Title: "海报", Stage: domain.StageSpark, SourceType: domain.SourceWeb, Rights: domain.RightsInternal},
		domain.BlobMeta{SHA256: strings.Repeat("a", 64), Size: 10, MIME: "text/markdown", CreatedAt: time.Now().UTC()})
	if err != nil {
		t.Fatal(err)
	}
	tags := func() string {
		cur, err := st.GetAsset(ctx, asset.ID)
		if err != nil {
			t.Fatal(err)
		}
		names := make([]string, 0, len(cur.Tags))
		for _, tag := range cur.Tags {
			names = append(names, tag.Value)
		}
		return strings.Join(names, " ")
	}
	ids := []any{asset.ID}
	for _, step := range []struct {
		payload map[string]any
		want    string
	}{
		{map[string]any{"asset_ids": ids, "add_tags": []any{"draft", "poster"}}, "draft poster"},
		{map[string]any{"asset_ids": ids, "remove_tags": []any{"draft"}}, "poster"},
		{map[string]any{"asset_ids": ids, "rename_from": "poster", "rename_to": "print"}, "print"},
	} {
		if err := accept("tag_batch", step.payload); err != nil {
			t.Fatal(err)
		}
		if got := tags(); got != step.want {
			t.Fatalf("after %v: %q, want %q", step.payload, got, step.want)
		}
	}
}

func TestApplyProposalConcurrentDoubleApprovalRunsOnce(t *testing.T) {
	ctx, dir := context.Background(), t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "weft.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	idx := index.New()
	if err := idx.Hydrate(ctx, st); err != nil {
		t.Fatal(err)
	}
	eng := skills.NewEngine(st, idx, agent.NewCredentials(dir), nil)
	proj, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Draft", Stage: domain.ProjectBuilding, MarkdownDoc: "# Start\n"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	run := domain.AgentRun{
		ID: "run_" + store.NewULID(), AgentID: "weft-byok", ContextKind: "session", Mode: "live", Status: "succeeded",
		CreatedAt: time.Now().UTC(), CompletedAt: time.Now().UTC(),
		Proposals: []domain.AgentProposal{{
			ID:           "prop_once",
			Kind:         "project_doc_patch",
			Title:        "Append once",
			PatchPayload: map[string]any{"project_id": proj.ID, "append_md": "## Added once\n"},
		}},
	}
	if err := st.SaveRun(ctx, run); err != nil {
		t.Fatal(err)
	}

	const workers = 8
	var wg sync.WaitGroup
	errs := make(chan error, workers)
	for range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _, _, err := eng.ApplyProposal(ctx, run.ID, "prop_once")
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatalf("concurrent ApplyProposal error: %v", err)
		}
	}

	got, err := st.GetProject(ctx, proj.ID)
	if err != nil {
		t.Fatal(err)
	}
	if n := strings.Count(got.MarkdownDoc, "## Added once"); n != 1 {
		t.Fatalf("expected append once, got %d occurrences in %q", n, got.MarkdownDoc)
	}
}

func TestApplyProposalFailureAndRetry(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	eng := skills.NewEngine(st, nil, nil, nil)
	run := domain.AgentRun{ID: "run_retry", AgentID: "weft-byok", ContextKind: "session", Mode: "live", Status: "succeeded", Proposals: []domain.AgentProposal{{ID: "p", Kind: "external"}}}
	if err := st.SaveRun(ctx, run); err != nil {
		t.Fatal(err)
	}
	entered, release := make(chan struct{}), make(chan struct{})
	eng.SetProposalApplier(func(context.Context, domain.AgentProposal) (string, string, bool, error) {
		close(entered)
		<-release
		return "", "", true, context.Canceled
	})
	done := make(chan error, 1)
	go func() { _, _, _, err := eng.ApplyProposal(ctx, run.ID, "p"); done <- err }()
	select {
	case <-entered:
	case err := <-done:
		t.Fatal(err)
	}
	if err := st.SaveRun(ctx, run); err != nil {
		t.Fatal(err)
	}
	_, _, _, err = eng.ApplyProposal(ctx, run.ID, "p")
	close(release)
	if err == nil || <-done == nil {
		t.Fatal("premature success")
	}
	eng.SetProposalApplier(func(context.Context, domain.AgentProposal) (string, string, bool, error) {
		return "receipt", "", true, nil
	})
	r, id, _, err := eng.ApplyProposal(ctx, run.ID, "p")
	if err != nil || id != "receipt" || r.AppliedCount != 1 || !r.Proposals[0].Applied {
		t.Fatal(r, id, err)
	}
}

func TestApplyProposalReceiptFailureRollsBackDocument(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	project, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Document", MarkdownDoc: "Base"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	run := domain.AgentRun{ID: "run_receipt", AgentID: "weft-byok", ContextKind: "session", Mode: "live", Status: "succeeded", Proposals: []domain.AgentProposal{{ID: "patch", Kind: "project_doc_patch", PatchPayload: map[string]any{"project_id": project.ID, "append_md": "Added"}}}}
	if err := st.SaveRun(ctx, run); err != nil {
		t.Fatal(err)
	}
	if _, err := st.DB().ExecContext(ctx, `CREATE TRIGGER fault BEFORE UPDATE ON agent_runs WHEN NEW.applied_count>0 BEGIN SELECT RAISE(ABORT,'receipt'); END`); err != nil {
		t.Fatal(err)
	}
	eng := skills.NewEngine(st, nil, nil, nil)
	if _, _, _, err := eng.ApplyProposal(ctx, run.ID, "patch"); err == nil {
		t.Fatal("missing receipt error")
	}
	got, err := st.GetProject(ctx, project.ID)
	if err != nil || got.MarkdownDoc != "Base" || got.Revision != project.Revision {
		t.Fatal(got, err)
	}
	revisions, err := st.ListProjectRevisions(ctx, project.ID)
	if err != nil || len(revisions) != 0 {
		t.Fatal(revisions, err)
	}
	if _, err := st.DB().ExecContext(ctx, "DROP TRIGGER fault"); err != nil {
		t.Fatal(err)
	}
	result, _, _, err := eng.ApplyProposal(ctx, run.ID, "patch")
	if err != nil || result.AppliedCount != 1 {
		t.Fatal(result, err)
	}
}

func TestExternalReceiptRepairDoesNotReplay(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	run := domain.AgentRun{ID: "run_external", AgentID: "weft-byok", ContextKind: "session", Mode: "live", Status: "succeeded", Proposals: []domain.AgentProposal{{ID: "p", Kind: "external_mcp_call"}}}
	if err := st.SaveRun(ctx, run); err != nil {
		t.Fatal(err)
	}
	if _, err := st.DB().ExecContext(ctx, `CREATE TRIGGER fault BEFORE UPDATE ON agent_runs WHEN NEW.applied_count>0 BEGIN SELECT RAISE(ABORT,'receipt'); END`); err != nil {
		t.Fatal(err)
	}
	calls := 0
	apply := func() (domain.AgentRun, error) {
		eng := skills.NewEngine(st, nil, nil, nil)
		eng.SetProposalApplier(func(context.Context, domain.AgentProposal) (string, string, bool, error) {
			calls++
			return "", "done", true, nil
		})
		r, _, _, err := eng.ApplyProposal(ctx, run.ID, "p")
		return r, err
	}
	for range 2 {
		if _, err := apply(); err == nil || calls != 1 {
			t.Fatal(calls, err)
		}
	}
	if _, err := st.DB().ExecContext(ctx, "DROP TRIGGER fault"); err != nil {
		t.Fatal(err)
	}
	got, err := apply()
	if err != nil || calls != 1 || got.AppliedCount != 1 || !got.Proposals[0].Applied || got.Proposals[0].ReceiptPending || got.Proposals[0].Applying {
		t.Fatal(got, calls, err)
	}
}
