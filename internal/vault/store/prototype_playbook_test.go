package store_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestPrototypeAndPlaybookStoreCRUD(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer st.Close()

	// 1. Design system CRUD
	ds, err := st.CreateDesignSystem(ctx, domain.DesignSystem{
		Name:       "Swiss Editorial",
		Category:   "editorial",
		SourceKind: domain.DesignSourceBuiltin,
		DesignMD:   "# Swiss Editorial\n",
		TokensCSS:  ":root{--ds-bg:#FAF9F6;}",
		Tokens: domain.DesignTokens{
			ColorMode: "light",
			Colors:    map[string]string{"bg": "#FAF9F6", "ink": "#161513"},
		},
		IsDefault: true,
	})
	if err != nil {
		t.Fatalf("CreateDesignSystem: %v", err)
	}
	gotDS, err := st.GetDesignSystem(ctx, ds.Slug)
	if err != nil || gotDS.ID != ds.ID || !gotDS.IsDefault {
		t.Fatalf("GetDesignSystem: %+v err=%v", gotDS, err)
	}

	// 2. Prototype, screen, revision & annotation CRUD
	proto, err := st.CreatePrototype(ctx, domain.Prototype{
		Title:          "Fintech Onboarding",
		ArtifactKind:   domain.ArtifactPrototype,
		DeviceType:     domain.DeviceMobile,
		DesignSystemID: ds.ID,
		Tags:           []string{"feature:onboarding", "domain:fintech"},
	})
	if err != nil {
		t.Fatalf("CreatePrototype: %v", err)
	}
	sc, err := st.CreatePrototypeScreen(ctx, domain.PrototypeScreen{
		PrototypeID:    proto.ID,
		Title:          "Welcome",
		DeviceType:     domain.DeviceMobile,
		HTMLBlobSHA256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		States:         []string{"default", "loading"},
	})
	if err != nil {
		t.Fatalf("CreatePrototypeScreen: %v", err)
	}
	rev, err := st.CreatePrototypeRevision(ctx, domain.PrototypeRevision{
		PrototypeID:    proto.ID,
		ScreenID:       sc.ID,
		HTMLBlobSHA256: sc.HTMLBlobSHA256,
		Prompt:         "Initial draft",
		AgentSlug:      "weft-byok",
	})
	if err != nil || rev.RevisionNo != 1 {
		t.Fatalf("CreatePrototypeRevision: %+v err=%v", rev, err)
	}
	ann, err := st.CreatePrototypeAnnotation(ctx, domain.PrototypeAnnotation{
		PrototypeID:  proto.ID,
		ScreenID:     sc.ID,
		Selector:     "button.cta",
		ElementLabel: "Get Started",
		XPct:         50,
		YPct:         80,
		Body:         "Increase tap target height to 48px",
		Status:       domain.AnnotationQueued,
	})
	if err != nil || ann.Status != domain.AnnotationQueued {
		t.Fatalf("CreatePrototypeAnnotation: %+v err=%v", ann, err)
	}
	resolved, err := st.ResolveQueuedAnnotations(ctx, sc.ID, rev.ID)
	if err != nil || resolved != 1 {
		t.Fatalf("ResolveQueuedAnnotations = (%d, %v), want 1", resolved, err)
	}

	// 3. Pattern card, Prompt recipe, Taste rule, Distill inbox, Tag alias
	pat, err := st.CreatePatternCard(ctx, domain.PatternCard{
		Title:      "Pricing Tier Toggle",
		Summary:    "Monthly/Annual toggle with highlight badge",
		UserFlow:   []string{"Select billing period", "Compare 3 tiers", "Start trial"},
		Acceptance: []string{"Keyboard switchable", "Clear savings callout"},
		Tags:       []string{"feature:pricing", "domain:saas"},
		Rating:     5,
	})
	if err != nil {
		t.Fatalf("CreatePatternCard: %v", err)
	}
	pats, err := st.ListPatternCards(ctx, store.PlaybookFilter{Tag: "feature:pricing"})
	if err != nil || len(pats) != 1 || pats[0].ID != pat.ID {
		t.Fatalf("ListPatternCards: %+v err=%v", pats, err)
	}

	prm, err := st.CreatePromptRecipe(ctx, domain.PromptRecipe{
		Title:        "SaaS Landing Hero",
		Category:     domain.PromptCatPrototype,
		TemplateBody: "Design a hero for {{product}} targeting {{persona}}",
		Variables:    []domain.PromptVariable{{Name: "product", Default: "Weft"}, {Name: "persona", Default: "Designers"}},
		Tags:         []string{"feature:landing", "style:swiss-editorial"},
		Rating:       5,
	})
	if err != nil {
		t.Fatalf("CreatePromptRecipe: %v", err)
	}
	cnt, err := st.IncrementPromptRecipeUse(ctx, prm.ID)
	if err != nil || cnt != 1 {
		t.Fatalf("IncrementPromptRecipeUse = (%d, %v), want 1", cnt, err)
	}

	tr, err := st.CreateTasteRule(ctx, domain.TasteRule{
		Kind:        domain.TasteAvoid,
		Scope:       "global",
		Title:       "No neon purple glow",
		RuleText:    "Avoid purple/magenta glowing drop shadows on SaaS cards",
		Enabled:     true,
		PrivateOnly: true,
	})
	if err != nil {
		t.Fatalf("CreateTasteRule: %v", err)
	}
	publicRules, err := st.ListTasteRules(ctx, "global", true, false)
	if err != nil || len(publicRules) != 0 {
		t.Fatalf("private taste rule leaked into public list: %+v err=%v", publicRules, err)
	}
	allRules, err := st.ListTasteRules(ctx, "global", true, true)
	if err != nil || len(allRules) != 1 || allRules[0].ID != tr.ID {
		t.Fatalf("ListTasteRules(includePrivate=true): %+v err=%v", allRules, err)
	}

	inbox, err := st.CreateDistillInboxItem(ctx, domain.DistillInboxItem{
		ProposalKind:  domain.DistillPatternCard,
		TriggerSource: "prototype_realized",
		Title:         "OTP Verification Pattern",
		Payload:       map[string]any{"title": "OTP Verification"},
	})
	if err != nil {
		t.Fatalf("CreateDistillInboxItem: %v", err)
	}
	updInbox, err := st.UpdateDistillInboxStatus(ctx, inbox.ID, domain.DistillApproved, pat.ID)
	if err != nil || updInbox.Status != domain.DistillApproved || updInbox.CommittedRefID != pat.ID {
		t.Fatalf("UpdateDistillInboxStatus: %+v err=%v", updInbox, err)
	}

	if _, err := st.UpsertTagAlias(ctx, domain.TagAlias{AliasKey: "定价页", CanonicalKey: "feature:pricing", Locale: "zh-CN"}); err != nil {
		t.Fatalf("UpsertTagAlias: %v", err)
	}
	if got := st.ResolveTagAlias(ctx, "#定价页"); got != "feature:pricing" {
		t.Fatalf("ResolveTagAlias = %q, want feature:pricing", got)
	}
}
