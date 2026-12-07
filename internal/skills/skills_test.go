package skills_test

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestCreatorSkillsOfflineApproveAndUndo(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "weft.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	a1, err := st.CreateAsset(ctx, domain.Asset{
		Title: "Minimalist Glass Typography", Note: "Editorial grid layout inspiration",
		Stage: domain.StageSpark, SourceType: domain.SourceWeb, Rights: domain.RightsInternal,
	}, domain.BlobMeta{SHA256: strings.Repeat("a", 64), Size: 2048, MIME: "text/markdown", CreatedAt: time.Now().UTC()})
	if err != nil {
		t.Fatal(err)
	}

	idx := index.New()
	if err := idx.Hydrate(ctx, st); err != nil {
		t.Fatal(err)
	}
	eng := skills.NewEngine(st, idx, agent.NewCredentials(dir), nil)

	// Run auto-tagger skill -> must emit preview proposal without mutating asset yet!
	run, err := eng.Run(ctx, "auto-tagger", apitypes.RunSkillRequest{})
	if err != nil || run.Mode != "offline_fallback" || len(run.Proposals) == 0 {
		t.Fatalf("Run auto-tagger = (%+v, %v)", run, err)
	}
	before, _ := st.GetAsset(ctx, a1.ID)
	if len(before.Tags) != 0 {
		t.Fatalf("expected asset untagged before approval, got %+v", before.Tags)
	}

	// Approve & apply first tag_batch proposal
	appliedRun, changeID, _, err := eng.ApplyProposal(ctx, run.ID, run.Proposals[0].ID)
	if err != nil || appliedRun.AppliedCount != 1 || changeID == "" {
		t.Fatalf("ApplyProposal = (applied=%d chg=%q err=%v)", appliedRun.AppliedCount, changeID, err)
	}
	after, _ := st.GetAsset(ctx, a1.ID)
	if len(after.Tags) == 0 {
		t.Fatal("expected tags applied after approval")
	}

	// Undo via ChangeLog restores untagged state atomically!
	if _, _, err := st.UndoChange(ctx, changeID); err != nil {
		t.Fatalf("UndoChange: %v", err)
	}
	restored, _ := st.GetAsset(ctx, a1.ID)
	if len(restored.Tags) != 0 {
		t.Fatalf("expected 0 tags after undo, got %+v", restored.Tags)
	}

	// Verify realize-blueprint creates a Build project with weft://asset/ embed
	bpRun, err := eng.Run(ctx, "realize-blueprint", apitypes.RunSkillRequest{AssetIDs: []string{a1.ID}})
	if err != nil || !strings.Contains(bpRun.ResponseMarkdown, "weft://asset/"+a1.ID) || len(bpRun.Proposals) == 0 {
		t.Fatalf("realize-blueprint = (%+v, %v)", bpRun, err)
	}
	if _, _, _, err := eng.ApplyProposal(ctx, bpRun.ID, bpRun.Proposals[0].ID); err != nil {
		t.Fatalf("apply realize-blueprint: %v", err)
	}
	projs, _ := st.ListProjects(ctx, "")
	if len(projs) != 1 {
		t.Fatalf("expected 1 created project, got %d", len(projs))
	}
}
