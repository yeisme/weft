package httpapi

import (
	"context"
	"database/sql"
	"net/url"
	"sort"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) recordTelemetry(ctx context.Context, kind, name, status string, duration time.Duration) {
	s.recordRepoTelemetry(ctx, kind, name, status, duration, "")
}
func (s *Server) recordRepoTelemetry(ctx context.Context, kind, name, status string, duration time.Duration, repo string) {
	event := store.NewTelemetry(kind, name, status, duration, repo)
	bounded, cancel := context.WithTimeout(ctx, 150*time.Millisecond)
	defer cancel()
	if s.onTelemetry != nil {
		s.onTelemetry(bounded, event)
		return
	}
	st, e := s.metadataStore()
	if e == nil {
		_ = st.RecordTelemetry(bounded, event)
	}

}

func queryRows(ctx context.Context, db *sql.DB, q string, scan func(*sql.Rows) error, args ...any) error {
	rows, e := db.QueryContext(ctx, q, args...)
	if e != nil {
		return e
	}
	defer rows.Close()
	for rows.Next() {
		if e := scan(rows); e != nil {
			return e
		}
	}
	return rows.Err()
}

func (s *Server) recentCalls(ctx context.Context) ([]apitypes.TelemetryEventDTO, error) {
	out := []apitypes.TelemetryEventDTO{}
	st, e := s.metadataStore()
	if e != nil {
		return nil, e
	}
	e = queryRows(ctx, st.DB(), `SELECT id,kind,name,status,duration_ms,created_at FROM telemetry_events WHERE kind='mcp_call' ORDER BY created_at DESC,id DESC LIMIT 30`, func(row *sql.Rows) error {
		var v apitypes.TelemetryEventDTO
		var created string
		if e := row.Scan(&v.ID, &v.Kind, &v.Name, &v.Status, &v.DurationMS, &created); e != nil {
			return e
		}
		v.CreatedAt, _ = time.Parse(time.RFC3339Nano, created)
		v.MetaJSON = map[string]any{}
		out = append(out, v)
		return nil
	})
	return out, e
}

func (s *Server) insights(ctx context.Context, out *apitypes.OverviewAnalyticsResponse, sols []domain.Solution) error {
	st, e := s.metadataStore()
	if e != nil {
		return e
	}
	m := &out.M7Insights
	m.TranslationHealth = []apitypes.TranslationHealth{}
	m.CategoryTreemap = []apitypes.CategoryTree{}
	m.ExportTargets = []apitypes.ExportTargetCount{}
	m.AgentMCPTelemetry.TopTools = []apitypes.MCPToolActivity{}
	m.AgentMCPTelemetry.ByAgent = []apitypes.AgentActivity{}
	demos, e := s.listCatalogDemos(ctx, url.Values{"repo_id": {out.RepoID}}, sols)
	if e != nil {
		return e
	}
	covered := map[domain.SolutionKey]int{}
	byKind := map[string]int{}
	for _, d := range demos {
		covered[domain.SolutionKey{Repo: d.RepoID, Package: d.Package, ID: d.SolutionID}]++
		byKind[d.MediaKind]++
	}
	m.DemoCoverage.TotalDemos = len(demos)
	m.DemoCoverage.ByMediaKind = []apitypes.MediaKindCount{}
	matched := 0
	m.DemoCoverage.TemplatesWithDemo = len(covered)
	health := map[string]apitypes.TranslationHealth{}
	cats := map[string]int{}
	for _, sol := range sols {
		n := covered[sol.Key]
		if n > 0 {
			matched++
		}
		cats[sol.Category] += n
		h := health[sol.Key.Package]
		h.Package = sol.Key.Package
		state := domain.MirrorFresh
		if len(sol.Roles) == 0 {
			state = domain.MirrorMissing
		}
		for _, r := range sol.Roles {
			if r.Mirror.State == domain.MirrorMissing || r.Mirror.State == "" {
				state = domain.MirrorMissing
				break
			}
			if r.Mirror.State == domain.MirrorStale {
				state = domain.MirrorStale
			}
		}
		switch state {
		case domain.MirrorMissing:
			h.MissingZH++
		case domain.MirrorStale:
			h.Stale++
		default:
			h.Fresh++
		}
		health[h.Package] = h
	}
	m.DemoCoverage.CoveragePct = percent(matched, len(sols))
	for _, h := range health {
		m.TranslationHealth = append(m.TranslationHealth, h)
	}
	sort.Slice(m.TranslationHealth, func(i, j int) bool { return m.TranslationHealth[i].Package < m.TranslationHealth[j].Package })
	for _, b := range out.TemplateCategories {
		m.CategoryTreemap = append(m.CategoryTreemap, apitypes.CategoryTree{Category: b.Value, Count: b.Count, DemoCount: cats[b.Value]})
	}
	zh := []string{"剧本立项", "角色定妆", "场景光影", "分镜视频", "音频配音"}
	en := []string{"Story", "Character", "Scene", "Shot", "Audio"}
	for i, v := range out.DramaStages {
		m.RadarDimensions = append(m.RadarDimensions, apitypes.RadarDimension{Axis: v.Stage, LabelZH: zh[i], LabelEN: en[i], Score: percent(v.Ready, v.Total)})
	}
	m.RadarDimensions = append(m.RadarDimensions, apitypes.RadarDimension{Axis: "demos", LabelZH: "成品 Demo", LabelEN: "Demos", Score: m.DemoCoverage.CoveragePct})
	counts := map[string]int{}
	e = queryRows(ctx, st.DB(), `SELECT media_kind,count(*) FROM assets JOIN blobs ON blobs.sha256=assets.blob_sha256 WHERE deleted_at IS NULL GROUP BY media_kind`, func(r *sql.Rows) error {
		var k string
		var n int
		if e := r.Scan(&k, &n); e != nil {
			return e
		}
		counts[k] = n
		return nil
	})
	if e != nil {
		return e
	}
	for _, k := range []string{"image", "video", "audio", "document", "interactive"} {
		if byKind[k] > 0 {
			m.DemoCoverage.ByMediaKind = append(m.DemoCoverage.ByMediaKind, apitypes.MediaKindCount{Kind: k, Count: byKind[k]})
		}
		m.MediaKinds = append(m.MediaKinds, apitypes.MediaKindCount{Kind: k, Count: counts[k]})
	}
	e = queryRows(ctx, st.DB(), `SELECT name,count(*) FROM telemetry_events WHERE kind='export_compile' AND status='ok' AND (?='' OR json_extract(meta_json,'$.repo_id')=?) GROUP BY name ORDER BY count(*) DESC,name`, func(r *sql.Rows) error {
		var v apitypes.ExportTargetCount
		if e := r.Scan(&v.Target, &v.Count); e != nil {
			return e
		}
		m.ExportTargets = append(m.ExportTargets, v)
		return nil
	}, out.RepoID, out.RepoID)
	if e != nil {
		return e
	}
	t := &m.AgentMCPTelemetry
	e = queryRows(ctx, st.DB(), `SELECT agent_id,count(*),sum(applied_count) FROM agent_runs GROUP BY agent_id ORDER BY count(*) DESC,agent_id`, func(r *sql.Rows) error {
		var v apitypes.AgentActivity
		if e := r.Scan(&v.AgentID, &v.Runs, &v.Applied); e != nil {
			return e
		}
		t.TotalAgentRuns += v.Runs
		t.ProposalsApplied += v.Applied
		t.ByAgent = append(t.ByAgent, v)
		return nil
	})
	if e != nil {
		return e
	}
	return queryRows(ctx, st.DB(), `SELECT name,count(*),CAST(round(avg(duration_ms)) AS INTEGER),sum(status='error') FROM telemetry_events WHERE kind='mcp_call' GROUP BY name ORDER BY count(*) DESC,name`, func(r *sql.Rows) error {
		var v apitypes.MCPToolActivity
		if e := r.Scan(&v.Name, &v.Calls, &v.AvgMS, &v.ErrorCount); e != nil {
			return e
		}
		t.TotalMCPCalls += v.Calls
		if mcpserver.IsWhitelistedTool(v.Name) {
			t.TopTools = append(t.TopTools, v)
		}
		return nil
	})
}
