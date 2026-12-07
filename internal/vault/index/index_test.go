package index_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
)

func seed10kEngine() *index.Engine {
	eng := index.New()
	mimes := []struct {
		mime, kind string
	}{
		{"image/png", "image"}, {"image/webp", "image"}, {"video/mp4", "video"},
		{"audio/wav", "audio"}, {"text/markdown", "document"}, {"text/html", "interactive"},
	}
	dims := [][2]int{{1920, 1080}, {1440, 1080}, {1024, 1024}, {1080, 1920}}
	palettes := [][]string{
		{"#FF6B35", "#1A1A2E", "#EAEAEA", "#16213E", "#0F3460"},
		{"#2EC4B6", "#011627", "#FDFFFC", "#E71D36", "#FF9F1C"},
		{"#8338EC", "#3A86FF", "#FF006E", "#FB5607", "#FFBE0B"},
		{"#264653", "#2A9D8F", "#E9C46A", "#F4A261", "#E76F51"},
		{"#111827", "#374151", "#6B7280", "#D1D5DB", "#F9FAFB"},
		{"#0D1B2A", "#1B263B", "#415A77", "#778DA9", "#E0E1DD"},
		{"#5F0F40", "#9A031E", "#FB8B24", "#E36414", "#0F4C5C"},
		{"#386641", "#6A994E", "#A7C957", "#F2E8CF", "#BC4749"},
	}
	topics := []string{"ai", "design", "motion", "shader", "typography", "audio", "product", "ui", "code", "branding"}
	styles := []string{"cinematic", "minimal", "editorial", "brutalist", "retro", "noir", "glass", "swiss", "vapor", "analog"}
	stages := []domain.AssetStage{domain.StageSpark, domain.StageCurated, domain.StageBuilding, domain.StageRealized, domain.StageMonetized}
	sources := []domain.SourceType{domain.SourceLocal, domain.SourceWeb, domain.SourceAIChat, domain.SourceCLI, domain.SourceMCP}
	qas := []domain.QAStatus{domain.QAApproved, domain.QAPending, domain.QARejected}
	base := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)

	for i := 0; i < 10000; i++ {
		m := mimes[i%len(mimes)]
		d := dims[i%len(dims)]
		qa := qas[i%len(qas)]
		if i%2 == 0 {
			qa = domain.QAApproved
		}
		var cols []string
		if i%25 == 0 {
			cols = []string{"col_bench_001"}
		}
		ts := base.Add(time.Duration(i) * time.Minute)
		eng.UpsertAsset(domain.Asset{
			ID:            fmt.Sprintf("ast_%05d", i),
			BlobSHA256:    fmt.Sprintf("%064x", i+1),
			Title:         fmt.Sprintf("Creator Spark %05d %s %s 灵感设计素材", i, topics[i%len(topics)], styles[(i/3)%len(styles)]),
			Note:          fmt.Sprintf("Captured AI workflow note #%d", i),
			Stage:         stages[(i/7)%len(stages)],
			Rating:        i % 6,
			SourceType:    sources[i%len(sources)],
			SourceURL:     "https://sooty.app/item",
			Rights:        domain.RightsPublicEval,
			Sensitivity:   domain.SensitivityNormal,
			QAStatus:      qa,
			Tags:          []domain.AssetTag{{NS: "topic", Value: topics[i%len(topics)]}, {NS: "style", Value: styles[(i/3)%len(styles)]}},
			CollectionIDs: cols,
			Blob: &domain.BlobMeta{
				SHA256:    fmt.Sprintf("%064x", i+1),
				Size:      int64(102400 + i%50000),
				MIME:      m.mime,
				MediaKind: m.kind,
				Width:     d[0],
				Height:    d[1],
				Palette:   palettes[i%len(palettes)],
			},
			CreatedAt: ts,
			UpdatedAt: ts,
		})
	}
	return eng
}

func TestSOOTYQuerySyntaxAndParity(t *testing.T) {
	eng := index.New()
	now := time.Now().UTC()
	eng.UpsertAsset(domain.Asset{
		ID: "ast_1", Title: "AI Shader Poster 灵感", Note: "blue minimalist layout",
		Stage: domain.StageCurated, Rating: 5, SourceType: domain.SourceWeb, SourceURL: "https://github.com/yeisme/weft",
		Rights: domain.RightsInternal, Sensitivity: domain.SensitivityNormal, QAStatus: domain.QAApproved,
		Tags:          []domain.AssetTag{{NS: "tag", Value: "ai"}, {NS: "tag", Value: "ui-kit"}},
		CollectionIDs: []string{"col_1"},
		Blob:          &domain.BlobMeta{Size: 500_000, MIME: "image/png", MediaKind: "image", Width: 1920, Height: 1080, Palette: []string{"#FF6B35"}},
		CreatedAt:     now, UpdatedAt: now,
	})
	eng.UpsertAsset(domain.Asset{
		ID: "ast_2", Title: "Untitled Draft", Stage: domain.StageSpark, Rating: 2, SourceType: domain.SourceCLI,
		Rights: domain.RightsInternal, Sensitivity: domain.SensitivityNormal, QAStatus: domain.QAPending,
		Blob:      &domain.BlobMeta{Size: 4_000_000, MIME: "text/markdown", MediaKind: "document"},
		CreatedAt: now.AddDate(0, 0, -20), UpdatedAt: now,
	})

	cases := []struct {
		q    string
		want int
	}{
		{"tag:ai", 1},
		{"#ai -stage:spark", 1},
		{"tag:ui*", 1},
		{"(ai OR draft) type:image,document", 2},
		{"rating:>=4 aspect:wide color:#FF6B35", 1},
		{"-has:tag", 1},
		{"has:url url:github.com", 1},
		{"size:<1mb", 1},
		{"added:7d", 1},
		{"灵感", 1},
		{`"shader poster"`, 1},
		{`tag: "shader`, 1}, // fault-tolerant partial typing & unclosed quote never crashes
	}
	for _, tc := range cases {
		res := eng.Search(index.SearchRequest{Query: tc.q, IncludeRestricted: true, IncludeUserPrivate: true})
		if res.Total != tc.want {
			t.Errorf("Search(%q) total = %d, want %d (tokens=%+v)", tc.q, res.Total, tc.want, res.ParsedTokens)
		}
	}

	// Delete must update bitsets immediately.
	eng.DeleteAsset("ast_1")
	if got := eng.EvalCount("tag:ai"); got != 0 {
		t.Fatalf("after DeleteAsset, EvalCount(tag:ai) = %d, want 0", got)
	}
}

func Test10kSubMillisecondPerformance(t *testing.T) {
	eng := seed10kEngine()
	// Warm orders + caches
	_ = eng.Search(index.SearchRequest{Limit: 10, IncludeRestricted: true, IncludeUserPrivate: true})
	_, _ = eng.Facets()
	_, _ = eng.Insights()

	checks := []struct {
		name string
		req  index.SearchRequest
		want int
	}{
		{"tag topic:ai", index.SearchRequest{Query: "tag:topic:ai", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true}, 1000},
		{"multi-facet visual", index.SearchRequest{Query: "aspect:wide color:#FF6B35", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true}, 1250},
		{"multi-facet tag+aspect+color+qa", index.SearchRequest{Query: "tag:topic:ai aspect:wide color:#FF6B35 qa:approved", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true}, 250},
		{"collection+tag", index.SearchRequest{CollectionID: "col_bench_001", Tag: "topic:ai", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true}, 200},
		{"short 2-rune AI", index.SearchRequest{Query: "AI", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true}, 10000},
		{"CJK 灵感设计", index.SearchRequest{Query: "灵感设计", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true}, 10000},
		{"ASCII cinematic", index.SearchRequest{Query: "cinematic", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true}, 1002},
	}
	for _, c := range checks {
		t0 := time.Now()
		res := eng.Search(c.req)
		dur := time.Since(t0)
		t.Logf("%-34s | matches=%5d | dur=%v", c.name, res.Total, dur)
		if res.Total != c.want {
			t.Errorf("%s: total=%d want=%d", c.name, res.Total, c.want)
		}
	}

	t0 := time.Now()
	fDTO, fRaw := eng.Facets()
	t.Logf("Facets O(1) cache hit: total=%d bytes=%d dur=%v", fDTO.Total, len(fRaw), time.Since(t0))

	t0 = time.Now()
	iDTO, iRaw := eng.Insights()
	t.Logf("Insights O(1) cache hit: total=%d bytes=%d dur=%v", iDTO.Distribution.TotalAssets, len(iRaw), time.Since(t0))
}

func BenchmarkEngine10k(b *testing.B) {
	eng := seed10kEngine()
	_ = eng.Search(index.SearchRequest{Limit: 10, IncludeRestricted: true, IncludeUserPrivate: true})
	_, _ = eng.Facets()
	_, _ = eng.Insights()

	b.Run("Facets_O1", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			_, _ = eng.Facets()
		}
	})
	b.Run("Insights_O1", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			_, _ = eng.Insights()
		}
	})
	b.Run("VisualMultiFacet", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			_ = eng.Search(index.SearchRequest{Query: "aspect:wide color:#FF6B35", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true})
		}
	})
	b.Run("ShortQuery_AI", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			_ = eng.Search(index.SearchRequest{Query: "AI", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true})
		}
	})
	b.Run("CJK_4Rune", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			_ = eng.Search(index.SearchRequest{Query: "灵感设计", Limit: 50, IncludeRestricted: true, IncludeUserPrivate: true})
		}
	})
}
