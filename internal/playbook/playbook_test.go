package playbook_test

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/playbook"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestTaxonomyPromptRenderDistillReverseAndSynthesis(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(tmp, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	c, err := cas.New(tmp)
	if err != nil {
		t.Fatal(err)
	}
	svc := playbook.NewService(playbook.Config{Store: st, CAS: c})
	if err := svc.EnsureDefaults(ctx); err != nil {
		t.Fatal(err)
	}

	// 1. Bilingual 6-dim taxonomy normalization
	norm := playbook.NormalizeTags(ctx, st, []string{"#定价页", "pricing-page", "瑞士网格", "custom-spark"})
	if len(norm) != 3 || norm[0] != "feature:pricing" || norm[1] != "style:swiss-editorial" || norm[2] != "custom-spark" {
		t.Fatalf("NormalizeTags = %v", norm)
	}

	// 2. Parameterized prompt recipe render + usage counter
	rec, err := svc.CreatePromptRecipe(ctx, apitypes.CreatePromptRecipeRequest{
		Title:               "Checkout Flow Builder",
		Category:            "prototype",
		TemplateBody:        "Create a {{device:mobile|desktop}} checkout for {{brand}}.",
		NegativeConstraints: "No dark patterns",
		Tags:                []string{"结账流"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(rec.Tags) != 1 || rec.Tags[0] != "feature:checkout" {
		t.Fatalf("expected normalized tag feature:checkout, got %v", rec.Tags)
	}
	rendered, err := svc.RenderPromptRecipe(ctx, rec.ID, map[string]string{"brand": "Weft Pay"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(rendered.Rendered, "mobile checkout for Weft Pay") || !strings.Contains(rendered.Rendered, "No dark patterns") || rendered.UseCount != 1 {
		t.Fatalf("unexpected render output: %+v", rendered)
	}

	// 3. Taste Memory TASTE.md private vs public compilation
	privMD, err := svc.CompileTasteMD(ctx, "global", true)
	if err != nil || !strings.Contains(privMD, "No Generic AI Purple Glow") {
		t.Fatalf("CompileTasteMD(private=true): %q err=%v", privMD, err)
	}
	pubMD, err := svc.CompileTasteMD(ctx, "global", false)
	if err != nil || strings.Contains(pubMD, "No Generic AI Purple Glow") {
		t.Fatalf("private taste rule leaked into public TASTE.md: %q", pubMD)
	}

	// 4. Reverse prompt -> Distill Inbox -> Approve into durable PromptRecipe
	revRaw, err := svc.ReversePrompt(ctx, apitypes.ReversePromptRequest{Locale: "zh-CN"})
	if err != nil {
		t.Fatal(err)
	}
	inboxItem := revRaw.(domain.DistillInboxItem)
	approved, err := svc.ApproveInboxItem(ctx, inboxItem.ID)
	if err != nil || approved["committed_id"] == "" {
		t.Fatalf("ApproveInboxItem: %+v err=%v", approved, err)
	}

	// 5. Domain Playbook Synthesis -> Save as Build Project
	syn, err := svc.SynthesizePlaybook(ctx, apitypes.SynthesizePlaybookRequest{
		Tag:         "feature:pricing",
		SaveAsBuild: true,
		Locale:      "zh-CN",
	})
	if err != nil || syn.ProjectID == "" || syn.PatternCount == 0 || !strings.HasPrefix(syn.Markdown, "# pricing 合集\n\n## 模式\n\n### ") {
		t.Fatalf("SynthesizePlaybook: %+v err=%v", syn, err)
	}
}

func TestInboxAtomicApproval(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	svc := playbook.NewService(playbook.Config{Store: st})
	item, err := st.CreateDistillInboxItem(ctx, domain.DistillInboxItem{Title: "Atomic", ProposalKind: domain.DistillPatternCard})
	if err != nil {
		t.Fatal(err)
	}
	db := st.DB()
	if _, err := db.Exec("CREATE TRIGGER fault BEFORE UPDATE ON distill_inbox BEGIN SELECT RAISE(ABORT,'fail'); END"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ApproveInboxItem(ctx, item.ID); err == nil {
		t.Fatal("approval must fail")
	}
	if _, err := db.Exec("DROP TRIGGER fault"); err != nil {
		t.Fatal(err)
	}
	ids := make(chan any, 8)
	for range 8 {
		go func() {
			out, err := svc.ApproveInboxItem(ctx, item.ID)
			if err != nil {
				t.Error(err)
			}
			ids <- out["committed_id"]
		}()
	}
	first := <-ids
	for range 7 {
		if got := <-ids; got != first || got == nil {
			t.Fatal(got, first)
		}
	}
	var n int
	if err := db.QueryRow("SELECT count(*) FROM pattern_cards WHERE title='Atomic'").Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	if _, err := st.UpdateDistillInboxStatus(ctx, item.ID, domain.DistillDismissed, ""); err == nil {
		t.Fatal("dismissed approved item")
	}
}
