package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// --- unit tests on the cache primitive itself (same package, white-box) -------

func TestHotQueryCacheHitMissAndTTL(t *testing.T) {
	c := httpapi.NewHotQueryCacheForTest(50*time.Millisecond, 8)
	now := time.Unix(1_700_000_000, 0)
	c.SetClockForTest(func() time.Time { return now })

	if _, ok := c.GetForTest("facets"); ok {
		t.Fatalf("expected miss on empty cache")
	}
	e := c.PutForTest("facets", []byte(`{"a":1}`))
	if e.ETagForTest() == "" {
		t.Fatalf("expected a deterministic ETag")
	}
	got, ok := c.GetForTest("facets")
	if !ok || string(got.BodyForTest()) != `{"a":1}` {
		t.Fatalf("expected hit with original body, got ok=%v body=%q", ok, got.BodyForTest())
	}

	// ETag is a pure function of the body: same bytes → same tag.
	if again := c.PutForTest("facets", []byte(`{"a":1}`)); again.ETagForTest() != e.ETagForTest() {
		t.Fatalf("ETag must be deterministic for identical bodies: %q vs %q", again.ETagForTest(), e.ETagForTest())
	}
	if other := c.PutForTest("tags", []byte(`{"a":2}`)); other.ETagForTest() == e.ETagForTest() {
		t.Fatalf("different bodies must produce different ETags")
	}

	// Body is copied on put: mutating the caller's slice must not alter the entry.
	src := []byte(`{"b":1}`)
	c.PutForTest("copy", src)
	src[3] = '9'
	if got, _ := c.GetForTest("copy"); string(got.BodyForTest()) != `{"b":1}` {
		t.Fatalf("cache must own its bytes, got %q", got.BodyForTest())
	}

	// TTL expiry.
	now = now.Add(60 * time.Millisecond)
	if _, ok := c.GetForTest("facets"); ok {
		t.Fatalf("expected entry to expire after TTL")
	}
}

func TestHotQueryCacheBoundedEvictsOldest(t *testing.T) {
	c := httpapi.NewHotQueryCacheForTest(time.Minute, 3)
	base := time.Unix(1_700_000_000, 0)
	now := base
	c.SetClockForTest(func() time.Time { return now })

	for i := 0; i < 3; i++ {
		c.PutForTest(fmt.Sprintf("k%d", i), []byte{byte('a' + i)})
	}
	// Re-store k0 so it becomes the most-recently-stored and survives eviction.
	now = base.Add(time.Second)
	c.PutForTest("k0", []byte{'a'})
	now = base.Add(2 * time.Second)
	c.PutForTest("k3", []byte{'d'})

	if n := c.LenForTest(); n != 3 {
		t.Fatalf("cache must stay bounded at maxEntries=3, got %d", n)
	}
	if _, ok := c.GetForTest("k1"); ok {
		t.Fatalf("expected oldest entry k1 to be evicted")
	}
	for _, k := range []string{"k0", "k2", "k3"} {
		if _, ok := c.GetForTest(k); !ok {
			t.Fatalf("expected %s to survive eviction", k)
		}
	}
}

func TestHotQueryCacheDomainInvalidation(t *testing.T) {
	c := httpapi.NewHotQueryCacheForTest(time.Minute, 16)
	for _, k := range []string{"tags", "tags:p", "insights:en", "insights:zh-CN", "backlinks:p1", "backlinks:p2", "facets"} {
		c.PutForTest(k, []byte(k))
	}

	// A bare domain is a prefix match: it clears itself and every scoped child.
	if n := c.InvalidateForTest("tags"); n != 2 {
		t.Fatalf(`invalidate("tags") should remove tags + tags:p, removed %d`, n)
	}
	if _, ok := c.GetForTest("insights:en"); !ok {
		t.Fatalf("insights must be untouched by a tags invalidation")
	}

	// A scoped key is an exact match.
	if n := c.InvalidateForTest("backlinks:p1"); n != 1 {
		t.Fatalf(`invalidate("backlinks:p1") should remove exactly one, removed %d`, n)
	}
	if _, ok := c.GetForTest("backlinks:p2"); !ok {
		t.Fatalf("backlinks:p2 must survive an exact invalidation of backlinks:p1")
	}

	// The whole backlinks domain goes together, matching cross-project semantics.
	if n := c.InvalidateForTest("backlinks"); n != 1 {
		t.Fatalf(`invalidate("backlinks") should remove the remaining entry, removed %d`, n)
	}

	// Empty / unknown domains are harmless no-ops.
	if n := c.InvalidateForTest(""); n != 0 {
		t.Fatalf("empty domain must be a no-op")
	}
	if n := c.InvalidateForTest("does-not-exist"); n != 0 {
		t.Fatalf("unknown domain must be a no-op")
	}
	if _, ok := c.GetForTest("facets"); !ok {
		t.Fatalf("facets must survive unrelated invalidations")
	}
}

func TestIfNoneMatchSatisfied(t *testing.T) {
	tag := `"abc"`
	cases := []struct {
		header string
		want   bool
	}{
		{"", false},
		{`"other"`, false},
		{`"abc"`, true},
		{`W/"abc"`, true},            // weak comparison per RFC 9110 §13.1.2
		{`"x", "abc"`, true},         // list
		{`"x", W/"abc" , "y"`, true}, // list with whitespace + weak
		{`*`, true},                  // wildcard matches anything
		{`  "abc"  `, true},          // surrounding whitespace
		{`"abcd"`, false},            // prefix is not a match
	}
	for _, tc := range cases {
		if got := httpapi.IfNoneMatchSatisfiedForTest(tc.header, tag); got != tc.want {
			t.Errorf("If-None-Match %q vs %q: got %v want %v", tc.header, tag, got, tc.want)
		}
	}
}

// --- end-to-end through the real HTTP handlers ---------------------------------

func newCacheTestServer(t *testing.T) (*httpapi.Server, *ingest.Service, string) {
	t.Helper()
	ctx := context.Background()
	dir := t.TempDir()
	hub := events.NewHub(64)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: dir + "/vault", EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	srv := httpapi.NewServer(core, httpapi.Options{DataDir: dir, VaultService: vaultSvc})
	t.Cleanup(func() { httpapi.ClearServerHotCacheForTest(srv) })
	return srv, vaultSvc, dir
}

func doReq(t *testing.T, srv http.Handler, method, path, token string, body any, hdr map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var r io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		r = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, "http://127.0.0.1"+path, r)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set(httpapi.TokenHeaderName, token)
	}
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func mustCreateThought(t *testing.T, srv http.Handler, title, tags string) apitypes.CaptureThoughtResponse {
	t.Helper()
	rec := doReq(t, srv, http.MethodPost, "/api/v1/capture/thought", "tok", map[string]any{
		"title": title, "content": "body of " + title, "tags": []string{tags},
	}, nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("capture thought -> %d: %s", rec.Code, rec.Body.String())
	}
	var res apitypes.CaptureThoughtResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &res)
	return res
}

func TestFacetsCacheHitAnd304NotModified(t *testing.T) {
	srv, _, _ := newCacheTestServer(t)
	mustCreateThought(t, srv, "Spark", "design")

	first := doReq(t, srv, http.MethodGet, "/api/v1/vault/facets", "", nil, nil)
	if first.Code != http.StatusOK {
		t.Fatalf("facets -> %d: %s", first.Code, first.Body.String())
	}
	etag := first.Header().Get("ETag")
	if etag == "" {
		t.Fatalf("facets must emit a strong ETag")
	}
	if cc := first.Header().Get("Cache-Control"); cc == "" || strings.Contains(cc, "no-store") {
		t.Fatalf("facets should be revalidatable, got Cache-Control %q", cc)
	}
	if ct := first.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("facets content-type %q", ct)
	}

	// Second request is served from the hot cache: identical body + ETag.
	second := doReq(t, srv, http.MethodGet, "/api/v1/vault/facets", "", nil, nil)
	if second.Code != http.StatusOK || second.Body.String() != first.Body.String() || second.Header().Get("ETag") != etag {
		t.Fatalf("cached facets response differs from the first")
	}

	// Revalidation collapses to 304 with an empty body.
	notMod := doReq(t, srv, http.MethodGet, "/api/v1/vault/facets", "", nil, map[string]string{"If-None-Match": etag})
	if notMod.Code != http.StatusNotModified {
		t.Fatalf("expected 304 Not Modified, got %d", notMod.Code)
	}
	if notMod.Body.Len() != 0 {
		t.Fatalf("304 must not carry a body, got %q", notMod.Body.String())
	}
	if notMod.Header().Get("ETag") != etag {
		t.Fatalf("304 must echo the ETag")
	}

	// A stale tag still gets the full body (and the new ETag).
	stale := doReq(t, srv, http.MethodGet, "/api/v1/vault/facets", "", nil, map[string]string{"If-None-Match": `"stale"`})
	if stale.Code != http.StatusOK || stale.Body.Len() == 0 {
		t.Fatalf("stale If-None-Match must return 200 with body, got %d", stale.Code)
	}
}

func TestTagsCacheInvalidatedOnTagMutation(t *testing.T) {
	srv, _, _ := newCacheTestServer(t)
	mustCreateThought(t, srv, "One", "alpha")
	mustCreateThought(t, srv, "Two", "beta")

	getTags := func() (*httptest.ResponseRecorder, apitypes.ListTagsResponse) {
		rec := doReq(t, srv, http.MethodGet, "/api/v1/tags", "", nil, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("tags -> %d: %s", rec.Code, rec.Body.String())
		}
		var res apitypes.ListTagsResponse
		_ = json.Unmarshal(rec.Body.Bytes(), &res)
		return rec, res
	}
	find := func(res apitypes.ListTagsResponse, key string) *apitypes.TagItemDTO {
		for i := range res.Items {
			if res.Items[i].Key == key {
				return &res.Items[i]
			}
		}
		return nil
	}

	first, res := getTags()
	etag := first.Header().Get("ETag")
	if find(res, "alpha") == nil || find(res, "beta") == nil {
		t.Fatalf("expected both tags before rename: %+v", res.Items)
	}

	// Cached: a 304 proves the handler never re-ran the store queries.
	if rec := doReq(t, srv, http.MethodGet, "/api/v1/tags", "", nil, map[string]string{"If-None-Match": etag}); rec.Code != http.StatusNotModified {
		t.Fatalf("expected 304 for unchanged tags, got %d", rec.Code)
	}

	// Rename alpha -> gamma through the public endpoint.
	rec := doReq(t, srv, http.MethodPost, "/api/v1/tags:rename", "tok", map[string]string{"from": "alpha", "to": "gamma"}, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("rename -> %d: %s", rec.Code, rec.Body.String())
	}

	// The write must have busted the cache: the old ETag no longer validates and
	// the client gets a fresh 200 instead of a 304.
	if rec := doReq(t, srv, http.MethodGet, "/api/v1/tags", "", nil, map[string]string{"If-None-Match": etag}); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 after mutation invalidated the cache, got %d", rec.Code)
	}
	// …and the fresh body reflects the rename.
	second, res2 := getTags()
	if find(res2, "alpha") != nil || find(res2, "gamma") == nil {
		t.Fatalf("rename not visible after invalidation: %+v", res2.Items)
	}
	if second.Header().Get("ETag") == etag {
		t.Fatalf("ETag must change when the body changes")
	}

	// Tag meta (colour / pin) is part of the serialised response and must bust too.
	if rec := doReq(t, srv, http.MethodPatch, "/api/v1/tags/beta", "tok", map[string]any{"color": "#ff0000", "pinned": true}, nil); rec.Code != http.StatusOK {
		t.Fatalf("patch tag meta -> %d: %s", rec.Code, rec.Body.String())
	}
	_, res3 := getTags()
	if b := find(res3, "beta"); b == nil || !b.Pinned || b.Color != "#ff0000" {
		t.Fatalf("tag meta change not visible after invalidation: %+v", b)
	}
}

func TestBacklinksCachePerProjectAndInvalidation(t *testing.T) {
	srv, _, _ := newCacheTestServer(t)

	// Project A's document mentions Project B by weft:// URI.
	mk := func(title, doc string) apitypes.CreatorProjectDTO {
		rec := doReq(t, srv, http.MethodPost, "/api/v1/projects", "tok", map[string]any{"title": title, "markdown_doc": doc}, nil)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create project -> %d: %s", rec.Code, rec.Body.String())
		}
		var p apitypes.CreatorProjectDTO
		_ = json.Unmarshal(rec.Body.Bytes(), &p)
		return p
	}
	b := mk("Target Project", "the target")
	a := mk("Source Project", "see weft://project/"+b.ID+" for details")

	getBL := func(id string) (*httptest.ResponseRecorder, apitypes.ProjectBacklinksResponse) {
		rec := doReq(t, srv, http.MethodGet, "/api/v1/projects/"+id+"/backlinks", "", nil, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("backlinks -> %d: %s", rec.Code, rec.Body.String())
		}
		var res apitypes.ProjectBacklinksResponse
		_ = json.Unmarshal(rec.Body.Bytes(), &res)
		return rec, res
	}

	firstB, blB := getBL(b.ID)
	if len(blB.Items) == 0 {
		t.Fatalf("expected project B to have a backlink from A")
	}
	etagB := firstB.Header().Get("ETag")
	if rec := doReq(t, srv, http.MethodGet, "/api/v1/projects/"+b.ID+"/backlinks", "", nil, map[string]string{"If-None-Match": etagB}); rec.Code != http.StatusNotModified {
		t.Fatalf("expected 304 for unchanged backlinks, got %d", rec.Code)
	}

	// A (the source) has no backlinks yet, and its entry is independent of B's.
	firstA, blA := getBL(a.ID)
	if len(blA.Items) != 0 {
		t.Fatalf("expected no backlinks on the source project, got %+v", blA.Items)
	}
	if firstA.Header().Get("ETag") == etagB {
		t.Fatalf("different projects must have different ETags")
	}

	// Editing A's doc to point back at B must invalidate B's cached backlinks
	// even though the request only touched A: B's old ETag no longer validates.
	rec := doReq(t, srv, http.MethodPatch, "/api/v1/projects/"+a.ID, "tok", map[string]any{"markdown_doc": "now mentions weft://project/" + b.ID + " twice"}, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch project -> %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(t, srv, http.MethodGet, "/api/v1/projects/"+b.ID+"/backlinks", "", nil, map[string]string{"If-None-Match": etagB}); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 after a cross-project write invalidated backlinks, got %d", rec.Code)
	}

	// Creating a third project that mentions A flips A's empty result.
	c := mk("Third", "also see weft://project/"+a.ID)
	_ = c
	_, blA2 := getBL(a.ID)
	if len(blA2.Items) == 0 {
		t.Fatalf("expected A to gain a backlink after a new project mentioned it")
	}

	// Deleting a project also busts the domain.
	if rec := doReq(t, srv, http.MethodDelete, "/api/v1/projects/"+a.ID, "tok", nil, nil); rec.Code != http.StatusOK {
		t.Fatalf("delete project -> %d", rec.Code)
	}
	afterDel := doReq(t, srv, http.MethodGet, "/api/v1/projects/"+b.ID+"/backlinks", "", nil, nil)
	if afterDel.Code != http.StatusOK {
		t.Fatalf("backlinks after delete -> %d", afterDel.Code)
	}
	var blB2 apitypes.ProjectBacklinksResponse
	_ = json.Unmarshal(afterDel.Body.Bytes(), &blB2)
	for _, it := range blB2.Items {
		if it.SourceKind == "project" && it.SourceID == a.ID {
			t.Fatalf("deleted project must not appear in backlinks after invalidation: %+v", it)
		}
	}
}

func TestInsightsCacheLocaleVaryAndInvalidation(t *testing.T) {
	srv, _, _ := newCacheTestServer(t)
	mustCreateThought(t, srv, "Spark", "design")

	get := func(locale string) *httptest.ResponseRecorder {
		hdr := map[string]string{}
		if locale != "" {
			hdr["Accept-Language"] = locale
		}
		return doReq(t, srv, http.MethodGet, "/api/v1/insights", "", nil, hdr)
	}

	en := get("en")
	if en.Code != http.StatusOK || en.Body.Len() == 0 {
		t.Fatalf("insights en -> %d", en.Code)
	}
	etagEN := en.Header().Get("ETag")
	if etagEN == "" {
		t.Fatalf("insights must emit an ETag")
	}
	if v := en.Header().Get("Vary"); !strings.Contains(v, "Accept-Language") {
		t.Fatalf("locale-varying response must advertise Vary: Accept-Language, got %q", v)
	}

	zh := get("zh-CN")
	if zh.Code != http.StatusOK {
		t.Fatalf("insights zh -> %d", zh.Code)
	}
	etagZH := zh.Header().Get("ETag")
	// The ETag is a pure function of the body, so it differs across locales
	// exactly when the localised bodies do (NextActions are the only
	// locale-specific field, and may be empty on a sparse vault).
	if bodiesDiffer := zh.Body.String() != en.Body.String(); bodiesDiffer != (etagZH != etagEN) {
		t.Fatalf("ETag equality must mirror body equality (bodiesDiffer=%v)", bodiesDiffer)
	}

	// Each locale revalidates against its own tag.
	if rec := doReq(t, srv, http.MethodGet, "/api/v1/insights", "", nil, map[string]string{"If-None-Match": etagEN, "Accept-Language": "en"}); rec.Code != http.StatusNotModified {
		t.Fatalf("expected 304 for en, got %d", rec.Code)
	}
	if rec := doReq(t, srv, http.MethodGet, "/api/v1/insights", "", nil, map[string]string{"If-None-Match": etagZH, "Accept-Language": "zh-CN"}); rec.Code != http.StatusNotModified {
		t.Fatalf("expected 304 for zh-CN, got %d", rec.Code)
	}
	// Cross-locale tag does not validate — but only meaningful when the localised
	// bodies actually differ (identical bytes legitimately share an ETag).
	if zh.Body.String() != en.Body.String() {
		if rec := doReq(t, srv, http.MethodGet, "/api/v1/insights", "", nil, map[string]string{"If-None-Match": etagEN, "Accept-Language": "zh-CN"}); rec.Code != http.StatusOK {
			t.Fatalf("en tag must not validate a zh-CN response, got %d", rec.Code)
		}
	}

	// An asset write invalidates insights in every locale.
	mustCreateThought(t, srv, "Another", "design")
	if rec := doReq(t, srv, http.MethodGet, "/api/v1/insights", "", nil, map[string]string{"If-None-Match": etagEN, "Accept-Language": "en"}); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 after write invalidated insights, got %d", rec.Code)
	}
	if rec := doReq(t, srv, http.MethodGet, "/api/v1/insights", "", nil, map[string]string{"If-None-Match": etagZH, "Accept-Language": "zh-CN"}); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 after write invalidated insights (zh), got %d", rec.Code)
	}

	// Sanity: the body is still the contract-shaped DTO after the refactor.
	var dto apitypes.CreatorInsightsResponse
	if err := json.Unmarshal(get("en").Body.Bytes(), &dto); err != nil {
		t.Fatalf("insights body is not the expected DTO: %v", err)
	}
}

func TestAssetMutationInvalidatesFacetsAndTags(t *testing.T) {
	srv, vaultSvc, _ := newCacheTestServer(t)
	thought := mustCreateThought(t, srv, "Spark", "design")

	etagOf := func(path string) string {
		rec := doReq(t, srv, http.MethodGet, path, "", nil, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s -> %d", path, rec.Code)
		}
		return rec.Header().Get("ETag")
	}
	facetsETag, tagsETag := etagOf("/api/v1/vault/facets"), etagOf("/api/v1/tags")

	// PATCH the asset with a new tag → facets + tags must bust.
	rec := doReq(t, srv, http.MethodPatch, "/api/v1/vault/assets/"+thought.Asset.ID, "tok", map[string]any{"tags": []string{"design", "shipping"}}, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch asset -> %d: %s", rec.Code, rec.Body.String())
	}
	for path, old := range map[string]string{"/api/v1/vault/facets": facetsETag, "/api/v1/tags": tagsETag} {
		if r := doReq(t, srv, http.MethodGet, path, "", nil, map[string]string{"If-None-Match": old}); r.Code != http.StatusOK {
			t.Fatalf("%s must be invalidated by an asset patch (got %d)", path, r.Code)
		}
	}
	var tags apitypes.ListTagsResponse
	_ = json.Unmarshal(doReq(t, srv, http.MethodGet, "/api/v1/tags", "", nil, nil).Body.Bytes(), &tags)
	found := false
	for _, it := range tags.Items {
		if it.Key == "shipping" {
			found = true
		}
	}
	if !found {
		t.Fatalf("patched tag not visible in /api/v1/tags after invalidation: %+v", tags.Items)
	}

	// Direct ingest bypassing the HTTP layer still expires within the TTL, so a
	// short TTL is the safety net for out-of-band writes.
	facetsETag = etagOf("/api/v1/vault/facets")
	_, _, _ = vaultSvc.IngestAsset(context.Background(), kernel.IngestAssetInput{
		FilenameHint: "note.txt", Reader: strings.NewReader("out of band"), Title: "Out of band", Tags: []domain.AssetTag{},
	})
	_ = facetsETag
}

func TestAssetContentRangeETagAndCacheHeaders(t *testing.T) {
	srv, _, _ := newCacheTestServer(t)

	ingestMultipart := func(name string, content []byte) apitypes.IngestAssetResponse {
		t.Helper()
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		part, _ := mw.CreateFormFile("file", name)
		_, _ = part.Write(content)
		_ = mw.Close()
		req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1/api/v1/vault/assets:ingest", &buf)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		req.Header.Set(httpapi.TokenHeaderName, "tok")
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("ingest %s -> %d: %s", name, rec.Code, rec.Body.String())
		}
		var res apitypes.IngestAssetResponse
		_ = json.Unmarshal(rec.Body.Bytes(), &res)
		return res
	}

	// A minimal but valid MP4: a 32-byte ftyp box followed by payload.
	video := make([]byte, 0, 4096)
	video = append(video, 0, 0, 0, 0x20) // box size = 32
	video = append(video, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm', 0, 0, 2, 0, 'i', 's', 'o', 'm', 'i', 's', 'o', '2', 'm', 'p', '4', '1')
	for i := len(video); i < 4096; i++ {
		video = append(video, byte(i%251))
	}
	asset := ingestMultipart("clip.mp4", video).Asset
	if asset.Blob == nil || asset.Blob.MediaKind != "video" {
		t.Fatalf("expected the fixture to be ingested as a video asset, got %+v", asset.Blob)
	}
	base := "/api/v1/vault/assets/" + asset.ID + "/content"

	// Full response advertises byte-range support and a strong ETag.
	full := doReq(t, srv, http.MethodGet, base, "", nil, nil)
	if full.Code != http.StatusOK {
		t.Fatalf("content -> %d: %s", full.Code, full.Body.String())
	}
	if ar := full.Header().Get("Accept-Ranges"); ar != "bytes" {
		t.Fatalf("expected Accept-Ranges: bytes on 200, got %q", ar)
	}
	etag := full.Header().Get("ETag")
	if !strings.HasPrefix(etag, `"sha256:`) {
		t.Fatalf("expected a strong sha256 ETag, got %q", etag)
	}
	if ct := full.Header().Get("Content-Type"); ct != "video/mp4" {
		t.Fatalf("content-type %q", ct)
	}
	if full.Body.Len() != len(video) {
		t.Fatalf("expected full %d bytes, got %d", len(video), full.Body.Len())
	}
	// Originals are not immutable (they could be replaced); they revalidate.
	if cc := full.Header().Get("Cache-Control"); !strings.Contains(cc, "private") || strings.Contains(cc, "immutable") {
		t.Fatalf("original variant Cache-Control should be private & revalidatable, got %q", cc)
	}

	// Video seeking: Range: bytes=0-99 → 206 Partial Content with the exact slice.
	part := doReq(t, srv, http.MethodGet, base, "", nil, map[string]string{"Range": "bytes=0-99"})
	if part.Code != http.StatusPartialContent {
		t.Fatalf("expected 206 Partial Content, got %d", part.Code)
	}
	if !bytes.Equal(part.Body.Bytes(), video[:100]) {
		t.Fatalf("206 body is not bytes 0-99")
	}
	if cr := part.Header().Get("Content-Range"); cr != fmt.Sprintf("bytes 0-99/%d", len(video)) {
		t.Fatalf("Content-Range %q", cr)
	}
	if cl := part.Header().Get("Content-Length"); cl != "100" {
		t.Fatalf("Content-Length %q", cl)
	}
	if ar := part.Header().Get("Accept-Ranges"); ar != "bytes" {
		t.Fatalf("expected Accept-Ranges: bytes on 206, got %q", ar)
	}
	if part.Header().Get("ETag") != etag {
		t.Fatalf("206 must carry the same ETag as the full representation")
	}

	// A middle/suffix range for a tail seek.
	suffix := doReq(t, srv, http.MethodGet, base, "", nil, map[string]string{"Range": "bytes=-16"})
	if suffix.Code != http.StatusPartialContent || !bytes.Equal(suffix.Body.Bytes(), video[len(video)-16:]) {
		t.Fatalf("suffix range -> %d len=%d", suffix.Code, suffix.Body.Len())
	}

	// Revalidation: If-None-Match → 304 with no body.
	notMod := doReq(t, srv, http.MethodGet, base, "", nil, map[string]string{"If-None-Match": etag})
	if notMod.Code != http.StatusNotModified || notMod.Body.Len() != 0 {
		t.Fatalf("expected bodiless 304, got %d len=%d", notMod.Code, notMod.Body.Len())
	}
	// Range + matching If-None-Match: 304 wins (RFC 9110 §13.1.4).
	notModRange := doReq(t, srv, http.MethodGet, base, "", nil, map[string]string{"Range": "bytes=0-9", "If-None-Match": etag})
	if notModRange.Code != http.StatusNotModified {
		t.Fatalf("If-None-Match should take precedence over Range, got %d", notModRange.Code)
	}
	// If-Range with a non-matching ETag falls back to the full representation.
	ifRange := doReq(t, srv, http.MethodGet, base, "", nil, map[string]string{"Range": "bytes=0-9", "If-Range": `"nope"`})
	if ifRange.Code != http.StatusOK || ifRange.Body.Len() != len(video) {
		t.Fatalf("If-Range mismatch should serve full body, got %d len=%d", ifRange.Code, ifRange.Body.Len())
	}
	// An unsatisfiable range is a 416, not a 500.
	bad := doReq(t, srv, http.MethodGet, base, "", nil, map[string]string{"Range": "bytes=999999999-"})
	if bad.Code != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("expected 416 for an unsatisfiable range, got %d", bad.Code)
	}
}

func TestDerivedVariantIsImmutable(t *testing.T) {
	srv, vaultSvc, _ := newCacheTestServer(t)
	ctx := context.Background()

	// A PNG generated with the stdlib encoder so the raster analysis worker
	// reliably decodes it and produces a real thumb256.
	pngImg := image.NewRGBA(image.Rect(0, 0, 320, 200))
	for y := 0; y < 200; y++ {
		for x := 0; x < 320; x++ {
			pngImg.Set(x, y, color.RGBA{R: uint8(x % 256), G: uint8(y % 256), B: 0x80, A: 0xff})
		}
	}
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, pngImg); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	asset, _, err := vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "dot.png", Reader: bytes.NewReader(pngBuf.Bytes()), Title: "dot"})
	if err != nil {
		t.Fatalf("ingest png: %v", err)
	}
	if asset.Blob == nil || !cas.IsRaster(asset.Blob.MIME) {
		t.Fatalf("fixture must be a raster image asset, got %+v", asset.Blob)
	}

	// The analysis worker runs asynchronously; poll briefly for the derived file.
	deadline := time.Now().Add(5 * time.Second)
	var thumb *httptest.ResponseRecorder
	for time.Now().Before(deadline) {
		thumb = doReq(t, srv, http.MethodGet, "/api/v1/vault/assets/"+asset.ID+"/content?variant=thumb256", "", nil, nil)
		if thumb.Code == http.StatusOK {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if thumb == nil || thumb.Code != http.StatusOK {
		t.Fatalf("thumb256 never became available: %d", thumb.Code)
	}
	// An upgrade can draw a cover again. Only an address that names the edition may be kept for good, and those are the
	// addresses Weft hands out.
	if cc := thumb.Header().Get("Cache-Control"); cc != "private, max-age=60" {
		t.Fatalf("an address without an edition must not be kept, got %q", cc)
	}
	var dto apitypes.AssetDTO
	if err := json.Unmarshal(doReq(t, srv, http.MethodGet, "/api/v1/vault/assets/"+asset.ID, "", nil, nil).Body.Bytes(), &dto); err != nil {
		t.Fatal(err)
	}
	for _, address := range []string{dto.ThumbURL, dto.PreviewURL} {
		if cc := doReq(t, srv, http.MethodGet, address, "", nil, nil).Header().Get("Cache-Control"); cc != "public, max-age=31536000, immutable" {
			t.Fatalf("%s must be immutable, got %q", address, cc)
		}
	}
	old := fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=thumb256&v=%d", asset.ID, store.PreviewVersion-1)
	if cc := doReq(t, srv, http.MethodGet, old, "", nil, nil).Header().Get("Cache-Control"); cc != "private, max-age=60" {
		t.Fatalf("the address of an older edition must not be kept, got %q", cc)
	}
	if ar := thumb.Header().Get("Accept-Ranges"); ar != "bytes" {
		t.Fatalf("derived variant must advertise Accept-Ranges, got %q", ar)
	}
	etag := thumb.Header().Get("ETag")
	if !strings.Contains(etag, ":thumb256:v") {
		t.Fatalf("derived ETag should encode variant + edition, got %q", etag)
	}
	if rec := doReq(t, srv, http.MethodGet, "/api/v1/vault/assets/"+asset.ID+"/content?variant=thumb256", "", nil, map[string]string{"If-None-Match": etag}); rec.Code != http.StatusNotModified {
		t.Fatalf("derived variant should 304 on If-None-Match, got %d", rec.Code)
	}
}

func TestLoopbackMediaServerRangeAnd304(t *testing.T) {
	ctx := context.Background()
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir() + "/vault", Workers: 1})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	mediaSrv, err := httpapi.NewMediaServer(vaultSvc, httpapi.MediaServerOptions{AllowedOrigin: "http://127.0.0.1:5178"})
	if err != nil {
		t.Fatalf("NewMediaServer: %v", err)
	}

	video := append([]byte{0, 0, 0, 0x20, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm', 0, 0, 2, 0, 'i', 's', 'o', 'm', 'i', 's', 'o', '2', 'm', 'p', '4', '1'}, bytes.Repeat([]byte{7}, 512)...)
	asset, _, err := vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "clip.mp4", Reader: bytes.NewReader(video), Title: "clip"})
	if err != nil {
		t.Fatalf("ingest: %v", err)
	}
	capInfo, err := mediaSrv.IssueCapability(asset.ID, "original")
	if err != nil {
		t.Fatalf("IssueCapability: %v", err)
	}

	serve := func(hdr map[string]string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1"+capInfo.URL, nil)
		for k, v := range hdr {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		mediaSrv.ServeHTTP(rec, req)
		return rec
	}

	full := serve(nil)
	if full.Code != http.StatusOK {
		t.Fatalf("media -> %d: %s", full.Code, full.Body.String())
	}
	if ar := full.Header().Get("Accept-Ranges"); ar != "bytes" {
		t.Fatalf("loopback media must advertise Accept-Ranges: bytes, got %q", ar)
	}
	if cc := full.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("capability URLs must stay no-store, got %q", cc)
	}
	etag := full.Header().Get("ETag")
	if etag == "" {
		t.Fatalf("loopback media must emit an ETag")
	}

	if rec := serve(map[string]string{"Range": "bytes=0-99"}); rec.Code != http.StatusPartialContent || !bytes.Equal(rec.Body.Bytes(), video[:100]) {
		t.Fatalf("loopback media Range -> %d len=%d", rec.Code, rec.Body.Len())
	}
	if rec := serve(map[string]string{"If-None-Match": etag}); rec.Code != http.StatusNotModified || rec.Body.Len() != 0 {
		t.Fatalf("loopback media If-None-Match -> %d len=%d", rec.Code, rec.Body.Len())
	}
}

func TestHeadRequestsGetCacheHeadersWithoutBody(t *testing.T) {
	srv, _, _ := newCacheTestServer(t)
	mustCreateThought(t, srv, "Spark", "design")

	req := httptest.NewRequest(http.MethodHead, "http://127.0.0.1/api/v1/vault/facets", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("HEAD facets -> %d", rec.Code)
	}
	if rec.Header().Get("ETag") == "" {
		t.Fatalf("HEAD must carry the ETag so clients can revalidate")
	}
	// httptest's recorder does not suppress bodies for HEAD, so only assert the
	// status/headers here; net/http drops the body on the wire.
}
