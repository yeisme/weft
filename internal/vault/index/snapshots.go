package index

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func countMap(keys []string, src map[string]*bitset) map[string]int {
	out := make(map[string]int, len(keys))
	for _, k := range keys {
		out[k] = 0
	}
	for k, bs := range src {
		out[k] = bs.count()
	}
	return out
}

func (e *Engine) Facets() (apitypes.VaultFacetsResponse, []byte) {
	e.mu.RLock()
	if e.facetsCacheGen == e.generation && len(e.facetsCacheJSON) > 0 {
		dto, raw := e.facetsCacheDTO, e.facetsCacheJSON
		e.mu.RUnlock()
		return dto, raw
	}
	e.mu.RUnlock()

	e.mu.Lock()
	defer e.mu.Unlock()
	if e.facetsCacheGen == e.generation && len(e.facetsCacheJSON) > 0 {
		return e.facetsCacheDTO, e.facetsCacheJSON
	}

	total := e.allActive.count()
	smart := make(map[string]int)
	for _, c := range e.collections {
		if c.Kind == domain.CollectionSmart {
			smart[c.ID] = e.evalCountLocked(c.QueryExpr)
		}
	}
	dto := apitypes.VaultFacetsResponse{
		Total:             total,
		UntaggedCount:     total - e.hasTag.count(),
		UnfiledCount:      e.unfiledLocked(),
		ByStage:           countMap([]string{"spark", "curated", "building", "realized", "monetized"}, e.byStage),
		ByMediaKind:       countMap([]string{"image", "video", "audio", "document", "interactive"}, e.byMediaKind),
		BySourceType:      countMap([]string{"local", "web", "ai_chat", "cli", "mcp", "skill"}, e.bySourceType),
		ByAspect:          countMap([]string{"square", "wide", "portrait", "landscape"}, e.byAspect),
		ByQA:              countMap([]string{"approved", "pending", "rejected"}, e.byQA),
		Tags:              e.topTagsLocked(50),
		TopColors:         e.topColorsLocked(8),
		SmartFolderCounts: smart,
	}
	e.facetsCacheGen, e.facetsCacheDTO, e.facetsCacheJSON = e.generation, dto, marshalCompact(struct {
		apitypes.VaultFacetsResponse
		ByFamily map[string]int `json:"by_family"`
	}{dto, countMap(nil, e.byFamily)})
	return dto, e.facetsCacheJSON
}

// unfiledLocked counts what still waits to be sorted: sparks that lie in no folder.
func (e *Engine) unfiledLocked() int {
	sparks := e.byStage[string(domain.StageSpark)]
	if sparks == nil {
		return 0
	}
	loose := sparks.clone(len(sparks.words))
	for _, inFolder := range e.byCollection {
		loose.andNotWith(inFolder)
	}
	return loose.count()
}

func (e *Engine) TagCounts() (map[string]int, int) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	counts := make(map[string]int, len(e.byTag))
	for k, bs := range e.byTag {
		if !strings.HasPrefix(k, "tag:") {
			if c := bs.count(); c > 0 {
				counts[k] = c
			}
		}
	}
	return counts, e.allActive.count() - e.hasTag.count()
}

func (e *Engine) Insights() (apitypes.CreatorInsightsResponse, []byte) {
	e.mu.RLock()
	if e.insightsCacheGen == e.generation && e.insightsCacheTGen == e.telemetryGen && len(e.insightsCacheJSON) > 0 {
		dto, raw := e.insightsCacheDTO, e.insightsCacheJSON
		e.mu.RUnlock()
		return dto, raw
	}
	e.mu.RUnlock()

	e.mu.Lock()
	defer e.mu.Unlock()
	if e.insightsCacheGen == e.generation && e.insightsCacheTGen == e.telemetryGen && len(e.insightsCacheJSON) > 0 {
		return e.insightsCacheDTO, e.insightsCacheJSON
	}

	now := time.Now().UTC()
	total, untagged := e.allActive.count(), e.allActive.count()-e.hasTag.count()
	taggedPct := 0
	if total > 0 {
		taggedPct = ((total - untagged) * 100) / total
	}

	var totalBytes int64
	dayCounts := make(map[string]int, 14)
	cutoffDay := now.AddDate(0, 0, -13).Truncate(24 * time.Hour)
	e.allActive.forEach(func(ord uint32) {
		d := &e.docs[ord]
		totalBytes += d.size
		if !d.asset.CreatedAt.Before(cutoffDay) {
			dayCounts[d.asset.CreatedAt.UTC().Format("2006-01-02")]++
		}
	})
	velocity := make([]apitypes.DailyVelocityDTO, 0, 14)
	for i := 13; i >= 0; i-- {
		day := now.AddDate(0, 0, -i).Format("2006-01-02")
		velocity = append(velocity, apitypes.DailyVelocityDTO{Date: day, Count: dayCounts[day]})
	}

	bsCnt := func(m map[string]*bitset, k string) int {
		if bs := m[k]; bs != nil {
			return bs.count()
		}
		return 0
	}
	var byKind []apitypes.MediaKindCountDTO
	for _, k := range []string{"image", "document", "video", "audio", "interactive"} {
		byKind = append(byKind, apitypes.MediaKindCountDTO{Kind: k, Count: bsCnt(e.byMediaKind, k)})
	}
	var bySource []apitypes.SourceTypeCountDTO
	for _, s := range []string{"local", "web", "ai_chat", "cli", "mcp", "skill"} {
		bySource = append(bySource, apitypes.SourceTypeCountDTO{Source: s, Count: bsCnt(e.bySourceType, s)})
	}
	topBuckets := e.topTagsLocked(12)
	topTags := make([]apitypes.TagCountDTO, len(topBuckets))
	for i, b := range topBuckets {
		topTags[i] = apitypes.TagCountDTO{Tag: b.Value, Count: b.Count}
	}

	var stages []apitypes.FunnelStageDTO
	for _, st := range []string{"spark", "curated", "building", "realized", "monetized"} {
		c, pct := bsCnt(e.byStage, st), 0
		if total > 0 {
			pct = (c * 100) / total
		}
		stages = append(stages, apitypes.FunnelStageDTO{Stage: st, Count: c, Pct: pct})
	}

	var activeProj, realizedProj, monetizedPacks, staleBuild, realizedUnpacked int
	var totalExports, totalRevenue int64
	currency, staleCutoff := "USD", now.AddDate(0, 0, -7)
	for _, p := range e.projects {
		totalExports += p.ExportCount
		totalRevenue += p.RevenueCents
		if p.Currency != "" {
			currency = p.Currency
		}
		switch p.Stage {
		case domain.ProjectIdea, domain.ProjectBuilding:
			activeProj++
			if p.UpdatedAt.Before(staleCutoff) {
				staleBuild++
			}
		case domain.ProjectRealized:
			realizedProj++
			if p.ExportCount == 0 {
				realizedUnpacked++
			}
		case domain.ProjectMonetized:
			monetizedPacks++
		}
	}

	nextActions := make([]apitypes.NextActionDTO, 0, 4)
	addAct := func(id, kind, title string, cnt int, q string) {
		if cnt > 0 {
			nextActions = append(nextActions, apitypes.NextActionDTO{ID: id, Kind: kind, Title: title, Count: cnt, Query: q})
		}
	}
	if n := e.evalCountLocked("stage:spark -has:tag"); n > 0 {
		addAct("untagged_sparks", "triage", fmt.Sprintf("%d untagged sparks ready for Auto-Tag", n), n, "stage:spark -has:tag")
	}
	if n := e.evalCountLocked("stage:spark rating:>=4"); n > 0 {
		addAct("high_rated_sparks", "realize", fmt.Sprintf("%d top-rated sparks ready for Build", n), n, "stage:spark rating:>=4")
	}
	addAct("stale_projects", "build", fmt.Sprintf("%d building projects untouched for 7+ days", staleBuild), staleBuild, "stage:building")
	addAct("ready_monetize", "monetize", fmt.Sprintf("%d realized works ready to package", realizedUnpacked), realizedUnpacked, "stage:realized")

	ts := e.telemetrySnap
	adopt := 0
	if ts.ProposalsTotal > 0 {
		adopt = (ts.ProposalsApplied * 100) / ts.ProposalsTotal
	}
	topTools := make([]apitypes.TopToolTelemetryDTO, len(ts.TopTools))
	for i, r := range ts.TopTools {
		topTools[i] = apitypes.TopToolTelemetryDTO{Name: r.Name, Calls: r.Calls, AvgMS: r.AvgMS, ErrorCount: r.ErrorCount}
	}
	bySkill := make([]apitypes.SkillTelemetryDTO, len(ts.BySkill))
	for i, r := range ts.BySkill {
		bySkill[i] = apitypes.SkillTelemetryDTO{SkillID: r.SkillID, Runs: r.Runs, Applied: r.Applied}
	}
	recent := make([]apitypes.TelemetryEventDTO, len(ts.Recent))
	for i, r := range ts.Recent {
		recent[i] = apitypes.TelemetryEventDTO{ID: r.ID, Kind: r.Kind, Name: r.Name, Status: r.Status, DurationMS: r.DurationMS, CreatedAt: r.CreatedAt}
	}

	dto := apitypes.CreatorInsightsResponse{
		GeneratedAt: now,
		IndexStats:  apitypes.InsightsIndexStatsDTO{IndexedAssets: total, LastQueryMS: float64(e.lastQueryNS.Load()) / 1e6, CacheHit: true},
		Distribution: apitypes.InsightsDistributionDTO{
			TotalAssets: total, TotalBytes: totalBytes, TaggedPct: taggedPct, UntaggedCount: untagged,
			ByMediaKind: byKind, BySourceType: bySource, TopTags: topTags, TopColors: e.topColorsLocked(8), DailyVelocity: velocity,
		},
		Funnel: apitypes.InsightsFunnelDTO{
			Stages: stages, ActiveProjects: activeProj, RealizedProjects: realizedProj, MonetizedPacks: monetizedPacks,
			TotalExports: totalExports, TotalRevenueCents: totalRevenue, Currency: currency, NextActions: nextActions,
		},
		Telemetry: apitypes.InsightsTelemetryDTO{
			TotalMCPCalls: ts.TotalMCPCalls, TotalSkillRuns: ts.TotalSkillRuns, TotalCLICmds: ts.TotalCLICmds,
			ProposalsApplied: ts.ProposalsApplied, AdoptionPct: adopt, AvgLatencyMS: ts.AvgLatencyMS,
			TopTools: topTools, BySkill: bySkill, RecentEvents: recent,
		},
	}
	e.insightsCacheGen, e.insightsCacheTGen, e.insightsCacheDTO, e.insightsCacheJSON = e.generation, e.telemetryGen, dto, marshalCompact(dto)
	return dto, e.insightsCacheJSON
}

func (e *Engine) topTagsLocked(limit int) []apitypes.FacetBucketDTO {
	out := make([]apitypes.FacetBucketDTO, 0, len(e.byTag))
	for k, bs := range e.byTag {
		if !strings.HasPrefix(k, "tag:") {
			if c := bs.count(); c > 0 {
				out = append(out, apitypes.FacetBucketDTO{Value: k, Count: c})
			}
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Value < out[j].Value
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

func (e *Engine) topColorsLocked(limit int) []string {
	freq := make(map[string]int, 32)
	e.allActive.forEach(func(ord uint32) {
		if b := e.docs[ord].asset.Blob; b != nil {
			for _, hx := range b.Palette {
				if norm := strings.ToUpper(strings.TrimSpace(hx)); len(norm) == 7 && norm[0] == '#' {
					freq[norm]++
				}
			}
		}
	})
	type kv struct {
		c string
		n int
	}
	list := make([]kv, 0, len(freq))
	for c, n := range freq {
		list = append(list, kv{c, n})
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].n != list[j].n {
			return list[i].n > list[j].n
		}
		return list[i].c < list[j].c
	})
	out := make([]string, min(limit, len(list)))
	for i := range out {
		out[i] = list[i].c
	}
	return out
}
