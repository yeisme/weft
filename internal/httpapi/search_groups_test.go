package httpapi

import (
	"testing"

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
