package httpapi_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestM10ACPEngineTranslationsBilingualShowcaseAndCraft(t *testing.T) {
	srv, _ := newTestServer(t)

	// 1. Seed Chinese starter workspace -> verify automatic English counterpart translations
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=zh-CN", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("starter:seed zh-CN -> %d: %s", rec.Code, rec.Body.String())
	}
	var seedResp struct {
		Seeded             bool   `json:"seeded"`
		Locale             string `json:"locale"`
		AssetCount         int    `json:"asset_count"`
		ProjectCount       int    `json:"project_count"`
		TranslationsSeeded int    `json:"translations_seeded"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &seedResp); err != nil || !seedResp.Seeded || seedResp.Locale != "zh-CN" || seedResp.TranslationsSeeded < 11 {
		t.Fatalf("unexpected zh-CN seed response: %+v (%s)", seedResp, rec.Body.String())
	}

	// 2. GET /api/v1/tags returns preview_assets (up to 4) + palette
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/tags", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/tags -> %d: %s", rec.Code, rec.Body.String())
	}
	var tagsResp apitypes.ListTagsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &tagsResp)
	foundPreview := false
	for _, tg := range tagsResp.Items {
		if len(tg.PreviewAssets) > 0 {
			foundPreview = true
			if len(tg.PreviewAssets) > 4 {
				t.Fatalf("tag %s exceeded 4 preview assets: %d", tg.Key, len(tg.PreviewAssets))
			}
		}
	}
	if !foundPreview {
		t.Fatalf("expected preview_assets on GET /api/v1/tags, got %+v", tagsResp.Items)
	}

	// 3. GET /api/v1/insights?locale=zh-CN returns tag_cooccurrence & Chinese next_actions
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/insights?locale=zh-CN", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/insights?locale=zh-CN -> %d: %s", rec.Code, rec.Body.String())
	}
	var insZH apitypes.CreatorInsightsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &insZH)
	if len(insZH.TagCooccurrence) == 0 || len(insZH.Distribution.TagCooccurrence) == 0 {
		t.Fatalf("expected tag_cooccurrence in insights: %+v", insZH)
	}
	for _, act := range insZH.Funnel.NextActions {
		if strings.Contains(act.Title, "ready for") || strings.Contains(act.Title, "untouched") {
			t.Fatalf("English leaked into zh-CN next_actions: %+v", act)
		}
	}

	// 4. Localized Chinese skill execution -> zero English leaks in markdown/proposals
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/skills/realize-blueprint:run", "test-token", map[string]any{
		"locale": "zh-CN",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("skills/realize-blueprint:run -> %d: %s", rec.Code, rec.Body.String())
	}
	var skillRun apitypes.SkillRunDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &skillRun)
	if !strings.Contains(skillRun.ResponseMarkdown, "关联参考素材") || len(skillRun.Proposals) == 0 || !strings.Contains(skillRun.Proposals[0].Title, "创作蓝图") {
		t.Fatalf("expected localized zh-CN skill output: %+v", skillRun)
	}

	// 5. Bilingual storefront HTML (?locale=zh-CN, ?locale=en, ?locale=bilingual)
	projRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects?stage=monetized", "", nil)
	var projList apitypes.ListProjectsResponse
	_ = json.Unmarshal(projRec.Body.Bytes(), &projList)
	packID := projList.Items[0].ID

	biRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects/"+packID+"/showcase.html?locale=bilingual", "", nil)
	if biRec.Code != http.StatusOK {
		t.Fatalf("showcase bilingual -> %d", biRec.Code)
	}
	biHTML := biRec.Body.String()
	for _, want := range []string{"weft-lang-zh", "weft-lang-en", "瑞士编辑设计工具包", "Editorial Design Kit Pack", "包含素材", "Included Assets", "中", "EN"} {
		if !strings.Contains(biHTML, want) {
			t.Errorf("bilingual showcase missing %q", want)
		}
	}
	if strings.Contains(biHTML, "<script>") || strings.Contains(biHTML, "/Users/") {
		t.Fatalf("bilingual showcase contains forbidden script or host path")
	}

	// 6. Translations & Glossary API + token preservation + staleness detection
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/glossary", "test-token", map[string]any{
		"source_term": "Weft", "target_locale": "en", "target_term": "Weft", "locked": true,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/glossary -> %d: %s", rec.Code, rec.Body.String())
	}
	var glTerm apitypes.GlossaryTermDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &glTerm)

	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/translations/project/"+packID, "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/translations/project -> %d: %s", rec.Code, rec.Body.String())
	}
	var trList apitypes.ListTranslationsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &trList)
	if len(trList.Items) == 0 || trList.Items[0].Locale != "en" || trList.Items[0].Stale {
		t.Fatalf("expected fresh seeded EN translation for zh-CN starter project, got %+v", trList)
	}

	// Edit source project summary -> existing EN translation becomes stale!
	_ = doJSONReq(t, srv, http.MethodPatch, "/api/v1/projects/"+packID, "test-token", map[string]any{"summary": "更新后的中文简介"})
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/translations/project/"+packID, "", nil)
	_ = json.Unmarshal(rec.Body.Bytes(), &trList)
	if len(trList.Items) == 0 || !trList.Items[0].Stale {
		t.Fatalf("expected stale=true after editing source summary, got %+v", trList)
	}

	// Run token-preserving translation on free markdown with code fence & weft://asset/
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/translate:run", "test-token", map[string]any{
		"target_locale": "zh-CN",
		"markdown_doc":  "See weft://asset/ast_KEEP1 and `inline_code`\n\n```go\nfmt.Println(\"keep\")\n```\n",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/translate:run -> %d: %s", rec.Code, rec.Body.String())
	}
	var trRun apitypes.TranslateRunResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &trRun)
	if trRun.PreservedTokens < 3 || !strings.Contains(trRun.MarkdownDoc, "weft://asset/ast_KEEP1") || !strings.Contains(trRun.MarkdownDoc, "```go\nfmt.Println(\"keep\")\n```") {
		t.Fatalf("token preservation failed: %+v", trRun)
	}
	_ = doJSONReq(t, srv, http.MethodDelete, "/api/v1/glossary/"+glTerm.ID, "test-token", nil)

	// 7. ACP Agents & Sessions lifecycle
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/acp/agents", "", nil)
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), "/Users/") {
		t.Fatalf("GET /api/v1/acp/agents -> %d (leaked host path?): %s", rec.Code, rec.Body.String())
	}
	var acpList apitypes.ListACPAgentsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &acpList)
	if len(acpList.Items) != 1 || acpList.Items[0].Slug != "weft-byok" || len(acpList.Discovered) != 3 {
		t.Fatalf("unexpected ACP agents list: %+v", acpList)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/agents/weft-byok:health", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/acp/agents/weft-byok:health -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", "test-token", map[string]any{
		"agent_slug": "weft-byok", "locale": "zh-CN", "query": "type:image",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/agent/sessions -> %d: %s", rec.Code, rec.Body.String())
	}
	var sess apitypes.AgentSessionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &sess)
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", "test-token", map[string]any{
		"prompt": "梳理图片参考", "locale": "zh-CN",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST session:prompt -> %d: %s", rec.Code, rec.Body.String())
	}
	var promptResp apitypes.AgentPromptResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &promptResp)
	if promptResp.Message == nil || promptResp.Session.Status != "completed" {
		t.Fatalf("unexpected prompt response: %+v", promptResp)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":cancel", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST session:cancel -> %d: %s", rec.Code, rec.Body.String())
	}

	// 8. Dynamic Automation Engine rules, dry-run test, runs, and reload
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/engine/rules", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/engine/rules -> %d: %s", rec.Code, rec.Body.String())
	}
	var rulesList apitypes.ListAutomationRulesResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &rulesList)
	if len(rulesList.Items) < 3 {
		t.Fatalf("expected 3 builtin rules, got %+v", rulesList)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/engine/rules/high-rated-translate-en:test", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST rule:test -> %d: %s", rec.Code, rec.Body.String())
	}
	var dryRun apitypes.AutomationRuleTestResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &dryRun)
	if dryRun.MatchedCount < 5 || len(dryRun.SampleAssetIDs) == 0 || !strings.Contains(dryRun.PlannedAction, "auto_translate") {
		t.Fatalf("unexpected rule dry-run: %+v", dryRun)
	}
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/engine/runs", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/engine/runs -> %d", rec.Code)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/engine:reload", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/engine:reload -> %d: %s", rec.Code, rec.Body.String())
	}
	_ = os.MkdirAll(filepath.Join(t.TempDir(), "noop"), 0o755)
}
