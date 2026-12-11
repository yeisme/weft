package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

type cachedInsightsEntry struct {
	gen     uint64
	rawEN   []byte
	rawZH   []byte
	builtAt time.Time
}

func (s *Server) handleInsights(w http.ResponseWriter, r *http.Request) {
	if s.index == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault index unavailable", nil)
		return
	}
	locale := requestLocale(r)
	// The representation is selected by Accept-Language (or ?locale), so the
	// response must advertise that for any shared HTTP cache.
	w.Header().Set("Vary", "Accept-Language")
	// Two cache layers. The hot-query cache is the HTTP read-through: it serves
	// the serialised body + ETag and turns repeat visits into a 304. Inside it,
	// renderInsights keeps the pre-existing signature-keyed 30s render cache,
	// which re-renders the moment the index generation / telemetry / pulse
	// signature changes. Mutations invalidate the outer layer explicitly (see
	// assetMutationDomains / tagMutationDomains / projectMutationDomains), so a
	// write is visible on the very next request.
	entry, hit := s.readThroughHotCache(cacheDomainKey(cacheDomainInsights, locale), func() []byte {
		return s.renderInsights(r, locale)
	})
	if !hit {
		writeErrorCode(w, domain.ErrInternal, "insights unavailable", nil)
		return
	}
	writeCachedJSON(w, r, entry)
}

// renderInsights produces the localised insights body. Its computation is the
// original handler body, unchanged; it now returns the bytes so the hot-query
// cache can own the representation and derive a deterministic ETag from it.
func (s *Server) renderInsights(r *http.Request, locale string) []byte {
	_, gen, _ := s.index.Stats()
	baseDTO, _ := s.index.Insights()
	var pulseDTO *apitypes.StudioPulseDTO
	var pulseSig uint64
	if st, err := s.metadataStore(); err == nil {
		p := st.StudioPulse(r.Context())
		pulseDTO = &apitypes.StudioPulseDTO{
			TasksTotal:            p.TasksTotal,
			TasksDone:             p.TasksDone,
			TasksInProgress:       p.TasksInProgress,
			CanvasBoards:          p.CanvasBoards,
			CanvasNodes:           p.CanvasNodes,
			CanvasEdges:           p.CanvasEdges,
			ResearchWatchesActive: p.ResearchWatchesActive,
			ResearchDigestsTotal:  p.ResearchDigestsTotal,
			ResearchUnread:        p.ResearchUnread,
			RemoteACPNodes:        p.RemoteACPNodes,
			RemoteACPOnline:       p.RemoteACPOnline,
			RemoteACPRedactions:   p.RemoteACPRedactions,
			AutomationRuns7D:      p.AutomationRuns7D,
		}
		pulseSig = hashStudioPulse(p)
	}
	cacheKey := gen ^ uint64(baseDTO.Telemetry.TotalMCPCalls<<16) ^ uint64(baseDTO.Telemetry.TotalSkillRuns<<8) ^ uint64(baseDTO.Telemetry.ProposalsApplied) ^ pulseSig

	s.insightsMu.RLock()
	if s.insightsCache.gen == cacheKey && len(s.insightsCache.rawEN) > 0 && time.Since(s.insightsCache.builtAt) < 30*time.Second {
		raw := s.insightsCache.rawEN
		if locale == "zh-CN" {
			raw = s.insightsCache.rawZH
		}
		s.insightsMu.RUnlock()
		return raw
	}
	s.insightsMu.RUnlock()

	s.insightsMu.Lock()
	defer s.insightsMu.Unlock()
	if s.insightsCache.gen == cacheKey && len(s.insightsCache.rawEN) > 0 && time.Since(s.insightsCache.builtAt) < 30*time.Second {
		raw := s.insightsCache.rawEN
		if locale == "zh-CN" {
			raw = s.insightsCache.rawZH
		}
		return raw
	}

	var coDTOs []apitypes.TagCooccurrenceDTO
	var vel30 []apitypes.DailyVelocityDTO
	if st, err := s.metadataStore(); err == nil {
		if pairs, pErr := st.TagCooccurrence(r.Context(), 8); pErr == nil {
			coDTOs = make([]apitypes.TagCooccurrenceDTO, len(pairs))
			for i, p := range pairs {
				coDTOs[i] = apitypes.TagCooccurrenceDTO{TagA: p.TagA, TagB: p.TagB, Count: p.Count}
			}
		}
		vel30 = loadDailyVelocity30(r.Context(), st)
	}
	if coDTOs == nil {
		coDTOs = []apitypes.TagCooccurrenceDTO{}
	}

	dtoEN := baseDTO
	dtoEN.TagCooccurrence = coDTOs
	dtoEN.Distribution.TagCooccurrence = coDTOs
	dtoEN.StudioPulse = pulseDTO
	if len(vel30) > 0 {
		dtoEN.Distribution.DailyVelocity = vel30
	}
	dtoEN.Funnel.NextActions = localizeNextActions(baseDTO.Funnel.NextActions, "en")

	dtoZH := dtoEN
	dtoZH.Funnel.NextActions = localizeNextActions(baseDTO.Funnel.NextActions, "zh-CN")

	rawEN, _ := json.Marshal(dtoEN)
	rawZH, _ := json.Marshal(dtoZH)
	s.insightsCache = cachedInsightsEntry{gen: cacheKey, rawEN: rawEN, rawZH: rawZH, builtAt: time.Now()}

	if locale == "zh-CN" {
		return rawZH
	}
	return rawEN
}

func loadDailyVelocity30(ctx context.Context, st *store.Store) []apitypes.DailyVelocityDTO {
	now := time.Now().UTC()
	cutoff := now.AddDate(0, 0, -29).Truncate(24 * time.Hour)
	rows, err := st.DB().QueryContext(ctx,
		`SELECT substr(created_at, 1, 10) AS day, COUNT(*) FROM assets WHERE deleted_at IS NULL AND created_at >= ? GROUP BY day`,
		cutoff.Format(time.RFC3339Nano),
	)
	if err != nil {
		return nil
	}
	defer rows.Close()
	counts := make(map[string]int, 30)
	for rows.Next() {
		var day string
		var cnt int
		if rows.Scan(&day, &cnt) == nil {
			counts[day] = cnt
		}
	}
	out := make([]apitypes.DailyVelocityDTO, 0, 30)
	for i := 29; i >= 0; i-- {
		day := now.AddDate(0, 0, -i).Format("2006-01-02")
		out = append(out, apitypes.DailyVelocityDTO{Date: day, Count: counts[day]})
	}
	return out
}

func localizeNextActions(in []apitypes.NextActionDTO, locale string) []apitypes.NextActionDTO {
	out := make([]apitypes.NextActionDTO, len(in))
	isZH := locale == "zh-CN"
	for i, a := range in {
		item := a
		item.Code = a.ID
		item.Params = map[string]any{"count": a.Count}
		switch a.ID {
		case "untagged_sparks":
			if isZH {
				item.Title = fmt.Sprintf("%d 条待打标灵感可整理标签", a.Count)
				item.Detail = "前往待打标列表，批量整理或运行标签建议"
			} else {
				item.Title = fmt.Sprintf("%d untagged sparks ready for Auto-Tag", a.Count)
				item.Detail = "Open untagged items to batch-tag or run Auto-Tagger"
			}
		case "high_rated_sparks":
			if isZH {
				item.Title = fmt.Sprintf("%d 条高分灵感可推进到蓝图", a.Count)
				item.Detail = "查看 4 星及以上参考素材，整理成可交付蓝图"
			} else {
				item.Title = fmt.Sprintf("%d top-rated sparks ready for Build", a.Count)
				item.Detail = "Review 4+ star references and synthesize into a Build blueprint"
			}
		case "stale_projects":
			if isZH {
				item.Title = fmt.Sprintf("%d 个进行中项目超过 7 天未更新", a.Count)
				item.Detail = "回到构筑蓝图继续推进或调整阶段"
			} else {
				item.Title = fmt.Sprintf("%d building projects untouched for 7+ days", a.Count)
				item.Detail = "Revisit active blueprints to keep momentum"
			}
		case "ready_monetize":
			if isZH {
				item.Title = fmt.Sprintf("%d 个已落地作品可打包上架", a.Count)
				item.Detail = "核对交付清单并导出 .weftpack 与双语展示页"
			} else {
				item.Title = fmt.Sprintf("%d realized works ready to package", a.Count)
				item.Detail = "Audit deliverables and export a .weftpack with storefront HTML"
			}
		}
		out[i] = item
	}
	return out
}

func hashStudioPulse(p store.StudioPulseCounts) uint64 {
	var h uint64 = 14695981039346656037
	mix := func(v uint64) {
		h ^= v
		h *= 1099511628211
	}
	mix(uint64(p.TasksTotal))
	mix(uint64(p.TasksDone))
	mix(uint64(p.TasksInProgress))
	mix(uint64(p.CanvasBoards))
	mix(uint64(p.CanvasNodes))
	mix(uint64(p.CanvasEdges))
	mix(uint64(p.ResearchWatchesActive))
	mix(uint64(p.ResearchDigestsTotal))
	mix(uint64(p.ResearchUnread))
	mix(uint64(p.RemoteACPNodes))
	mix(uint64(p.RemoteACPOnline))
	mix(uint64(p.RemoteACPRedactions))
	mix(uint64(p.AutomationRuns7D))
	return h
}
