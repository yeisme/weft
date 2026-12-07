package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func NewTelemetry(kind, name, status string, elapsed time.Duration) domain.TelemetryEvent {
	return domain.TelemetryEvent{
		ID:         "tel_" + NewULID(),
		Kind:       kind,
		Name:       name,
		Status:     status,
		DurationMS: elapsed.Milliseconds(),
		MetaJSON:   map[string]any{},
		CreatedAt:  time.Now().UTC(),
	}
}

func insertTelemetry(ctx context.Context, db *sql.DB, event domain.TelemetryEvent) error {
	if err := domain.ValidatePublicData(event); err != nil {
		return err
	}
	b, err := json.Marshal(event.MetaJSON)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, `INSERT INTO telemetry_events(id,kind,name,status,duration_ms,meta_json,created_at) VALUES(?,?,?,?,?,?,?)`,
		event.ID, event.Kind, event.Name, event.Status, event.DurationMS, string(b), formatTime(event.CreatedAt))
	return err
}

func (s *Store) RecordTelemetry(ctx context.Context, event domain.TelemetryEvent) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	return insertTelemetry(ctx, s.db, event)
}

// AppendTelemetry records one telemetry row directly into an existing vault DB
// (e.g., during a read-only stdio MCP session).
func AppendTelemetry(ctx context.Context, path string, event domain.TelemetryEvent) error {
	db, err := sql.Open("sqlite", sqliteFileURI(path, "mode=rw&_pragma=busy_timeout(150)"))
	if err != nil {
		return err
	}
	defer db.Close()
	return insertTelemetry(ctx, db, event)
}

// RecentTelemetry returns the most recent telemetry events (optionally filtered by kind).
func (s *Store) RecentTelemetry(ctx context.Context, kind string, limit int) ([]domain.TelemetryEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 20
	}
	rows, err := s.db.QueryContext(ctx, `SELECT id,kind,name,status,duration_ms,meta_json,created_at FROM telemetry_events WHERE (?='' OR kind=?) ORDER BY created_at DESC LIMIT ?`, kind, kind, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.TelemetryEvent, 0, limit)
	for rows.Next() {
		var ev domain.TelemetryEvent
		var metaRaw, created string
		if err := rows.Scan(&ev.ID, &ev.Kind, &ev.Name, &ev.Status, &ev.DurationMS, &metaRaw, &created); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(metaRaw), &ev.MetaJSON)
		ev.CreatedAt = parseTime(created)
		out = append(out, ev)
	}
	return out, rows.Err()
}

// TelemetrySnapshot holds aggregated telemetry stats for O(1) Creator Insights hydration.
type TelemetrySnapshot struct {
	TotalMCPCalls    int
	TotalSkillRuns   int
	TotalCLICmds     int
	ProposalsTotal   int
	ProposalsApplied int
	AvgLatencyMS     int64
	TopTools         []ToolTelemetryRow
	BySkill          []SkillTelemetryRow
	Recent           []domain.TelemetryEvent
}

type ToolTelemetryRow struct {
	Name       string
	Calls      int
	AvgMS      int64
	ErrorCount int
}

type SkillTelemetryRow struct {
	SkillID string
	Runs    int
	Applied int
}

func (s *Store) AggregateTelemetry(ctx context.Context) (TelemetrySnapshot, error) {
	var snap TelemetrySnapshot
	rows, err := s.db.QueryContext(ctx, `SELECT kind, COUNT(*), COALESCE(AVG(duration_ms), 0) FROM telemetry_events GROUP BY kind`)
	if err != nil {
		return snap, err
	}
	var sumLat float64
	var totalEv int
	for rows.Next() {
		var kind string
		var cnt int
		var avg float64
		if err := rows.Scan(&kind, &cnt, &avg); err == nil {
			switch kind {
			case "mcp_call":
				snap.TotalMCPCalls = cnt
			case "skill_run":
				snap.TotalSkillRuns = cnt
			case "cli_cmd":
				snap.TotalCLICmds = cnt
			}
			sumLat += avg * float64(cnt)
			totalEv += cnt
		}
	}
	rows.Close()
	if totalEv > 0 {
		snap.AvgLatencyMS = int64(sumLat / float64(totalEv))
	}

	toolRows, err := s.db.QueryContext(ctx, `
		SELECT name, COUNT(*), CAST(COALESCE(AVG(duration_ms),0) AS INTEGER),
		       SUM(CASE WHEN status != 'ok' THEN 1 ELSE 0 END)
		FROM telemetry_events
		WHERE kind IN ('mcp_call','skill_run')
		GROUP BY name ORDER BY COUNT(*) DESC, name ASC LIMIT 12`)
	if err == nil {
		for toolRows.Next() {
			var r ToolTelemetryRow
			if toolRows.Scan(&r.Name, &r.Calls, &r.AvgMS, &r.ErrorCount) == nil {
				snap.TopTools = append(snap.TopTools, r)
			}
		}
		toolRows.Close()
	}

	runRows, err := s.db.QueryContext(ctx, `SELECT agent_id, COUNT(*), COALESCE(SUM(applied_count), 0), proposals_json FROM agent_runs GROUP BY agent_id`)
	if err == nil {
		for runRows.Next() {
			var r SkillTelemetryRow
			var props string
			if runRows.Scan(&r.SkillID, &r.Runs, &r.Applied, &props) == nil {
				snap.BySkill = append(snap.BySkill, r)
				snap.ProposalsApplied += r.Applied
				if snap.TotalSkillRuns == 0 {
					snap.TotalSkillRuns += r.Runs
				}
			}
		}
		runRows.Close()
	}
	// Count total proposals generated across agent_runs for adoption %
	pRows, err := s.db.QueryContext(ctx, `SELECT proposals_json FROM agent_runs`)
	if err == nil {
		for pRows.Next() {
			var raw string
			if pRows.Scan(&raw) == nil {
				var ps []json.RawMessage
				if json.Unmarshal([]byte(raw), &ps) == nil {
					snap.ProposalsTotal += len(ps)
				}
			}
		}
		pRows.Close()
	}

	snap.Recent, _ = s.RecentTelemetry(ctx, "", 15)
	return snap, nil
}
