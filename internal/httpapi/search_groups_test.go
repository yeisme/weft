package httpapi

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestUnifiedSearchDoesNotReportReadFailureAsNoMatches(t *testing.T) {
	ctx := t.Context()
	srv, tok, _ := newTestV3Server(t, true)
	st, err := srv.metadataStore()
	if err != nil {
		t.Fatal(err)
	}
	p, err := st.CreatePrototype(ctx, domain.Prototype{Title: "Almanac", Slug: "almanac"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreatePrototypeScreen(ctx, domain.PrototypeScreen{PrototypeID: p.ID, Title: "Plates", Slug: "plates"}); err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Almanac"}, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := st.DB().ExecContext(ctx, `UPDATE prototype_screens SET position='invalid-position' WHERE prototype_id=?`, p.ID); err != nil {
		t.Fatal(err)
	}
	for _, scope := range []string{"projects", "all"} {
		page, err := ExecuteUnifiedSearch(ctx, st, srv.index, UnifiedSearchOptions{Query: "Almanac", Scope: scope})
		if err != nil || page.Total != 1 || len(page.Hits) != 1 || page.Hits[0].EntityKind != "project" {
			t.Errorf("healthy match lost for %s: %+v %v", scope, page, err)
		}
	}
	for _, query := range []string{"scope=prototypes&q=Almanac", "scope=all&q=unrelated"} {
		rec := doV3Req(t, srv, http.MethodGet, "/api/v1/search?"+query, tok, nil)
		body := rec.Body.String()
		if rec.Code != http.StatusInternalServerError || !strings.Contains(body, `"code":"INTERNAL"`) || !strings.Contains(body, `"retryable":true`) {
			t.Errorf("%s: want retryable read error, got %d %s", query, rec.Code, body)
		}
		if strings.Contains(body, "invalid-position") || strings.Contains(body, "prototype_screens") || strings.Contains(body, "Almanac") {
			t.Errorf("read error exposed data: %s", body)
		}
	}
	healthy, err := ExecuteUnifiedSearch(ctx, st, srv.index, UnifiedSearchOptions{Scope: "projects", Query: "unrelated"})
	if err != nil || healthy.Total != 0 {
		t.Errorf("unrelated source masked a valid empty result: %+v %v", healthy, err)
	}
}

func TestUnifiedSearchDistinguishesFailedSkippedAndCanceledReads(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "closed.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err := st.Close(); err != nil {
		t.Fatal(err)
	}
	idx := index.New()
	for _, scope := range []string{"tasks", "topics", "projects", "prototypes", "digests", "tags", "all", ""} {
		_, err := ExecuteUnifiedSearch(ctx, st, idx, UnifiedSearchOptions{Scope: scope})
		if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrInternal || !apiErr.Retryable || apiErr.Cause == nil {
			t.Errorf("%q: want a retryable read error with cause, got %v", scope, err)
		}
	}
	for _, opts := range []UnifiedSearchOptions{{Scope: "assets"}, {Scope: "tasks", Stage: "building"}, {Scope: "digests", Tag: "print"}, {MediaKind: "image"}} {
		if _, err := ExecuteUnifiedSearch(ctx, st, idx, opts); err != nil {
			t.Errorf("unrequested source with %+v: %v", opts, err)
		}
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := ExecuteUnifiedSearch(canceled, st, idx, UnifiedSearchOptions{Scope: "assets"}); !errors.Is(err, context.Canceled) {
		t.Errorf("lost cancellation: %v", err)
	}
}

func TestUnifiedSearchPreservesScopeTotalsAndStableTies(t *testing.T) {
	tied := func(kind string) []scoredHit {
		return []scoredHit{{score: 100, hit: apitypes.SearchHitDTO{EntityKind: kind, Title: "Same"}}}
	}
	g := searchGroups{
		assetHits: tied("asset"), assetTotal: 12, prototypeHits: tied("prototype"), taskHits: tied("task"),
		topicHits: tied("topic"), projectHits: tied("project"), digestHits: tied("digest"), tagHits: tied("tag"),
	}
	page := g.response("Same", "all", 4)
	if page.Total != 18 || page.Counts.Assets != 12 || len(page.Hits) != 4 {
		t.Fatalf("unexpected combined page: %+v", page)
	}
	for i, kind := range []string{"asset", "prototype", "topic", "project"} {
		hit := page.Hits[i]
		if hit.EntityKind != kind || hit.Meta == nil || hit.MatchedTerms == nil {
			t.Errorf("hit %d: %+v", i, hit)
		}
	}
	for _, kind := range []string{"asset", "prototype", "topic", "project", "task", "digest", "tag"} {
		scoped := g.response("Same", kind+"s", 1)
		want := 1
		if kind == "asset" {
			want = 12
		}
		if scoped.Total != want || scoped.Counts != page.Counts || len(scoped.Hits) != 1 || scoped.Hits[0].EntityKind != kind {
			t.Errorf("%s: %+v", kind, scoped)
		}
	}
}

func TestUnifiedSearchIncludesScreenNamesAcrossScopes(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "search.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	for _, name := range []string{"earlier", "later", "unrelated"} {
		p, err := st.CreatePrototype(ctx, domain.Prototype{Title: "Sheet", Slug: name, Tags: []string{"print"}})
		if err != nil {
			t.Fatal(err)
		}
		if name == "unrelated" {
			continue
		}
		for _, label := range []string{"cover", "inside"} {
			_, err = st.CreatePrototypeScreen(ctx, domain.PrototypeScreen{PrototypeID: p.ID, Title: "校样", Slug: "almanac-" + label})
			if err != nil {
				t.Fatal(err)
			}
		}
	}
	// Use distinct timestamps to make the same-title tie deterministic.
	if _, err := st.DB().ExecContext(ctx, `UPDATE prototypes SET updated_at=CASE slug WHEN 'earlier' THEN '2025-01-01T00:00:00Z' ELSE '2025-01-02T00:00:00Z' END`); err != nil {
		t.Fatal(err)
	}
	for _, scope := range []string{"prototypes", "assets"} {
		page, err := ExecuteUnifiedSearch(ctx, st, nil, UnifiedSearchOptions{Query: "校样 almanac", Scope: scope, Tag: "PRINT", Limit: 1})
		if err != nil || page.Counts.Prototypes != 2 {
			t.Fatalf("cross-scope screen matches: %+v %v", page, err)
		}
		if scope == "assets" {
			if page.Total != 0 || len(page.Hits) != 0 {
				t.Fatalf("prototype leaked into asset search: %+v", page)
			}
			continue
		}
		if page.Total != 2 || len(page.Hits) != 1 || page.Hits[0].Meta["slug"] != "later" || page.Hits[0].Meta["screen_count"] != 2 {
			t.Fatalf("tie, limit or screen count changed: %+v", page)
		}
	}
}
