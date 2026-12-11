package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// providerRecord registers an openai-compatible provider pointing at a test server.
func providerRecord(id, name, baseURL string) store.ProviderRecord {
	now := time.Now().UTC()
	return store.ProviderRecord{AgentProvider: domain.AgentProvider{
		ID: id, Name: name, Kind: "openai_compatible", BaseURL: baseURL, DefaultModel: "test-model", IsDefault: true, CreatedAt: now, UpdatedAt: now,
	}}
}

// --- fixtures ---------------------------------------------------------------------

type classifyGroupDTO struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	NameZH          string   `json:"name_zh"`
	Color           string   `json:"color"`
	TagKeys         []string `json:"tag_keys"`
	ExistingGroupID string   `json:"existing_group_id"`
	ExistingName    string   `json:"existing_name"`
	TagCount        int      `json:"tag_count"`
	AssetCount      int      `json:"asset_count"`
	Source          string   `json:"source"`
}

type classifyMergeDTO struct {
	ID       string   `json:"id"`
	Target   string   `json:"target"`
	Sources  []string `json:"sources"`
	Kind     string   `json:"kind"`
	Affected int      `json:"affected"`
}

type classifyAssetTagDTO struct {
	ID      string   `json:"id"`
	AssetID string   `json:"asset_id"`
	Title   string   `json:"title"`
	Tags    []string `json:"tags"`
	Source  string   `json:"source"`
}

type classifySummaryDTO struct {
	TotalTags          int    `json:"total_tags"`
	TotalGroups        int    `json:"total_groups"`
	GroupedTags        int    `json:"grouped_tags"`
	UngroupedTags      int    `json:"ungrouped_tags"`
	TaggedAssets       int    `json:"tagged_assets"`
	UntaggedAssets     int    `json:"untagged_assets"`
	AnalyzedAssets     int    `json:"analyzed_assets"`
	MergeCandidates    int    `json:"merge_candidates"`
	ProposedGroups     int    `json:"proposed_groups"`
	ProposedMerges     int    `json:"proposed_merges"`
	ProposedAssetTags  int    `json:"proposed_asset_tags"`
	ProposedTagEntries int    `json:"proposed_tag_entries"`
	Locale             string `json:"locale"`
	Mode               string `json:"mode"`
	Provider           string `json:"provider"`
}

type classifyResponseDTO struct {
	ProposedGroups    []classifyGroupDTO    `json:"proposed_groups"`
	ProposedMerges    []classifyMergeDTO    `json:"proposed_merges"`
	ProposedAssetTags []classifyAssetTagDTO `json:"proposed_asset_tags"`
	Summary           classifySummaryDTO    `json:"summary"`
}

type applyClassifyResponseDTO struct {
	Applied struct {
		Groups       int `json:"groups"`
		GroupTags    int `json:"group_tags"`
		Merges       int `json:"merges"`
		AssetTags    int `json:"asset_tags"`
		TaggedAssets int `json:"tagged_assets"`
	} `json:"applied"`
	Groups []struct {
		GroupID string `json:"group_id"`
		Name    string `json:"name"`
		Color   string `json:"color"`
		Created bool   `json:"created"`
		Tags    int    `json:"tags"`
	} `json:"groups"`
	Merges []struct {
		Target   string   `json:"target"`
		Sources  []string `json:"sources"`
		Affected int      `json:"affected"`
		ChangeID string   `json:"change_id"`
	} `json:"merges"`
	ChangeID  string   `json:"change_id"`
	ChangeIDs []string `json:"change_ids"`
	Warnings  []string `json:"warnings"`
}

// seedSnippet creates an asset through the real capture pipeline so the search
// index (and therefore TagCounts / -has:tag) sees it exactly like production.
func seedSnippet(t *testing.T, srv http.Handler, title, content string, tags ...string) apitypes.CaptureSnippetResponse {
	t.Helper()
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/capture/snippet", "test-token", map[string]any{
		"title": title, "content": content, "mime": "text/markdown", "tags": tags,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("seed %q -> %d: %s", title, rec.Code, rec.Body.String())
	}
	var out apitypes.CaptureSnippetResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// seedUntaggedSnippet creates an asset through capture (so the index is in sync) and
// then strips the automatic `lang:*` tags, leaving a genuinely untagged item
// exactly like a user-imported file with no metadata.
func seedUntaggedSnippet(t *testing.T, srv http.Handler, title, content string) apitypes.CaptureSnippetResponse {
	t.Helper()
	out := seedSnippet(t, srv, title, content)
	rec := doJSONReq(t, srv, http.MethodPatch, "/api/v1/vault/assets/"+out.Asset.ID, "test-token", map[string]any{"tags": []string{}})
	if rec.Code != http.StatusOK {
		t.Fatalf("clear tags on %s -> %d: %s", out.Asset.ID, rec.Code, rec.Body.String())
	}
	return out
}

func runAutoClassify(t *testing.T, srv http.Handler, body map[string]any) (int, classifyResponseDTO) {
	t.Helper()
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/tags:auto-classify", "test-token", body)
	var out classifyResponseDTO
	if rec.Code != http.StatusOK {
		return rec.Code, out
	}
	// Response must be strictly the 4 documented top-level keys.
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
		t.Fatalf("auto-classify body is not JSON: %v (%s)", err, rec.Body.String())
	}
	for _, k := range []string{"proposed_groups", "proposed_merges", "proposed_asset_tags", "summary"} {
		if _, ok := raw[k]; !ok {
			t.Fatalf("auto-classify response missing %q: %s", k, rec.Body.String())
		}
	}
	if len(raw) != 4 {
		t.Fatalf("auto-classify response has unexpected extra keys: %v", raw)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return rec.Code, out
}

func runApplyClassify(t *testing.T, srv http.Handler, body map[string]any) (int, applyClassifyResponseDTO) {
	t.Helper()
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/tags:apply-classify", "test-token", body)
	var out applyClassifyResponseDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil && rec.Code == http.StatusOK {
		t.Fatalf("apply-classify body: %v (%s)", err, rec.Body.String())
	}
	return rec.Code, out
}

func tagItem(t *testing.T, srv http.Handler, key string) (apitypes.TagItemDTO, bool) {
	t.Helper()
	rec := doJSONReq(t, srv, http.MethodGet, "/api/v1/tags", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/tags -> %d", rec.Code)
	}
	var resp apitypes.ListTagsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	for _, it := range resp.Items {
		if it.Key == key {
			return it, true
		}
	}
	return apitypes.TagItemDTO{}, false
}

func TestTagsAutoClassifyProposesGroupsMergesAndUntaggedAssetTags(t *testing.T) {
	srv, _ := newTestServer(t)

	// Visual cluster with a plural variant + a separator variant of the same idea
	seedSnippet(t, srv, "Editorial grid", "typography rhythm", "design", "typography")
	seedSnippet(t, srv, "Poster drafts", "grid", "designs")
	seedSnippet(t, srv, "Token sheet", "spacing", "design_system")
	// Audio cluster
	seedSnippet(t, srv, "Night loop", "ambient pad", "music")
	// Code cluster + namespaced / structural tags that must NOT seed groups
	seedSnippet(t, srv, "Go helper", "package main", "golang", "site:github", "wide")
	// Untagged assets: one whose title matches an existing tag, one entirely new
	untaggedMusic := seedUntaggedSnippet(t, srv, "Music theory basics", "scales and chords")
	untaggedBaking := seedUntaggedSnippet(t, srv, "Sourdough starter", "hydration and fold")

	code, res := runAutoClassify(t, srv, map[string]any{})
	if code != http.StatusOK {
		t.Fatalf("auto-classify -> %d", code)
	}
	s := res.Summary
	if s.Mode != "offline_fallback" || s.Locale != "en" {
		t.Fatalf("expected offline en summary, got %+v", s)
	}
	if s.UntaggedAssets != 2 || s.TaggedAssets != 5 || s.AnalyzedAssets != 2 {
		t.Fatalf("asset totals wrong: %+v", s)
	}
	if s.ProposedGroups != len(res.ProposedGroups) || s.ProposedMerges != len(res.ProposedMerges) || s.ProposedAssetTags != len(res.ProposedAssetTags) {
		t.Fatalf("summary counts must mirror arrays: %+v", s)
	}

	groupsByID := map[string]classifyGroupDTO{}
	for _, g := range res.ProposedGroups {
		groupsByID[g.ID] = g
		if len(g.TagKeys) == 0 || g.Color == "" || !strings.HasPrefix(g.Color, "#") || g.Name == "" || g.NameZH == "" || g.ID == "" {
			t.Fatalf("malformed group proposal %+v", g)
		}
	}
	visual := groupsByID["grp_visual"]
	if visual.Name != "Visual & Design" || visual.NameZH != "视觉与设计" || visual.Color != "#997bc4" {
		t.Fatalf("visual group = %+v", visual)
	}
	// design_system is a prefix variant of design → merge source → not a group member
	for _, k := range visual.TagKeys {
		if k == "design_system" || k == "designs" {
			t.Fatalf("merge sources must not be group members: %v", visual.TagKeys)
		}
	}
	audio := groupsByID["grp_audio"]
	if audio.Color != "#9a5b91" || !contains(audio.TagKeys, "music") {
		t.Fatalf("audio group = %+v", audio)
	}
	codeG := groupsByID["grp_code"]
	if codeG.Color != "#098395" || !contains(codeG.TagKeys, "golang") || contains(codeG.TagKeys, "site:github") || contains(codeG.TagKeys, "wide") {
		t.Fatalf("code group = %+v (namespaced/structural tags must be excluded)", codeG)
	}

	merges := map[string]classifyMergeDTO{}
	for _, m := range res.ProposedMerges {
		merges[m.Target+"<-"+strings.Join(m.Sources, "+")] = m
		if m.ID == "" || len(m.Sources) == 0 || m.Affected < 2 {
			t.Fatalf("malformed merge proposal %+v", m)
		}
	}
	if m, ok := merges["design<-designs"]; !ok || m.Kind != "plural" {
		t.Fatalf("expected plural merge designs→design, got %+v", res.ProposedMerges)
	}
	if m, ok := merges["design<-design_system"]; !ok || m.Kind != "prefix" {
		t.Fatalf("expected prefix merge design_system→design, got %+v", res.ProposedMerges)
	}

	// Untagged proposals: `Music theory basics` should reuse #music; `Sourdough` gets fresh keywords
	var musicSug, bakingSug *classifyAssetTagDTO
	for i := range res.ProposedAssetTags {
		a := &res.ProposedAssetTags[i]
		if a.AssetID == untaggedMusic.Asset.ID {
			musicSug = a
		}
		if a.AssetID == untaggedBaking.Asset.ID {
			bakingSug = a
		}
		if a.ID != "asset:"+a.AssetID || len(a.Tags) == 0 || len(a.Tags) > 3 {
			t.Fatalf("malformed asset tag proposal %+v", a)
		}
	}
	if musicSug == nil || musicSug.Tags[0] != "music" {
		t.Fatalf("music asset should reuse existing #music first, got %+v", musicSug)
	}
	if bakingSug == nil || !contains(bakingSug.Tags, "sourdough") {
		t.Fatalf("baking asset should get fresh #sourdough keyword, got %+v", bakingSug)
	}
	var entries int
	for _, a := range res.ProposedAssetTags {
		entries += len(a.Tags)
	}
	if s.ProposedTagEntries != entries {
		t.Fatalf("proposed_tag_entries = %d, want %d", s.ProposedTagEntries, entries)
	}

	// zh-CN locale → Chinese group names + locale echoed
	code, zh := runAutoClassify(t, srv, map[string]any{"locale": "zh-CN"})
	if code != http.StatusOK || zh.Summary.Locale != "zh-CN" || zh.Summary.Mode != "offline_fallback" {
		t.Fatalf("zh auto-classify = %d %+v", code, zh.Summary)
	}
	if zv := groupsByID["grp_visual"]; zv.NameZH == "" {
		t.Fatal("precondition")
	}
	for _, g := range zh.ProposedGroups {
		if g.ID == "grp_visual" && g.Name != "视觉与设计" {
			t.Fatalf("zh visual group name = %q", g.Name)
		}
	}

	// skip_llm + explicit bounds are accepted; no provider configured → still offline
	if code, _ := runAutoClassify(t, srv, map[string]any{"skip_llm": true, "max_untagged": 1}); code != http.StatusOK {
		t.Fatalf("skip_llm auto-classify -> %d", code)
	}
	// Malformed JSON body → 400, not 500
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/tags:auto-classify", "test-token", "{not json")
	if rec.Code >= 500 {
		t.Fatalf("malformed body should 4xx, got %d", rec.Code)
	}
}

func TestTagsApplyClassifyCreatesGroupsMergesAndTagsUndoably(t *testing.T) {
	srv, _ := newTestServer(t)

	seedSnippet(t, srv, "Editorial grid", "typography rhythm", "design", "typography")
	seedSnippet(t, srv, "Poster drafts", "grid", "designs")
	seedSnippet(t, srv, "Night loop", "ambient pad", "music")
	untagged := seedUntaggedSnippet(t, srv, "Music theory basics", "scales and chords")
	untagged2 := seedUntaggedSnippet(t, srv, "Jazz chords", "voicings")

	_, proposal := runAutoClassify(t, srv, map[string]any{})
	var visual, audio classifyGroupDTO
	for _, g := range proposal.ProposedGroups {
		if g.ID == "grp_visual" {
			visual = g
		}
		if g.ID == "grp_audio" {
			audio = g
		}
	}
	if visual.ID == "" || audio.ID == "" {
		t.Fatalf("expected visual + audio proposals, got %+v", proposal.ProposedGroups)
	}

	// Apply a user-selected subset: both groups, the designs→design merge, both untagged assets.
	code, applied := runApplyClassify(t, srv, map[string]any{
		"groups": []map[string]any{
			{"name": visual.Name, "color": "#997bc4", "tag_keys": append([]string{}, visual.TagKeys...)},
			{"name": "自定义氛围", "color": "not-a-color", "tag_keys": []string{"music", "bogus tag with spaces!", ""}},
		},
		"merges": []map[string]any{{"sources": []string{"designs"}, "target": "design"}},
		"asset_tags": []map[string]any{
			{"asset_id": untagged.Asset.ID, "tags": []string{"music", "Music", "#theory"}},
			{"asset_id": untagged2.Asset.ID, "tags": []string{"music", "jazz"}},
			{"asset_id": "asset_missing", "tags": []string{"music"}},
			{"asset_id": untagged.Asset.ID, "tags": []string{"!!!invalid"}},
		},
	})
	if code != http.StatusOK {
		t.Fatalf("apply-classify -> %d: %+v", code, applied)
	}
	if applied.Applied.Groups != 2 || applied.Applied.GroupTags != 2+1 || applied.Applied.Merges != 1 || applied.Applied.TaggedAssets != 2 {
		t.Fatalf("applied counts wrong: %+v", applied.Applied)
	}
	if applied.ChangeID == "" || len(applied.ChangeIDs) < 3 {
		t.Fatalf("expected change_id + change_ids (merge + 2 tag batches), got %+v", applied)
	}
	// Invalid color fell back to the store default; invalid tags were skipped with warnings.
	if len(applied.Warnings) == 0 {
		t.Fatalf("expected warnings for skipped entries, got %+v", applied)
	}
	var custom struct {
		GroupID string `json:"group_id"`
		Color   string `json:"color"`
		Created bool   `json:"created"`
	}
	for _, g := range applied.Groups {
		if g.Name == "自定义氛围" {
			custom.GroupID, custom.Color, custom.Created = g.GroupID, g.Color, g.Created
		}
	}
	if custom.GroupID == "" || !custom.Created || custom.Color != "#6B7280" {
		t.Fatalf("custom group should be created with default color: %+v", custom)
	}

	// GET /api/v1/tags reflects group_id + color on member tags and the merged target.
	design, ok := tagItem(t, srv, "design")
	if !ok || design.GroupID == "" || design.Color != "#997bc4" || design.Count != 2 {
		t.Fatalf("design after apply = %+v (ok=%v)", design, ok)
	}
	if _, still := tagItem(t, srv, "designs"); still {
		t.Fatal("designs should have been merged into design")
	}
	music, _ := tagItem(t, srv, "music")
	if music.GroupID != custom.GroupID || music.Color != "#6B7280" {
		t.Fatalf("music should be in the custom group with its color: %+v", music)
	}
	theory, ok := tagItem(t, srv, "theory")
	if !ok || theory.Count != 1 {
		t.Fatalf("theory tag should exist once (from untagged asset 1): %+v (ok=%v)", theory, ok)
	}
	jazz, _ := tagItem(t, srv, "jazz")
	if jazz.Count != 1 {
		t.Fatalf("jazz tag should exist once: %+v", jazz)
	}

	// Change log: the primary change_id is undoable and restores the pre-apply state.
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/changes:undo", "test-token", map[string]any{"change_id": applied.ChangeID})
	if rec.Code != http.StatusOK {
		t.Fatalf("undo -> %d: %s", rec.Code, rec.Body.String())
	}
	// The last recorded change was the second asset-tag batch → jazz tag disappears.
	if _, still := tagItem(t, srv, "jazz"); still {
		t.Fatal("undo should have removed the jazz tag batch")
	}
	if _, still := tagItem(t, srv, "theory"); !still {
		t.Fatal("undo of the later batch must not touch the earlier one")
	}

	// Change log is traceable: summaries mention the auto-tagger actor's work.
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/changes?limit=20", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list changes -> %d", rec.Code)
	}
	var changes struct {
		Items []apitypes.ChangeLogDTO `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &changes)
	foundAutoTag := false
	for _, c := range changes.Items {
		if strings.Contains(c.Summary, "Auto-tagged") {
			foundAutoTag = true
		}
	}
	if !foundAutoTag {
		t.Fatalf("expected an 'Auto-tagged …' change log entry, got %+v", changes.Items)
	}
}

func TestTagsApplyClassifyRemapsGroupMembershipThroughMergesAndValidates(t *testing.T) {
	srv, _ := newTestServer(t)

	seedSnippet(t, srv, "UI kit", "components", "ui")
	seedSnippet(t, srv, "UI design spec", "tokens", "ui-design")

	// Merge ui → ui-design AND assign a group that lists the (soon-to-vanish) `ui` key.
	// The handler must remap `ui` → `ui-design` so no dangling tag_meta row is created.
	code, applied := runApplyClassify(t, srv, map[string]any{
		"merges": []map[string]any{{"sources": []string{"ui"}, "target": "ui-design"}},
		"groups": []map[string]any{{"name": "Visual & Design", "color": "#997bc4", "tag_keys": []string{"ui", "ui-design"}}},
	})
	if code != http.StatusOK {
		t.Fatalf("apply -> %d: %+v", code, applied)
	}
	if applied.Applied.GroupTags != 1 || len(applied.Warnings) != 0 {
		t.Fatalf("expected exactly one tag assigned (remapped), no warnings: %+v", applied)
	}
	if applied.Groups[0].Name != "Visual & Design" || !applied.Groups[0].Created {
		t.Fatalf("group should be created: %+v", applied.Groups)
	}
	uiDesign, ok := tagItem(t, srv, "ui-design")
	if !ok || uiDesign.GroupID == "" || uiDesign.Count != 2 {
		t.Fatalf("ui-design should hold both assets and the group: %+v", ok)
	}
	if _, still := tagItem(t, srv, "ui"); still {
		t.Fatal("ui should have been merged away")
	}

	// Re-applying the same group name reuses the existing group instead of duplicating it.
	code, again := runApplyClassify(t, srv, map[string]any{
		"groups": []map[string]any{{"name": "visual & design", "tag_keys": []string{"ui-design"}}},
	})
	if code != http.StatusOK || again.Groups[0].Created || again.Groups[0].GroupID != applied.Groups[0].GroupID {
		t.Fatalf("same-named group must be reused: %d %+v", code, again)
	}

	// Empty selection → 400
	if code, _ := runApplyClassify(t, srv, map[string]any{}); code != http.StatusBadRequest {
		t.Fatalf("empty apply -> %d, want 400", code)
	}
	// Group with no valid tags → skipped with a warning, nothing created.
	code, skipped := runApplyClassify(t, srv, map[string]any{
		"groups": []map[string]any{{"name": "Empty", "tag_keys": []string{"!!bad!!"}}},
	})
	if code != http.StatusOK || skipped.Applied.Groups != 0 || len(skipped.Warnings) == 0 || len(skipped.Groups) != 0 {
		t.Fatalf("invalid group should be skipped with warning: %d %+v", code, skipped)
	}
	// Oversized request → 400
	many := make([]map[string]any, 0, 25)
	for i := 0; i < 25; i++ {
		many = append(many, map[string]any{"name": "g", "tag_keys": []string{"ui-design"}})
	}
	if code, _ := runApplyClassify(t, srv, map[string]any{"groups": many}); code != http.StatusBadRequest {
		t.Fatalf("oversized apply -> %d, want 400", code)
	}
}

func TestTagsAutoClassifyIsOfflineWhenProviderFails(t *testing.T) {
	srv, vaultSvc := newTestServer(t)
	seedSnippet(t, srv, "Poster", "grid", "poster")

	// A provider that 500s must not break auto-classify: offline result, 200 OK.
	broken := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer broken.Close()
	if err := vaultSvc.Store().SaveProvider(t.Context(), providerRecord("prov_broken", "Broken", broken.URL)); err != nil {
		t.Fatal(err)
	}
	code, res := runAutoClassify(t, srv, map[string]any{})
	if code != http.StatusOK || res.Summary.Mode != "offline_fallback" || len(res.ProposedGroups) == 0 {
		t.Fatalf("provider failure must fall back offline: %d %+v", code, res.Summary)
	}

	// A provider that answers strict JSON is folded in and reported as live_llm.
	good := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"groups\":[{\"name\":\"Print Corner\",\"tags\":[\"poster\"]}],\"asset_tags\":[]}"}}]}`))
	}))
	defer good.Close()
	if err := vaultSvc.Store().SaveProvider(t.Context(), providerRecord("prov_good", "Good", good.URL)); err != nil {
		t.Fatal(err)
	}
	code, res = runAutoClassify(t, srv, map[string]any{"provider_id": "prov_good"})
	if code != http.StatusOK || res.Summary.Mode != "live_llm" || res.Summary.Provider != "Good" {
		t.Fatalf("live provider should enrich: %d %+v", code, res.Summary)
	}
	sawLLM := false
	for _, g := range res.ProposedGroups {
		if g.Source == "llm" {
			sawLLM = true
		}
	}
	// `poster` matches the heuristic Visual domain, so the LLM group folds into it rather than duplicating.
	if sawLLM {
		t.Fatalf("overlapping LLM group should fold into heuristic cluster: %+v", res.ProposedGroups)
	}
	for _, g := range res.ProposedGroups {
		if g.ID == "grp_visual" && !contains(g.TagKeys, "poster") {
			t.Fatalf("visual group should still contain poster: %+v", g)
		}
	}
}

func contains(hay []string, needle string) bool {
	for _, h := range hay {
		if h == needle {
			return true
		}
	}
	return false
}
