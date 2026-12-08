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

func TestM10StoreACPEngineTranslationsAndTagPreviews(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	// 1. ACP Agents & Sessions
	agents, err := st.ListACPAgents(ctx)
	if err != nil || len(agents) != 1 || agents[0].Slug != "weft-byok" || !agents[0].Builtin {
		t.Fatalf("ListACPAgents = (%+v, %v)", agents, err)
	}
	custom, err := st.SaveACPAgent(ctx, domain.ACPAgent{
		Slug: "local-codex", Name: "Local Codex", Kind: domain.AgentKindHeadlessCLI,
		Command: "codex", Args: []string{"exec", "--json"}, SandboxMode: domain.SandboxReadOnly,
		MaxConcurrency: 2, TimeoutSec: 60, AllowedDirs: []string{"."}, EnvAllowlist: []string{"OPENAI_API_KEY"}, Enabled: true,
	})
	if err != nil || custom.ID == "" {
		t.Fatalf("SaveACPAgent = (%+v, %v)", custom, err)
	}
	if err := st.UpdateACPAgentHealth(ctx, custom.ID, "ready", "", time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteACPAgent(ctx, agents[0].ID); err == nil {
		t.Fatal("expected error deleting builtin agent")
	}

	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{
		AgentID: custom.ID, AgentSlug: custom.Slug, Title: "Test Session", Locale: "zh-CN", AssetIDs: []string{"ast_1"},
	})
	if err != nil || sess.ID == "" {
		t.Fatalf("CreateAgentSession = (%+v, %v)", sess, err)
	}
	msg, err := st.AppendAgentMessage(ctx, domain.AgentMessage{
		SessionID: sess.ID, Role: "assistant", ContentMarkdown: "Done", ProviderMode: "headless_cli",
		Proposals: []domain.AgentProposal{{ID: "prop_1", Kind: "tag_batch", Title: "Tag assets"}},
	})
	if err != nil || msg.ID == "" {
		t.Fatalf("AppendAgentMessage = (%+v, %v)", msg, err)
	}
	loadedSess, err := st.GetAgentSession(ctx, sess.ID)
	if err != nil || len(loadedSess.Messages) != 1 || len(loadedSess.Messages[0].Proposals) != 1 {
		t.Fatalf("GetAgentSession = (%+v, %v)", loadedSess, err)
	}

	// 2. Automation Rules & Runs
	rules, err := st.ListAutomationRules(ctx)
	if err != nil || len(rules) != 3 {
		t.Fatalf("expected 3 builtin rules, got %d err=%v", len(rules), err)
	}
	customRule, err := st.SaveAutomationRule(ctx, domain.AutomationRule{
		Slug: "custom-tagger", Name: "Custom Tagger", TriggerEvent: "vault.asset",
		FilterQuery: "source:web", ActionKind: domain.RuleActionAddTags, ActionConfig: map[string]any{"tags": []string{"web-clip"}}, Enabled: true,
	})
	if err != nil || customRule.ID == "" {
		t.Fatalf("SaveAutomationRule = (%+v, %v)", customRule, err)
	}
	if _, err := st.RecordAutomationRun(ctx, domain.AutomationRun{
		RuleID: customRule.ID, RuleName: customRule.Name, TriggerEvent: "vault.asset", TriggerRef: "ast_1", Status: "ok", Summary: "tagged", DurationMS: 12,
	}); err != nil {
		t.Fatal(err)
	}
	gotRule, err := st.GetAutomationRule(ctx, customRule.ID)
	if err != nil || gotRule.RunCount != 1 || gotRule.LastRunAt == "" {
		t.Fatalf("GetAutomationRule after run = (%+v, %v)", gotRule, err)
	}
	runs, err := st.ListAutomationRuns(ctx, customRule.ID, 10)
	if err != nil || len(runs) != 1 {
		t.Fatalf("ListAutomationRuns = (%+v, %v)", runs, err)
	}
	if err := st.DeleteAutomationRule(ctx, rules[0].ID); err == nil {
		t.Fatal("expected error deleting builtin rule")
	}

	// 3. Translations & Glossary
	tr, err := st.UpsertTranslation(ctx, domain.ContentTranslation{
		EntityType: "asset", EntityID: "ast_1", Locale: "zh-CN",
		Title: "中文标题", Summary: "中文摘要", SourceHash: "abc123", ProviderMode: "manual",
	})
	if err != nil || tr.Title != "中文标题" {
		t.Fatalf("UpsertTranslation = (%+v, %v)", tr, err)
	}
	trs, err := st.ListTranslations(ctx, "asset", "ast_1")
	if err != nil || len(trs) != 1 {
		t.Fatalf("ListTranslations = (%+v, %v)", trs, err)
	}
	gt, err := st.UpsertGlossaryTerm(ctx, domain.GlossaryTerm{
		SourceTerm: "Weft", TargetLocale: "zh-CN", TargetTerm: "Weft", Locked: true,
	})
	if err != nil || gt.ID == "" {
		t.Fatalf("UpsertGlossaryTerm = (%+v, %v)", gt, err)
	}
	terms, err := st.ListGlossaryTerms(ctx, "zh-CN")
	if err != nil || len(terms) != 1 {
		t.Fatalf("ListGlossaryTerms = (%+v, %v)", terms, err)
	}
	if err := st.DeleteGlossaryTerm(ctx, gt.ID); err != nil {
		t.Fatal(err)
	}

	// 4. Tag Previews & Tag Co-occurrence
	for i := 0; i < 5; i++ {
		sha := strings.Repeat(string(rune('a'+i)), 64)
		_, err := st.CreateAsset(ctx, domain.Asset{
			Title: "Visual " + string(rune('A'+i)), Stage: domain.StageCurated, Rating: 5 - i%3,
			SourceType: domain.SourceLocal, Rights: domain.RightsLicensed,
			Tags: []domain.AssetTag{{NS: "tag", Value: "swiss"}, {NS: "tag", Value: "editorial"}},
		}, domain.BlobMeta{
			SHA256: sha, Size: 1024, MIME: "image/png", MediaKind: "image",
			Palette: []string{"#F7F5F1", "#161616", "#D95D39"}, CreatedAt: time.Now().UTC(),
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	previews, err := st.TagPreviews(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if got := previews["swiss"]; len(got.Assets) != 4 || len(got.Palette) != 3 {
		t.Fatalf("TagPreviews(swiss) = %+v", got)
	}
	co, err := st.TagCooccurrence(ctx, 8)
	if err != nil || len(co) != 1 || co[0].TagA != "editorial" || co[0].TagB != "swiss" || co[0].Count != 5 {
		t.Fatalf("TagCooccurrence = (%+v, %v)", co, err)
	}
}
