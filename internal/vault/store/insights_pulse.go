package store

import (
	"context"
	"time"
)

// StudioPulseCounts aggregates live M13/M14 studio telemetry from SQLite.
type StudioPulseCounts struct {
	TasksTotal            int
	TasksDone             int
	TasksInProgress       int
	CanvasBoards          int
	CanvasNodes           int
	CanvasEdges           int
	ResearchWatchesActive int
	ResearchDigestsTotal  int
	ResearchUnread        int
	RemoteACPNodes        int
	RemoteACPOnline       int
	RemoteACPRedactions   int64
	AutomationRuns7D      int
}

// StudioPulse computes lightweight count metrics across M12/M13/M14 tables.
// Every query is nil-safe and falls back to zero if a table is empty.
func (s *Store) StudioPulse(ctx context.Context) StudioPulseCounts {
	var out StudioPulseCounts
	if s == nil || s.db == nil {
		return out
	}

	_ = s.db.QueryRowContext(ctx, `
SELECT
  COUNT(*),
  COALESCE(SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END), 0),
  COALESCE(SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END), 0)
FROM creator_tasks`).Scan(&out.TasksTotal, &out.TasksDone, &out.TasksInProgress)

	_ = s.db.QueryRowContext(ctx, `
SELECT COUNT(DISTINCT board_id), COUNT(*)
FROM canvas_nodes`).Scan(&out.CanvasBoards, &out.CanvasNodes)

	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM canvas_edges`).Scan(&out.CanvasEdges)

	_ = s.db.QueryRowContext(ctx, `
SELECT COUNT(*) FROM research_watches WHERE enabled = 1`).Scan(&out.ResearchWatchesActive)

	_ = s.db.QueryRowContext(ctx, `
SELECT
  COUNT(*),
  COALESCE(SUM(CASE WHEN read_at = '' THEN 1 ELSE 0 END), 0)
FROM research_digests`).Scan(&out.ResearchDigestsTotal, &out.ResearchUnread)

	_ = s.db.QueryRowContext(ctx, `
SELECT
  COUNT(*),
  COALESCE(SUM(CASE WHEN state = 'online' THEN 1 ELSE 0 END), 0),
  COALESCE(SUM(redaction_count), 0)
FROM remote_acp_nodes`).Scan(&out.RemoteACPNodes, &out.RemoteACPOnline, &out.RemoteACPRedactions)

	cutoff7d := formatTime(time.Now().UTC().AddDate(0, 0, -7))
	_ = s.db.QueryRowContext(ctx, `
SELECT COUNT(*) FROM automation_runs WHERE created_at >= ?`, cutoff7d).Scan(&out.AutomationRuns7D)

	return out
}
