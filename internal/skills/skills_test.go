package skills_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func mustTag(t *testing.T, raw string) domain.AssetTag {
	t.Helper()
	tg, err := domain.ParseTag(raw)
	if err != nil {
		t.Fatalf("ParseTag(%q): %v", raw, err)
	}
	return tg
}

func seedTaggedAsset(t *testing.T, ctx context.Context, st *store.Store, idx *index.Engine, title, note string, tags ...string) domain.Asset {
	t.Helper()
	parsed := make([]domain.AssetTag, 0, len(tags))
	for _, raw := range tags {
		parsed = append(parsed, mustTag(t, raw))
	}
	sha := fmt.Sprintf("%064x", len(title)*7919+len(note)*31+len(tags)*17)
	a, err := st.CreateAsset(ctx, domain.Asset{
		Title: title, Note: note, Stage: domain.StageSpark, SourceType: domain.SourceWeb, Rights: domain.RightsInternal, Tags: parsed,
	}, domain.BlobMeta{SHA256: sha, Size: 1024, MIME: "text/markdown", CreatedAt: time.Now().UTC()})
	if err != nil {
		t.Fatalf("CreateAsset(%q): %v", title, err)
	}
	idx.SyncAssetFromStore(ctx, st, a.ID)
	return a
}

func findGroup(res skills.TagClassifyResult, domainKey string) (skills.TagGroupSuggestion, bool) {
	for _, g := range res.ProposedGroups {
		if g.ID == "grp_"+domainKey {
			return g, true
		}
	}
	return skills.TagGroupSuggestion{}, false
}

func TestClassifyTagsOfflineSemanticGroupsMergesAndUntagged(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "weft.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	idx := index.New()
	if err := idx.Hydrate(ctx, st); err != nil {
		t.Fatal(err)
	}
	eng := skills.NewEngine(st, idx, agent.NewCredentials(dir), nil)

	// Visual / design cluster (with a plural + a separator variant + a prefix synonym)
	seedTaggedAsset(t, ctx, st, idx, "Editorial grid layout", "typography and spacing", "design", "typography")
	seedTaggedAsset(t, ctx, st, idx, "Design systems", "tokens", "designs")
	seedTaggedAsset(t, ctx, st, idx, "UI kit", "components", "ui")
	seedTaggedAsset(t, ctx, st, idx, "UI design spec", "components", "ui-design")
	// Audio cluster
	seedTaggedAsset(t, ctx, st, idx, "Lo-fi ambient loop", "background music", "music", "ambient")
	// Code cluster (namespaced + structural tags must NOT seed groups)
	seedTaggedAsset(t, ctx, st, idx, "Go CLI helper", "golang tool", "code", "golang", "site:github", "wide")
	// Already-grouped tag must be left alone by group proposals
	if _, err := st.CreateTagGroup(ctx, "My Research", "#3a8753"); err != nil {
		t.Fatal(err)
	}
	groups, _ := st.ListTagGroups(ctx)
	if _, err := st.UpsertTagMeta(ctx, "research", &groups[0].ID, nil, nil); err != nil {
		t.Fatal(err)
	}
	seedTaggedAsset(t, ctx, st, idx, "Field research notes", "interviews", "research")
	// Untagged assets: one with an existing-tag keyword, one with a brand new keyword
	seedTaggedAsset(t, ctx, st, idx, "Typography inspiration board", "grid rhythm poster")
	seedTaggedAsset(t, ctx, st, idx, "Baking sourdough", "starter culture hydration")

	res, err := eng.ClassifyTags(ctx, skills.TagClassifyRequest{SkipLLM: true})
	if err != nil {
		t.Fatalf("ClassifyTags: %v", err)
	}
	if res.Summary.Mode != "offline_fallback" || res.Summary.Locale != "en" {
		t.Fatalf("expected offline en result, got %+v", res.Summary)
	}
	if res.Summary.TotalTags == 0 {
		t.Fatalf("summary total_tags not populated: %+v", res.Summary)
	}
	if res.Summary.UntaggedAssets != 2 || res.Summary.TaggedAssets != 7 {
		t.Fatalf("expected 7 tagged / 2 untagged, got %+v", res.Summary)
	}
	if res.Summary.GroupedTags != 1 || res.Summary.UngroupedTags != res.Summary.TotalTags-1 {
		t.Fatalf("expected exactly one pre-grouped tag, got %+v", res.Summary)
	}

	// Domain groups: Visual, Audio, Code — each with its Weft paper swatch colour.
	visual, ok := findGroup(res, "visual")
	if !ok || visual.Color != skills.DomainColorVisual || visual.Name != "Visual & Design" || visual.NameZH != "视觉与设计" {
		t.Fatalf("visual group = %+v (ok=%v)", visual, ok)
	}
	if !containsAll(visual.TagKeys, "design", "typography", "ui-design") {
		t.Fatalf("visual group should include design/typography/ui-design, got %v", visual.TagKeys)
	}
	// Tags slated to be merged away (`designs` plural, `ui` synonym of `ui-design`) must
	// not be proposed for group membership — they are about to disappear.
	if containsAll(visual.TagKeys, "designs") || containsAll(visual.TagKeys, "ui") {
		t.Fatalf("merge sources must be excluded from group membership: %v", visual.TagKeys)
	}
	if visual.AssetCount != 3 || visual.TagCount != 3 {
		t.Fatalf("visual group should sum member usage (3 members × 1 use), got %+v", visual)
	}
	audio, ok := findGroup(res, "audio")
	if !ok || audio.Color != skills.DomainColorAudio || !containsAll(audio.TagKeys, "music", "ambient") {
		t.Fatalf("audio group = %+v (ok=%v)", audio, ok)
	}
	code, ok := findGroup(res, "code")
	if !ok || code.Color != skills.DomainColorCode || !containsAll(code.TagKeys, "code", "golang") {
		t.Fatalf("code group = %+v (ok=%v)", code, ok)
	}
	if containsAll(code.TagKeys, "site:github", "wide") {
		t.Fatalf("namespaced/structural tags must not seed groups: %v", code.TagKeys)
	}
	// Workflow domain exists as a cluster but `research` is already grouped → no proposal with research
	if wf, ok := findGroup(res, "workflow"); ok && containsAll(wf.TagKeys, "research") {
		t.Fatalf("already-grouped tag research must be excluded: %v", wf.TagKeys)
	}

	// Merges: plural `designs`→`design`, synonym `ui`↔`ui-design`, prefix `golang`↔`go` is n/a (no `go` tag).
	merges := map[string]skills.TagMergeSuggestion{}
	for _, m := range res.ProposedMerges {
		merges[m.Target+"<-"+strings.Join(m.Sources, "+")] = m
	}
	if m, ok := merges["design<-designs"]; !ok || m.Kind != "plural" || m.Affected != 2 {
		t.Fatalf("expected plural merge designs→design (affected 2), got %+v (ok=%v)", m, ok)
	}
	if m, ok := merges["ui-design<-ui"]; !ok || m.Kind != "synonym" || m.Affected != 2 {
		t.Fatalf("expected synonym merge ui→ui-design, got %+v (ok=%v)", m, ok)
	}
	// Determinism: same input → byte-identical output
	again, err := eng.ClassifyTags(ctx, skills.TagClassifyRequest{SkipLLM: true})
	if err != nil {
		t.Fatal(err)
	}
	a, _ := json.Marshal(res.ProposedGroups)
	b, _ := json.Marshal(again.ProposedGroups)
	if string(a) != string(b) {
		t.Fatalf("group proposals not deterministic:\n%s\n%s", a, b)
	}

	// Untagged asset proposals reuse existing vault tags first; the unrelated one gets a fresh keyword tag.
	if len(res.ProposedAssetTags) != 2 {
		t.Fatalf("expected 2 asset tag proposals, got %d (%+v)", len(res.ProposedAssetTags), res.ProposedAssetTags)
	}
	var typography, baking skills.AssetTagSuggestion
	for _, at := range res.ProposedAssetTags {
		if strings.Contains(strings.ToLower(at.Title), "typography") {
			typography = at
		}
		if strings.Contains(strings.ToLower(at.Title), "baking") {
			baking = at
		}
	}
	if len(typography.Tags) == 0 || typography.Tags[0] != "typography" || typography.Reason != "matched existing vault tags" {
		t.Fatalf("typography asset should reuse #typography first, got %+v", typography)
	}
	if len(baking.Tags) == 0 || !containsAll(baking.Tags, "sourdough") || baking.Reason != "derived from title & content keywords" {
		t.Fatalf("baking asset should get fresh keyword tags incl. sourdough, got %+v", baking)
	}
	for _, at := range res.ProposedAssetTags {
		if at.ID != "asset:"+at.AssetID || len(at.Tags) > 3 || at.Source != "heuristic" {
			t.Fatalf("malformed asset suggestion %+v", at)
		}
	}

	// zh-CN locale switches group names (English name kept on Name for the UI badge)
	zh, err := eng.ClassifyTags(ctx, skills.TagClassifyRequest{SkipLLM: true, Locale: "zh-CN"})
	if err != nil || zh.Summary.Locale != "zh-CN" {
		t.Fatalf("zh classify = (%+v, %v)", zh.Summary, err)
	}
	if zv, ok := findGroup(zh, "visual"); !ok || zv.Name != "视觉与设计" {
		t.Fatalf("zh visual group name = %q", zv.Name)
	}

	// Reusing an existing group with the domain's name → ExistingGroupID populated, no duplicate proposed
	if _, err := st.CreateTagGroup(ctx, "Audio & Music", "#abcdef0"); err != nil {
		t.Fatal(err)
	}
	res2, err := eng.ClassifyTags(ctx, skills.TagClassifyRequest{SkipLLM: true})
	if err != nil {
		t.Fatal(err)
	}
	audio2, _ := findGroup(res2, "audio")
	if audio2.ExistingGroupID == "" || audio2.ExistingName != "Audio & Music" {
		t.Fatalf("expected existing Audio & Music group to be reused, got %+v", audio2)
	}

	// Empty vault: zero proposals, no error
	dir2 := t.TempDir()
	st2, err := store.Open(ctx, filepath.Join(dir2, "weft.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st2.Close()
	empty, err := skills.NewEngine(st2, index.New(), nil, nil).ClassifyTags(ctx, skills.TagClassifyRequest{SkipLLM: true})
	if err != nil || len(empty.ProposedGroups) != 0 || len(empty.ProposedMerges) != 0 || len(empty.ProposedAssetTags) != 0 || empty.Summary.TotalTags != 0 {
		t.Fatalf("empty vault classify = (%+v, %v)", empty, err)
	}
	// Nil engine → daemon-required error rather than panic
	if _, err := (*skills.Engine)(nil).ClassifyTags(ctx, skills.TagClassifyRequest{}); err == nil {
		t.Fatal("expected error from nil engine")
	}
}

func uniqueKeys(res skills.TagClassifyResult) []string {
	seen := map[string]bool{}
	for _, g := range res.ProposedGroups {
		for _, k := range g.TagKeys {
			seen[k] = true
		}
	}
	out := make([]string, 0, len(seen))
	for k := range seen {
		out = append(out, k)
	}
	return out
}

func containsAll(hay []string, needles ...string) bool {
	set := map[string]bool{}
	for _, h := range hay {
		set[h] = true
	}
	for _, n := range needles {
		if !set[n] {
			return false
		}
	}
	return true
}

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

// TestClassifyTagsLLMEnrichmentAndCleanFallback proves the two sides of the
// provider contract: a well-formed JSON reply is folded in (Mode=live_llm) with
// invented tag keys / unknown assets dropped, while a broken or unreachable
// provider leaves the offline result byte-identical and never errors.
func TestClassifyTagsLLMEnrichmentAndCleanFallback(t *testing.T) {
	ctx := context.Background()
	newFixture := func(t *testing.T) (*skills.Engine, *store.Store, string) {
		t.Helper()
		dir := t.TempDir()
		st, err := store.Open(ctx, filepath.Join(dir, "weft.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = st.Close() })
		idx := index.New()
		if err := idx.Hydrate(ctx, st); err != nil {
			t.Fatal(err)
		}
		seedTaggedAsset(t, ctx, st, idx, "Poster study", "grid", "poster", "typography")
		seedTaggedAsset(t, ctx, st, idx, "Night drive mix", "synthwave", "music")
		seedTaggedAsset(t, ctx, st, idx, "Cassette label scan", "sleeve", "cassette")
		untagged := seedTaggedAsset(t, ctx, st, idx, "Synthwave cassette sleeve", "retro sunset gradient")
		return skills.NewEngine(st, idx, agent.NewCredentials(dir), nil), st, untagged.ID
	}

	// --- Happy path: provider returns strict JSON ---------------------------------
	var calls atomic.Int32
	untaggedID := ""
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var body struct {
			Model    string                           `json:"model"`
			Messages []struct{ Role, Content string } `json:"messages"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if r.URL.Path != "/v1/chat/completions" || body.Model != "test-model" || len(body.Messages) != 2 {
			t.Errorf("unexpected request: %s model=%q msgs=%d", r.URL.Path, body.Model, len(body.Messages))
		}
		// Two groups: one that folds into the heuristic Visual & Design cluster (same tags),
		// one genuinely new (cassette matches no built-in domain). Wrapped in markdown
		// fences with leading prose on purpose — the parser must cope.
		reply := "Sure! Here is the plan:\n```json\n" + `{"groups":[{"name":"Typography Corner","tags":["poster","typography","does-not-exist"]},{"name":"Retro Objects","tags":["cassette"]}],"asset_tags":[{"asset_id":"` + untaggedID + `","tags":["music","Poster"]},{"asset_id":"asset_unknown","tags":["x"]}]}` + "\n```"
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":` + mustJSONQuote(reply) + `}}]}`))
	}))
	defer srv.Close()

	eng, st, uid := newFixture(t)
	untaggedID = uid
	if err := st.SaveProvider(ctx, store.ProviderRecord{AgentProvider: domain.AgentProvider{
		ID: "prov_local", Name: "Local", Kind: "openai_compatible", BaseURL: srv.URL + "/v1", DefaultModel: "test-model", IsDefault: true,
	}}); err != nil {
		t.Fatal(err)
	}
	// openai_compatible + empty key is allowed by tryCompleteLLM; exercise it explicitly.

	res, err := eng.ClassifyTags(ctx, skills.TagClassifyRequest{})
	if err != nil {
		t.Fatalf("ClassifyTags with live provider: %v", err)
	}
	if calls.Load() != 1 {
		t.Fatalf("expected exactly one provider call, got %d", calls.Load())
	}
	if res.Summary.Mode != "live_llm" || res.Summary.Provider != "Local" {
		t.Fatalf("expected live_llm mode with provider name, got %+v", res.Summary)
	}
	var retro *skills.TagGroupSuggestion
	for i := range res.ProposedGroups {
		if res.ProposedGroups[i].Name == "Retro Objects" {
			retro = &res.ProposedGroups[i]
		}
	}
	if retro == nil || retro.Source != "llm" || !containsAll(retro.TagKeys, "cassette") || containsAll(retro.TagKeys, "does-not-exist") {
		t.Fatalf("LLM group should keep only known tags, got %+v", retro)
	}
	if retro.AssetCount != 1 || retro.Color == "" {
		t.Fatalf("LLM group should carry asset count + swatch, got %+v", retro)
	}
	// An LLM group overlapping a heuristic cluster folds into it instead of duplicating.
	for _, g := range res.ProposedGroups {
		if g.Name == "Typography Corner" {
			t.Fatalf("overlapping LLM group should fold into Visual & Design, got %+v", g)
		}
	}
	// Heuristic groups are still present alongside the LLM one.
	if v, ok := findGroup(res, "visual"); !ok || !containsAll(v.TagKeys, "poster", "typography") {
		t.Fatalf("heuristic visual group missing after LLM merge: %+v", res.ProposedGroups)
	}
	var uidSug *skills.AssetTagSuggestion
	for i := range res.ProposedAssetTags {
		if res.ProposedAssetTags[i].AssetID == untaggedID {
			uidSug = &res.ProposedAssetTags[i]
		}
	}
	if uidSug == nil || !containsAll(uidSug.Tags, "music", "poster") || uidSug.Source != "llm" {
		t.Fatalf("LLM asset tags should lead the merged suggestion (lowercased), got %+v", uidSug)
	}
	for _, at := range res.ProposedAssetTags {
		if at.AssetID == "asset_unknown" {
			t.Fatalf("unknown asset must be dropped: %+v", at)
		}
	}
	if len(uidSug.Tags) > 3 {
		t.Fatalf("asset suggestion exceeds 3 tags: %v", uidSug.Tags)
	}

	// SkipLLM must not touch the network even with a provider configured.
	before := calls.Load()
	if _, err := eng.ClassifyTags(ctx, skills.TagClassifyRequest{SkipLLM: true}); err != nil || calls.Load() != before {
		t.Fatalf("SkipLLM must stay offline (err=%v calls=%d)", err, calls.Load()-before)
	}

	// --- Fallback 1: provider returns HTTP 500 ------------------------------------
	broken := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer broken.Close()
	if err := st.SaveProvider(ctx, store.ProviderRecord{AgentProvider: domain.AgentProvider{
		ID: "prov_broken", Name: "Broken", Kind: "openai_compatible", BaseURL: broken.URL, DefaultModel: "m",
	}}); err != nil {
		t.Fatal(err)
	}
	offline, err := eng.ClassifyTags(ctx, skills.TagClassifyRequest{SkipLLM: true})
	if err != nil {
		t.Fatal(err)
	}
	fallback, err := eng.ClassifyTags(ctx, skills.TagClassifyRequest{ProviderID: "prov_broken"})
	if err != nil {
		t.Fatalf("provider failure must not surface as error: %v", err)
	}
	if fallback.Summary.Mode != "offline_fallback" || fallback.Summary.Provider != "" {
		t.Fatalf("expected offline fallback, got %+v", fallback.Summary)
	}
	a, _ := json.Marshal(offline.ProposedGroups)
	b, _ := json.Marshal(fallback.ProposedGroups)
	if string(a) != string(b) {
		t.Fatalf("fallback groups differ from offline:\\n%s\\n%s", a, b)
	}

	// --- Fallback 2: provider returns garbage JSON ---------------------------------
	garbage := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"I cannot help with that."}}]}`))
	}))
	defer garbage.Close()
	if err := st.SaveProvider(ctx, store.ProviderRecord{AgentProvider: domain.AgentProvider{
		ID: "prov_garbage", Name: "Garbage", Kind: "openai_compatible", BaseURL: garbage.URL, DefaultModel: "m",
	}}); err != nil {
		t.Fatal(err)
	}
	g, err := eng.ClassifyTags(ctx, skills.TagClassifyRequest{ProviderID: "prov_garbage"})
	if err != nil || g.Summary.Mode != "offline_fallback" {
		t.Fatalf("garbage reply must fall back cleanly: (%+v, %v)", g.Summary, err)
	}
	if len(g.ProposedAssetTags) != 1 || g.ProposedAssetTags[0].Source != "heuristic" {
		t.Fatalf("garbage reply must not touch heuristic asset tags: %+v", g.ProposedAssetTags)
	}
	if len(g.ProposedGroups) != len(offline.ProposedGroups) {
		t.Fatalf("garbage reply must not add groups: %d vs %d", len(g.ProposedGroups), len(offline.ProposedGroups))
	}
}

func mustJSONQuote(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

// TestBuildMergeSuggestionsVariants is a focused table test for the
// normalization detectors (case / separator / plural / prefix / synonym).
func TestBuildMergeSuggestionsVariants(t *testing.T) {
	counts := map[string]int{"ui-design": 5, "ui": 2, "designs": 1, "design": 4, "design_system": 2, "Design": 1, "site:GitHub": 1, "site:github": 3, "research": 2, "ideas": 1, "idea": 3}
	keys := make([]string, 0, len(counts))
	for k := range counts {
		keys = append(keys, k)
	}
	// Only lowercase-canonical keys reach the index in practice; feed mixed-case to prove the detector anyway.
	out := skills.BuildMergeSuggestions(keys, counts)
	byTarget := map[string][]string{}
	for _, m := range out {
		byTarget[m.Target] = append(byTarget[m.Target], m.Sources...)
	}
	if !containsAll(byTarget["design"], "designs", "design_system") {
		t.Fatalf("design should absorb plural + separator variants, got %v", byTarget)
	}
	if !containsAll(byTarget["ui-design"], "ui") {
		t.Fatalf("ui → ui-design synonym missing: %v", byTarget)
	}
	if !containsAll(byTarget["idea"], "ideas") {
		t.Fatalf("ideas → idea plural missing: %v", byTarget)
	}
	// Target = more-used key; `Design` (1) is the case variant of `design` (4).
	if !containsAll(byTarget["design"], "Design") {
		t.Fatalf("case variant Design should merge into design: %v", byTarget)
	}
	for _, m := range out {
		if containsAll(m.Sources, m.Target) || len(m.Sources) == 0 {
			t.Fatalf("merge must never include its target or be empty: %+v", m)
		}
		if m.Affected < 2 {
			t.Fatalf("affected should count target + sources: %+v", m)
		}
	}
}
