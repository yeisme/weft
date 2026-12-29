package httpapi

import (
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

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
