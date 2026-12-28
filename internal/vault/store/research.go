package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const (
	researchWatchCols  = `id,target_kind,target_id,name,urls_json,keywords_json,prompt,schedule,agent_id,enabled,last_run_at,next_run_at,last_status,last_error,unread_count,created_at,updated_at`
	researchDigestCols = `id,watch_id,target_kind,target_id,title,summary_md,diff_highlights_json,sources_json,attached_asset_ids_json,provider_mode,duration_ms,read_at,created_at`
)

// ResearchWatchFilter filters ListResearchWatches queries.
type ResearchWatchFilter struct {
	TargetKind domain.ResearchTargetKind
	TargetID   string
	Enabled    *bool
}

// ResearchWatchPatch updates mutable fields on a ResearchWatch.
type ResearchWatchPatch struct {
	Name     *string
	URLs     *[]string
	Keywords *[]string
	Prompt   *string
	Schedule *domain.ResearchSchedule
	AgentID  *string
	Enabled  *bool
}

// ResearchDigestFilter filters ListResearchDigests queries.
type ResearchDigestFilter struct {
	WatchID    string
	TargetKind string
	TargetID   string
	UnreadOnly bool
	Limit      int
}

// ComputeNextResearchRun computes the next RFC3339Nano scheduled run timestamp for schedule.
func ComputeNextResearchRun(schedule domain.ResearchSchedule, from time.Time) string {
	if from.IsZero() {
		from = time.Now().UTC()
	}
	switch schedule {
	case domain.ResearchSchedule6H:
		return formatTime(from.Add(6 * time.Hour))
	case domain.ResearchScheduleDaily:
		return formatTime(from.Add(24 * time.Hour))
	case domain.ResearchScheduleWeekly:
		return formatTime(from.Add(7 * 24 * time.Hour))
	default:
		return ""
	}
}

func scanResearchWatch(sc rowScanner) (domain.ResearchWatch, error) {
	var w domain.ResearchWatch
	var tk, sched, status, urlsRaw, kwRaw, cr, up string
	var enabled int
	if err := sc.Scan(
		&w.ID, &tk, &w.TargetID, &w.Name, &urlsRaw, &kwRaw, &w.Prompt, &sched, &w.AgentID,
		&enabled, &w.LastRunAt, &w.NextRunAt, &status, &w.LastError, &w.UnreadCount, &cr, &up,
	); err != nil {
		return domain.ResearchWatch{}, err
	}
	w.TargetKind = domain.ResearchTargetKind(tk)
	w.Schedule = domain.ResearchSchedule(sched)
	w.LastStatus = domain.ResearchRunStatus(status)
	w.Enabled = enabled != 0
	_ = json.Unmarshal([]byte(urlsRaw), &w.URLs)
	_ = json.Unmarshal([]byte(kwRaw), &w.Keywords)
	if w.URLs == nil {
		w.URLs = []string{}
	}
	if w.Keywords == nil {
		w.Keywords = []string{}
	}
	w.CreatedAt = parseTime(cr)
	w.UpdatedAt = parseTime(up)
	return w, nil
}

func scanResearchDigest(sc rowScanner) (domain.ResearchDigest, error) {
	var d domain.ResearchDigest
	var diffRaw, srcRaw, attRaw, cr string
	if err := sc.Scan(
		&d.ID, &d.WatchID, &d.TargetKind, &d.TargetID, &d.Title, &d.SummaryMD,
		&diffRaw, &srcRaw, &attRaw, &d.ProviderMode, &d.DurationMS, &d.ReadAt, &cr,
	); err != nil {
		return domain.ResearchDigest{}, err
	}
	_ = json.Unmarshal([]byte(diffRaw), &d.DiffHighlights)
	_ = json.Unmarshal([]byte(srcRaw), &d.Sources)
	_ = json.Unmarshal([]byte(attRaw), &d.AttachedAssetIDs)
	if d.DiffHighlights == nil {
		d.DiffHighlights = []string{}
	}
	if d.Sources == nil {
		d.Sources = []domain.ResearchSource{}
	}
	if d.AttachedAssetIDs == nil {
		d.AttachedAssetIDs = []string{}
	}
	d.CreatedAt = parseTime(cr)
	return d, nil
}

func (s *Store) ListResearchWatches(ctx context.Context, f ResearchWatchFilter) ([]domain.ResearchWatch, error) {
	var conds []string
	var args []any
	if f.TargetKind != "" {
		conds = append(conds, "target_kind=?")
		args = append(args, string(f.TargetKind))
	}
	if strings.TrimSpace(f.TargetID) != "" {
		conds = append(conds, "target_id=?")
		args = append(args, strings.TrimSpace(f.TargetID))
	}
	if f.Enabled != nil {
		if *f.Enabled {
			conds = append(conds, "enabled=1")
		} else {
			conds = append(conds, "enabled=0")
		}
	}
	q := `SELECT ` + researchWatchCols + ` FROM research_watches`
	if len(conds) > 0 {
		q += ` WHERE ` + strings.Join(conds, " AND ")
	}
	q += ` ORDER BY updated_at DESC, id DESC`

	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ResearchWatch{}
	for rows.Next() {
		w, err := scanResearchWatch(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

func (s *Store) GetResearchWatch(ctx context.Context, id string) (domain.ResearchWatch, error) {
	w, err := scanResearchWatch(s.db.QueryRowContext(ctx, `SELECT `+researchWatchCols+` FROM research_watches WHERE id=?`, strings.TrimSpace(id)))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ResearchWatch{}, domain.NewError(domain.ErrNotFound, "research watch not found")
	}
	return w, err
}

func (s *Store) CreateResearchWatch(ctx context.Context, w domain.ResearchWatch) (domain.ResearchWatch, error) {
	if err := s.requireWritable(); err != nil {
		return domain.ResearchWatch{}, err
	}
	w.Name = strings.TrimSpace(w.Name)
	w.TargetID = strings.TrimSpace(w.TargetID)
	if w.Name == "" || w.TargetID == "" {
		return domain.ResearchWatch{}, domain.NewError(domain.ErrInvalidArgument, "watch name and target_id are required")
	}
	if !w.TargetKind.Valid() {
		return domain.ResearchWatch{}, domain.NewError(domain.ErrInvalidArgument, "target_kind must be topic or asset")
	}
	if w.Schedule == "" {
		w.Schedule = domain.ResearchScheduleDaily
	}
	if !w.Schedule.Valid() {
		return domain.ResearchWatch{}, domain.NewError(domain.ErrInvalidArgument, "invalid research schedule")
	}
	if w.LastStatus == "" {
		w.LastStatus = domain.ResearchStatusIdle
	}
	if !w.LastStatus.Valid() {
		return domain.ResearchWatch{}, domain.NewError(domain.ErrInvalidArgument, "invalid research watch status")
	}
	w.URLs = normalizeStringSlice(w.URLs)
	w.Keywords = normalizeStringSlice(w.Keywords)
	now := time.Now().UTC()
	if strings.TrimSpace(w.ID) == "" {
		w.ID = NewResearchWatchID()
	}
	if w.CreatedAt.IsZero() {
		w.CreatedAt = now
	}
	w.UpdatedAt = now
	if w.Enabled && w.Schedule != domain.ResearchScheduleManual && strings.TrimSpace(w.NextRunAt) == "" {
		w.NextRunAt = formatTime(now) // the first run is at the next tick, not a whole interval away
	}

	urlsJSON, _ := json.Marshal(w.URLs)
	kwJSON, _ := json.Marshal(w.Keywords)
	enabledInt := 0
	if w.Enabled {
		enabledInt = 1
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO research_watches(
  id,target_kind,target_id,name,urls_json,keywords_json,prompt,schedule,agent_id,
  enabled,last_run_at,next_run_at,last_status,last_error,unread_count,created_at,updated_at
) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			w.ID, string(w.TargetKind), w.TargetID, w.Name, string(urlsJSON), string(kwJSON),
			w.Prompt, string(w.Schedule), strings.TrimSpace(w.AgentID), enabledInt,
			w.LastRunAt, w.NextRunAt, string(w.LastStatus), w.LastError, w.UnreadCount,
			formatTime(w.CreatedAt), formatTime(w.UpdatedAt),
		)
		return err
	})
	return w, err
}

func (s *Store) UpdateResearchWatch(ctx context.Context, id string, patch ResearchWatchPatch) (domain.ResearchWatch, error) {
	if err := s.requireWritable(); err != nil {
		return domain.ResearchWatch{}, err
	}
	cur, err := s.GetResearchWatch(ctx, id)
	if err != nil {
		return domain.ResearchWatch{}, err
	}
	now := time.Now().UTC()
	if patch.Name != nil {
		name := strings.TrimSpace(*patch.Name)
		if name == "" {
			return domain.ResearchWatch{}, domain.NewError(domain.ErrInvalidArgument, "watch name cannot be empty")
		}
		cur.Name = name
	}
	if patch.URLs != nil {
		cur.URLs = normalizeStringSlice(*patch.URLs)
	}
	if patch.Keywords != nil {
		cur.Keywords = normalizeStringSlice(*patch.Keywords)
	}
	if patch.Prompt != nil {
		cur.Prompt = *patch.Prompt
	}
	if patch.Schedule != nil {
		if !patch.Schedule.Valid() {
			return domain.ResearchWatch{}, domain.NewError(domain.ErrInvalidArgument, "invalid research schedule")
		}
		cur.Schedule = *patch.Schedule
		cur.NextRunAt = nextAfterChange(cur, now)
	}
	if patch.AgentID != nil {
		cur.AgentID = strings.TrimSpace(*patch.AgentID)
	}
	if patch.Enabled != nil {
		cur.Enabled = *patch.Enabled
		if cur.Enabled && cur.NextRunAt == "" {
			cur.NextRunAt = nextAfterChange(cur, now)
		}
	}
	cur.UpdatedAt = now
	urlsJSON, _ := json.Marshal(cur.URLs)
	kwJSON, _ := json.Marshal(cur.Keywords)
	enabledInt := 0
	if cur.Enabled {
		enabledInt = 1
	}
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
UPDATE research_watches
SET name=?, urls_json=?, keywords_json=?, prompt=?, schedule=?, agent_id=?, enabled=?, next_run_at=?, updated_at=?
WHERE id=?`,
			cur.Name, string(urlsJSON), string(kwJSON), cur.Prompt, string(cur.Schedule),
			cur.AgentID, enabledInt, cur.NextRunAt, formatTime(cur.UpdatedAt), cur.ID,
		)
		return err
	})
	return cur, err
}

func (s *Store) DeleteResearchWatch(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM research_watches WHERE id=?`, strings.TrimSpace(id))
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "research watch not found")
		}
		return nil
	})
}

// nextAfterChange is when a watch whose schedule or state was changed runs next. One that never ran does not wait.
func nextAfterChange(w domain.ResearchWatch, now time.Time) string {
	if w.Schedule == domain.ResearchScheduleManual {
		return ""
	}
	if w.LastRunAt == "" && w.Enabled {
		return formatTime(now)
	}
	return ComputeNextResearchRun(w.Schedule, now)
}

// FailRunningResearchWatches closes runs that the last stop cut off. Their next_run_at is in the past, so they are due
// again.
func (s *Store) FailRunningResearchWatches(ctx context.Context, reason string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `UPDATE research_watches SET last_status='failed', last_error=?, updated_at=? WHERE last_status='running'`,
			reason, formatTime(time.Now().UTC()))
		return err
	})
}

// ListDueResearchWatches returns enabled non-manual watches whose next_run_at <= now (or empty).
func (s *Store) ListDueResearchWatches(ctx context.Context, now time.Time) ([]domain.ResearchWatch, error) {
	if now.IsZero() {
		now = time.Now().UTC()
	}
	nowStr := formatTime(now)
	rows, err := s.db.QueryContext(ctx, `
SELECT `+researchWatchCols+`
FROM research_watches
WHERE enabled=1 AND schedule != 'manual' AND last_status != 'running' AND (next_run_at = '' OR next_run_at <= ?)
ORDER BY next_run_at ASC, id ASC`, nowStr)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ResearchWatch{}
	for rows.Next() {
		w, err := scanResearchWatch(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

func (s *Store) MarkResearchWatchStatus(ctx context.Context, id string, status domain.ResearchRunStatus, lastErr, lastRunAt, nextRunAt string, unreadDelta int) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
UPDATE research_watches
SET last_status=?, last_error=?, last_run_at=CASE WHEN ?!='' THEN ? ELSE last_run_at END,
    next_run_at=CASE WHEN ?!='' THEN ? ELSE next_run_at END,
    unread_count=MAX(0, unread_count + ?), updated_at=?
WHERE id=?`,
			string(status), lastErr, lastRunAt, lastRunAt, nextRunAt, nextRunAt,
			unreadDelta, formatTime(time.Now().UTC()), strings.TrimSpace(id),
		)
		return err
	})
}

func (s *Store) CreateResearchDigest(ctx context.Context, d domain.ResearchDigest) (domain.ResearchDigest, error) {
	if err := s.requireWritable(); err != nil {
		return domain.ResearchDigest{}, err
	}
	if strings.TrimSpace(d.WatchID) == "" || strings.TrimSpace(d.Title) == "" {
		return domain.ResearchDigest{}, domain.NewError(domain.ErrInvalidArgument, "watch_id and title are required")
	}
	if strings.TrimSpace(d.ID) == "" {
		d.ID = NewResearchDigestID()
	}
	if d.DiffHighlights == nil {
		d.DiffHighlights = []string{}
	}
	if d.Sources == nil {
		d.Sources = []domain.ResearchSource{}
	}
	if d.AttachedAssetIDs == nil {
		d.AttachedAssetIDs = []string{}
	}
	if strings.TrimSpace(d.ProviderMode) == "" {
		d.ProviderMode = "offline_digest"
	}
	if d.CreatedAt.IsZero() {
		d.CreatedAt = time.Now().UTC()
	}
	diffJSON, _ := json.Marshal(d.DiffHighlights)
	srcJSON, _ := json.Marshal(d.Sources)
	attJSON, _ := json.Marshal(d.AttachedAssetIDs)
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO research_digests(
  id,watch_id,target_kind,target_id,title,summary_md,diff_highlights_json,sources_json,
  attached_asset_ids_json,provider_mode,duration_ms,read_at,created_at
) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			d.ID, d.WatchID, d.TargetKind, d.TargetID, d.Title, d.SummaryMD,
			string(diffJSON), string(srcJSON), string(attJSON), d.ProviderMode,
			d.DurationMS, d.ReadAt, formatTime(d.CreatedAt),
		)
		return err
	})
	return d, err
}

func (s *Store) ListResearchDigests(ctx context.Context, f ResearchDigestFilter) ([]domain.ResearchDigest, int, error) {
	var conds []string
	var args []any
	if strings.TrimSpace(f.WatchID) != "" {
		conds = append(conds, "watch_id=?")
		args = append(args, strings.TrimSpace(f.WatchID))
	}
	if strings.TrimSpace(f.TargetKind) != "" {
		conds = append(conds, "target_kind=?")
		args = append(args, strings.TrimSpace(f.TargetKind))
	}
	if strings.TrimSpace(f.TargetID) != "" {
		conds = append(conds, "target_id=?")
		args = append(args, strings.TrimSpace(f.TargetID))
	}
	if f.UnreadOnly {
		conds = append(conds, "read_at=''")
	}
	limit := f.Limit
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	where := ""
	if len(conds) > 0 {
		where = ` WHERE ` + strings.Join(conds, " AND ")
	}
	q := `SELECT ` + researchDigestCols + ` FROM research_digests` + where + ` ORDER BY created_at DESC, id DESC LIMIT ?`
	rows, err := s.db.QueryContext(ctx, q, append(args, limit)...)
	if err != nil {
		return nil, 0, err
	}
	out := []domain.ResearchDigest{}
	for rows.Next() {
		d, err := scanResearchDigest(rows)
		if err != nil {
			_ = rows.Close()
			return nil, 0, err
		}
		out = append(out, d)
	}
	rErr := rows.Err()
	_ = rows.Close()
	if rErr != nil {
		return nil, 0, rErr
	}
	unreadQ := `SELECT COUNT(*) FROM research_digests WHERE read_at=''`
	if where != "" {
		unreadQ = `SELECT COUNT(*) FROM research_digests` + where + ` AND read_at=''`
	}
	var unread int
	_ = s.db.QueryRowContext(ctx, unreadQ, args...).Scan(&unread)
	return out, unread, nil
}

func (s *Store) GetResearchDigest(ctx context.Context, id string) (domain.ResearchDigest, error) {
	d, err := scanResearchDigest(s.db.QueryRowContext(ctx, `SELECT `+researchDigestCols+` FROM research_digests WHERE id=?`, strings.TrimSpace(id)))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ResearchDigest{}, domain.NewError(domain.ErrNotFound, "research digest not found")
	}
	return d, err
}

func (s *Store) GetLatestResearchDigest(ctx context.Context, watchID string) (domain.ResearchDigest, bool, error) {
	d, err := scanResearchDigest(s.db.QueryRowContext(ctx, `SELECT `+researchDigestCols+` FROM research_digests WHERE watch_id=? ORDER BY created_at DESC, id DESC LIMIT 1`, strings.TrimSpace(watchID)))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ResearchDigest{}, false, nil
	}
	if err != nil {
		return domain.ResearchDigest{}, false, err
	}
	return d, true, nil
}

func (s *Store) MarkResearchDigestRead(ctx context.Context, id string) (domain.ResearchDigest, domain.ResearchWatch, error) {
	if err := s.requireWritable(); err != nil {
		return domain.ResearchDigest{}, domain.ResearchWatch{}, err
	}
	cur, err := s.GetResearchDigest(ctx, id)
	if err != nil {
		return domain.ResearchDigest{}, domain.ResearchWatch{}, err
	}
	now := formatTime(time.Now().UTC())
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if cur.ReadAt == "" {
			cur.ReadAt = now
			if _, err := conn.ExecContext(ctx, `UPDATE research_digests SET read_at=? WHERE id=?`, cur.ReadAt, cur.ID); err != nil {
				return err
			}
		}
		var unread int
		_ = conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM research_digests WHERE watch_id=? AND read_at=''`, cur.WatchID).Scan(&unread)
		_, err := conn.ExecContext(ctx, `UPDATE research_watches SET unread_count=?, updated_at=? WHERE id=?`, unread, now, cur.WatchID)
		return err
	})
	if err != nil {
		return domain.ResearchDigest{}, domain.ResearchWatch{}, err
	}
	w, _ := s.GetResearchWatch(ctx, cur.WatchID)
	return cur, w, nil
}
