package httpapi_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func m5Vault(t *testing.T) *ingest.Service {
	t.Helper()
	v, err := ingest.NewService(context.Background(), ingest.Config{VaultDir: t.TempDir(), Workers: 2})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { v.Close() })
	return v
}
func m5JSON[T any](t *testing.T, r *httptest.ResponseRecorder) T {
	t.Helper()
	var v T
	if r.Code != 200 {
		t.Fatalf("unexpected HTTP %d: %s", r.Code, r.Body)
	}
	if err := json.Unmarshal(r.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	return v
}
func TestM5CollectionHTTP(t *testing.T) {
	ctx := t.Context()
	v := m5Vault(t)
	srv := httpapi.NewServer(&vaultMockService{newMockService(), v}, httpapi.Options{APIToken: "owner"})
	col, err := v.CreateCollection(ctx, domain.Collection{Kind: domain.CollectionBoard, Name: "board"})
	if err != nil {
		t.Fatal(err)
	}
	a, err := v.Store().CreateAsset(ctx, domain.Asset{Title: "a"}, domain.BlobMeta{SHA256: strings.Repeat("a", 64), Size: 4, MIME: "image/png"})
	if err != nil {
		t.Fatal(err)
	}
	if err := v.UpsertCollectionItem(ctx, domain.CollectionItem{CollectionID: col.ID, AssetID: a.ID}); err != nil {
		t.Fatal(err)
	}
	path := "http://localhost/api/v1/vault/collections/" + col.ID
	call := func(method, etag, body string, auth bool, status int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if auth {
			r.Header.Set("X-Weft-Token", "owner")
		}
		r.Header.Set("If-Match", etag)
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, r)
		if rec.Code != status {
			t.Fatalf("%s %q: got %d want %d: %s", method, etag, rec.Code, status, rec.Body)
		}
		return rec
	}
	for _, method := range []string{"PATCH", "DELETE"} {
		call(method, "2", "{}", false, 403)
		call(method, "", "{}", true, 428)
		call(method, "1", "{}", true, 412)
		call(method, "bad", "{}", true, 412)
	}
	for _, body := range []string{"null", `{"name":"  "}`, `{"kind":"unknown"}`} {
		call("PATCH", "2", body, true, 400)
	}
	rec := call("PATCH", `W/"2"`, `{"name":"  hero  ","kind":"subject_kit","defaults_json":{"note":"/Users/test/work","/home/foo/bar":"hidden","preset":{}}}`, true, 200)
	dto := m5JSON[apitypes.CollectionDTO](t, rec)
	if dto.Revision != 3 || rec.Header().Get("ETag") != dto.ETag || dto.Name != "hero" || dto.Kind != "subject_kit" || len(dto.Items) != 1 || dto.Items[0].AssetID != a.ID || httpapi.ContainsHostAbsolutePath(rec.Body.String()) || !strings.Contains(string(dto.DefaultsJSON), `"preset":{}`) {
		t.Fatalf("patch: %s", rec.Body)
	}
	rec = call("DELETE", dto.ETag, "", true, 200)
	if got := m5JSON[map[string]string](t, rec); got["deleted"] != col.ID {
		t.Fatalf("delete: %v", got)
	}
	call("PATCH", "3", "{}", true, 404)
	call("DELETE", "3", "", true, 404)
}

func TestM5SeedFacetsAndMCPStatus(t *testing.T) {
	ctx := t.Context()
	v := m5Vault(t)
	svc := newMockService()
	svc.repos["private"] = domain.RepoSummary{ID: "private", DisplayLabel: "/Users/hidden/repository"}
	srv := httpapi.NewServer(&vaultMockService{svc, v}, httpapi.Options{})
	facets := func() apitypes.VaultFacetsResponse {
		return m5JSON[apitypes.VaultFacetsResponse](t, m4Request(srv, "GET", "vault/facets", ""))
	}
	empty := facets()
	if empty.Total != 0 || empty.Tags == nil || empty.TopColors == nil || empty.BySlot == nil {
		t.Fatalf("empty facets: %+v", empty)
	}
	seed := func() apitypes.SeedSamplesResponse {
		return m5JSON[apitypes.SeedSamplesResponse](t, m4Request(srv, "POST", "vault/samples:seed", ""))
	}
	first := seed()
	if len(first.CreatedAssets) != 8 || first.ReusedCount != 0 || first.Collection == nil || first.Collection.Name != "demo-hero-kit-v1" || len(first.Collection.Items) != 4 {
		t.Fatalf("seed: %+v", first)
	}
	retry := seed()
	if retry.Collection == nil || retry.Collection.ID != first.Collection.ID || retry.Collection.ETag != first.Collection.ETag || retry.ReusedCount != 8 || len(retry.CreatedAssets) != 0 || retry.CreatedAssets == nil {
		t.Fatalf("second seed: %+v", retry)
	}
	if err := v.WaitIdle(ctx); err != nil {
		t.Fatal(err)
	}
	type specification struct {
		slot, view, title string
		w, h              int
		alpha             bool
	}
	specs := []specification{{"head_core", "detail_front", "头模参考", 512, 512, true}, {"body_core", "front_left_three_quarter", "体态核心", 512, 768, true}, {"wearable", "front_left_three_quarter", "祖母绿羊毛风衣", 512, 768, true}, {"surface_coat", "left_profile", "紫丝发流表层质感", 512, 512, true}, {"environment_ref", "detail_front", "雨夜霓虹街景", 768, 432, false}, {"accessory", "back", "古铜提灯", 512, 512, true}, {"environment_shell", "detail_front", "水墨雨巷庭院", 768, 432, false}, {"preview", "front_right_three_quarter", "冷暖双色影棚光效研究", 540, 720, false}}
	firstSwatch := map[string]bool{}
	for i, spec := range specs {
		a, err := v.GetAsset(ctx, first.CreatedAssets[i].ID)
		if err != nil {
			t.Fatal(err)
		}
		b := a.Blob
		qa := domain.QAApproved
		if spec.slot == "surface_coat" {
			qa = domain.QAPending
		}
		if string(a.Slot) != spec.slot || string(a.ViewID) != spec.view || !strings.HasPrefix(a.Title, spec.title) || a.QAStatus != qa || b == nil || b.MIME != "image/png" || b.Width != spec.w || b.Height != spec.h || b.HasAlpha == nil || *b.HasAlpha != spec.alpha || len(b.Palette) == 0 {
			t.Fatalf("%s: %+v blob %+v", spec.slot, a, b)
		}
		firstSwatch[b.Palette[0]] = true
	}
	if len(firstSwatch) != 8 {
		t.Errorf("sample palettes share a dominant swatch: %v", firstSwatch)
	}
	for _, it := range first.Collection.Items {
		if len(it.InheritJSON) < 4 || len(it.ForbidJSON) < 4 {
			t.Errorf("missing kit rules: %+v", it)
		}
	}
	f := facets()
	if f.Total != 8 || f.ByQA != (apitypes.VaultQACountsDTO{Approved: 7, Pending: 1}) || f.ByAspect != (apitypes.VaultAspectCountsDTO{Square: 3, Portrait: 3, Wide: 2}) || f.ByAlpha != (apitypes.VaultAlphaCountsDTO{RGBA: 5, Opaque: 3}) || len(f.BySlot) != 8 || len(f.TopColors) != 8 {
		t.Fatalf("seed facets: %+v", f)
	}
	// Reconstruct the original identity binding by content digest and include a
	// custom member in the same role. A reseed upgrades only the original.
	original := first.Collection.Items[0]
	legacy, err := v.Store().CreateAsset(ctx, domain.Asset{SourceLabel: "demo"}, domain.BlobMeta{SHA256: "de4c937b8717b57cdda944c3bc2822eb97b0f77dd32f7202fec2fc830b727203", Size: 128, MIME: "image/png"})
	if err != nil {
		t.Fatal(err)
	}
	old := domain.CollectionItem{CollectionID: first.Collection.ID, AssetID: legacy.ID, Position: original.Position, BindingRole: original.BindingRole, InheritJSON: original.InheritJSON, ForbidJSON: original.ForbidJSON}
	if err := v.UpsertCollectionItem(ctx, old); err != nil {
		t.Fatal(err)
	}
	custom := old
	custom.AssetID = first.CreatedAssets[5].ID
	if err := v.UpsertCollectionItem(ctx, custom); err != nil {
		t.Fatal(err)
	}
	upgraded := seed()
	if upgraded.Collection == nil || len(upgraded.Collection.Items) != 5 || upgraded.ReusedCount != 8 || slices.ContainsFunc(upgraded.Collection.Items, func(i apitypes.CollectionItemDTO) bool { return i.AssetID == legacy.ID }) {
		t.Fatalf("upgrade: %+v", upgraded.Collection)
	}
	if _, err := v.GetAsset(ctx, legacy.ID); err != nil {
		t.Fatalf("original artwork after upgrade: %v", err)
	}
	for _, b := range []apitypes.FacetBucketDTO{{Value: "sample:demo", Count: 8}, {Value: "mood:inkwash", Count: 1}, {Value: "style:chiaroscuro", Count: 1}} {
		if !slices.Contains(f.Tags, b) {
			t.Errorf("missing tag %+v in %v", b, f.Tags)
		}
	}
	if _, err := v.CreateCollection(ctx, domain.Collection{Kind: domain.CollectionBoard, Name: "/home/private/work"}); err != nil {
		t.Fatal(err)
	}
	a := first.CreatedAssets[7]
	if err := v.DeleteAsset(ctx, a.ID, a.Revision); err != nil {
		t.Fatal(err)
	}
	rec := m4Request(srv, "GET", "mcp/status", "")
	status := m5JSON[apitypes.MCPStatusResponse](t, rec)
	if httpapi.ContainsHostAbsolutePath(rec.Body.String()) || !status.Ready || status.Command != "weft" || status.Transport != "stdio" || !slices.Equal(status.Args, []string{"mcp"}) || status.ToolCount != 14 || len(status.Tools) != 14 || status.VaultAssetCount != 8 || status.KitCount != 1 || status.RepoCount != 2 {
		t.Fatalf("MCP status: %s", rec.Body)
	}
	for i, tool := range mcpserver.ListToolSchemas(false) {
		if status.Tools[i].Name != tool.Name || status.Tools[i].Description != tool.Description || status.Tools[i].ReadOnly != tool.Annotations.ReadOnlyHint || len(status.Tools[i].InputSchema) == 0 {
			t.Errorf("tool metadata drift for %s", tool.Name)
		}
	}
}

// Two real store pages exercise the scanner, analysis gaps, and the exact
// inclusive distance threshold. Private assets remain visible locally.
func TestM5FacetsPaginationAndPaletteThreshold(t *testing.T) {
	v := m5Vault(t)
	ctx := t.Context()
	blob := domain.BlobMeta{SHA256: strings.Repeat("1", 64), Width: 12, Height: 9, Size: 16, MIME: "image/png", Palette: []string{"#000000", "#2f0000", "#300000", "#00FF00"}, HasAlpha: new(false), FakeAlphaSuspect: new(true)}
	for i := range 201 {
		a := domain.Asset{QAStatus: domain.QARejected, Slot: domain.SlotPreview}
		if i == 200 {
			a.QAStatus = domain.QAPending
			blob = domain.BlobMeta{Size: 4, MIME: "image/png", SHA256: strings.Repeat("2", 64), Palette: []string{"#000000"}}
		}
		if _, err := v.Store().CreateAsset(ctx, a, blob); err != nil {
			t.Fatal(err)
		}
	}
	srv := httpapi.NewServer(&vaultMockService{newMockService(), v}, httpapi.Options{})
	f := m5JSON[apitypes.VaultFacetsResponse](t, m4Request(srv, "GET", "vault/facets", ""))
	if f.Total != 201 || f.ByQA.Rejected != 200 || f.ByQA.Pending != 1 || f.ByAspect.Landscape != 200 || f.ByAlpha.Fake != 200 || f.ByAlpha.Opaque != 200 || !slices.Equal(f.BySlot, []apitypes.FacetBucketDTO{{Value: "preview", Count: 201}}) || !slices.Equal(f.TopColors, []string{"#000000", "#00FF00", "#300000"}) {
		t.Fatalf("facets: %+v", f)
	}
}

func TestM5EvidenceSummary(t *testing.T) {
	ctx := t.Context()
	v := m5Vault(t)
	es, err := evidence.NewStore(v.Store())
	if err != nil {
		t.Fatal(err)
	}
	srv := httpapi.NewServer(&m3MockService{mockService: newMockService(), evidence: es}, httpapi.Options{})
	summaries := func(query string) []apitypes.SolutionEvidenceSummaryDTO {
		return m5JSON[apitypes.EvidenceSummaryResponse](t, m4Request(srv, "GET", "vault/evidence/summary"+query, "")).Items
	}
	if empty := summaries(""); empty == nil || len(empty) != 0 {
		t.Fatalf("empty summary: %v", empty)
	}
	ids := make([]string, 6)
	for i := range ids {
		a, err := v.Store().CreateAsset(ctx, domain.Asset{Slot: domain.SlotWearable}, domain.BlobMeta{SHA256: fmt.Sprintf("%064x", i+1), Size: 20, MIME: "image/png"})
		if err != nil {
			t.Fatal(err)
		}
		ids[i] = a.ID
	}
	ref := "promptrepo://art/image/hero@1.0.0"
	other := "promptrepo://art-2/image/hero@1.0.0"
	base := time.Date(2026, 9, 12, 8, 0, 0, 0, time.UTC)
	record := func(ref string, i, index int, qa domain.QAStatus, canonical bool) {
		t.Helper()
		_, err := es.Record(ctx, evidence.RecordInput{OutputAssetID: ids[index], SolutionRef: ref, Role: "main", Locale: "en", TemplateDigest: "sha256:" + strings.Repeat("a", 64), QAStatus: qa, Canonical: canonical, CreatedAt: base.Add(time.Duration(i) * time.Nanosecond)})
		if err != nil {
			t.Fatal(err)
		}
	}
	record(ref, 0, 0, domain.QAApproved, true)
	record(ref, 1, 1, domain.QAApproved, false)
	for i := 2; i <= 206; i++ {
		record(ref, i, min(i, 5), domain.QAPending, i%2 == 0)
	}
	record(other, 210, 1, domain.QAApproved, false)
	record(other, 211, 3, domain.QARejected, true)
	all := summaries("")
	if len(all) != 2 || all[0].SolutionRef != other || all[0].LatestOutputAssetID != ids[1] || all[0].TotalCount != 2 {
		t.Fatalf("all summaries: %+v", all)
	}
	filtered := summaries("?repo_id=art")
	if len(filtered) != 1 {
		t.Fatalf("repo_id matched %v", filtered)
	}
	s := filtered[0]
	if s.SolutionRef != ref || s.LatestOutputAssetID != ids[0] || s.TotalCount != 207 || s.ApprovedCount != 2 || !s.LatestCreatedAt.Equal(base.Add(206*time.Nanosecond)) || !slices.Equal(s.RecentAssetIDs, []string{ids[5], ids[4], ids[3], ids[2]}) {
		t.Fatalf("summary: %+v", s)
	}
}

func TestM5LogoutAndReusableLogin(t *testing.T) {
	auth := httpapi.NewAuthManager("api")
	auth.RegisterReusableToken("dev", time.Minute)
	srv := httpapi.NewServer(newMockService(), httpapi.Options{Auth: auth})
	login := func() *http.Cookie {
		t.Helper()
		r := m4Request(srv, "POST", "auth/session", `{"token":"dev"}`)
		c := r.Result().Cookies()
		if r.Code != 200 || len(c) != 1 || !auth.ValidateSession(c[0].Value) {
			t.Fatalf("login: %d %s", r.Code, r.Body)
		}
		return c[0]
	}
	first, second := login(), login()
	if first.Value == second.Value {
		t.Fatal("login reused a session")
	}
	for _, guard := range []string{"Host", "Origin", "Sec-Fetch-Site"} {
		req := httptest.NewRequest("POST", "http://localhost/api/v1/auth/logout", nil)
		req.AddCookie(first)
		switch guard {
		case "Host":
			req.Host = "foreign.test"
		case "Origin":
			req.Header.Set(guard, "https://foreign.test")
		default:
			req.Header.Set(guard, "cross-site")
		}
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if rec.Code != 403 || !auth.ValidateSession(first.Value) {
			t.Fatalf("logout guard %s = %d", guard, rec.Code)
		}
	}
	req := httptest.NewRequest("POST", "https://localhost/api/v1/auth/logout", nil)
	req.AddCookie(first)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	status := m5JSON[apitypes.AuthStatusResponse](t, rec)
	cleared := rec.Result().Cookies()
	if status.Authenticated || !status.AuthRequired || len(cleared) != 1 || cleared[0].Name != httpapi.SessionCookieName || cleared[0].Value != "" || cleared[0].MaxAge != -1 || cleared[0].Path != "/" || !cleared[0].HttpOnly || !cleared[0].Secure || cleared[0].SameSite != http.SameSiteStrictMode || auth.ValidateSession(first.Value) || !auth.ValidateSession(second.Value) {
		t.Fatalf("logout returned %+v, cookie %+v", status, cleared)
	}
	if anon := m5JSON[apitypes.AuthStatusResponse](t, m4Request(srv, "POST", "auth/logout", "")); anon.Authenticated {
		t.Fatalf("anonymous logout: %+v", anon)
	}
	auth.RegisterOneTimeToken("dev", time.Minute)
	login()
	if r := m4Request(srv, "POST", "auth/session", `{"token":"dev"}`); r.Code != 403 {
		t.Fatalf("one-time registration remained reusable: %d", r.Code)
	}
	auth.RegisterReusableToken("expired", time.Nanosecond)
	time.Sleep(time.Millisecond)
	if _, ok := auth.ExchangeOneTimeToken("expired"); ok {
		t.Fatal("expired development token accepted")
	}
}
