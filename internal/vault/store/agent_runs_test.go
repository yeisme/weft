package store_test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

// A run written again, as a turn that is still finishing does, keeps what the person decided in between.
func TestSavingARunAgainKeepsWhatWasApplied(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	now := time.Now().UTC()
	run := domain.AgentRun{
		ID: "run_1", AgentID: "weft-byok", ContextKind: "creator_skill", ContextRef: "vault", Prompt: "p", Mode: "m", Status: "ok",
		Proposals: []domain.AgentProposal{{ID: "prop_1", Kind: "tag_batch"}}, CreatedAt: now, CompletedAt: now,
	}
	if err := st.SaveRun(ctx, run); err != nil {
		t.Fatal(err)
	}
	stale := run
	stale.Proposals = []domain.AgentProposal{{ID: "prop_1", Kind: "tag_batch"}}
	stored := run
	if err := st.MarkProposal(ctx, &stored, 0); err != nil {
		t.Fatal(err)
	}
	stale.Status, stale.ResponseMarkdown = "ok", "the rest of the answer"
	if err := st.SaveRun(ctx, stale); err != nil {
		t.Fatal(err)
	}
	got, err := st.Runs(ctx, "", "run_1", 1)
	if err != nil || len(got) != 1 {
		t.Fatal(got, err)
	}
	if got[0].AppliedCount != 1 || !got[0].Proposals[0].Applied {
		t.Fatalf("the applied proposal came back: count %d, %+v", got[0].AppliedCount, got[0].Proposals)
	}
	if got[0].ResponseMarkdown != "the rest of the answer" {
		t.Fatalf("the rest was not written: %q", got[0].ResponseMarkdown)
	}
}
