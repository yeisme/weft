package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// NewResearchRunID returns a persisted link-research run identifier.
func NewResearchRunID() string { return "rrn_" + NewULID() }

// ResearchRunFilter narrows ListResearchRuns. Unread means finished and not yet opened.
type ResearchRunFilter struct {
	Status, AssetID, SessionID string
	Unread                     bool
	Limit                      int
}

const researchRunCols = `id,session_id,origin,title,question,locale,agent_id,provider_id,model,status,phase,note,steps_json,sources_json,report_json,suggestions_json,limits_json,usage_json,error,read_at,created_at,started_at,finished_at,updated_at`

// optionalTime stores a time that may not have happened yet; formatTime would put "now" there.
func optionalTime(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return formatTime(t)
}

func researchJSON(v any, empty string) (string, error) {
	b, err := json.Marshal(v)
	if err != nil {
		return "", fmt.Errorf("encode research run: %w", err)
	}
	if string(b) == "null" {
		return empty, nil
	}
	return string(b), nil
}

// runColumns holds the parts of a run that are stored as JSON.
type runColumns struct {
	steps, sources, report, suggestions, limits, usage string
}

func encodeRun(r domain.ResearchRun) (c runColumns, err error) {
	for _, part := range []struct {
		dst   *string
		value any
		empty string
	}{
		{&c.steps, r.Steps, "[]"},
		{&c.sources, r.Sources, "[]"},
		{&c.report, r.Report, "{}"},
		{&c.suggestions, r.Suggestions, "[]"},
		{&c.limits, r.Limits, "{}"},
		{&c.usage, r.Usage, "{}"},
	} {
		if *part.dst, err = researchJSON(part.value, part.empty); err != nil {
			return c, err
		}
	}
	return c, nil
}

func scanResearchRun(sc rowScanner) (domain.ResearchRun, error) {
	var r domain.ResearchRun
	var c runColumns
	var status, phase, readAt, created, started, finished, updated string
	if err := sc.Scan(&r.ID, &r.SessionID, &r.Origin, &r.Title, &r.Question, &r.Locale, &r.AgentID, &r.ProviderID, &r.Model,
		&status, &phase, &r.Note, &c.steps, &c.sources, &c.report, &c.suggestions, &c.limits, &c.usage, &r.Error, &readAt, &created, &started, &finished, &updated); err != nil {
		return domain.ResearchRun{}, err
	}
	r.Status, r.Phase = domain.ResearchRunState(status), domain.ResearchPhase(phase)
	for _, part := range []struct {
		raw string
		dst any
	}{{c.steps, &r.Steps}, {c.sources, &r.Sources}, {c.report, &r.Report}, {c.suggestions, &r.Suggestions}, {c.limits, &r.Limits}, {c.usage, &r.Usage}} {
		if err := json.Unmarshal([]byte(part.raw), part.dst); err != nil {
			return domain.ResearchRun{}, fmt.Errorf("stored research run %s: %w", r.ID, err)
		}
	}
	r.Steps = orEmpty(r.Steps)
	r.Sources = orEmpty(r.Sources)
	r.Suggestions = orEmpty(r.Suggestions)
	r.Links = []domain.ResearchLink{}
	r.ReadAt, r.CreatedAt = parseTime(readAt), parseTime(created)
	r.StartedAt, r.FinishedAt, r.UpdatedAt = parseTime(started), parseTime(finished), parseTime(updated)
	return r, nil
}

func orEmpty[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

// CreateResearchRun stores a new run with its links.
func (s *Store) CreateResearchRun(ctx context.Context, r domain.ResearchRun) (domain.ResearchRun, error) {
	now := time.Now().UTC()
	if r.ID == "" {
		r.ID = NewResearchRunID()
	}
	if r.CreatedAt.IsZero() {
		r.CreatedAt = now
	}
	r.UpdatedAt = now
	if r.Status == "" {
		r.Status = domain.ResearchRunQueued
	}
	if r.Phase == "" {
		r.Phase = domain.ResearchPhaseQueued
	}
	if r.Locale == "" {
		r.Locale = "zh-CN"
	}
	r.Links, r.Steps, r.Sources, r.Suggestions = orEmpty(r.Links), orEmpty(r.Steps), orEmpty(r.Sources), orEmpty(r.Suggestions)
	c, err := encodeRun(r)
	if err != nil {
		return domain.ResearchRun{}, err
	}
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if _, err := conn.ExecContext(ctx, `INSERT INTO research_runs(`+researchRunCols+`) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			r.ID, r.SessionID, string(r.Origin), r.Title, r.Question, r.Locale, r.AgentID, r.ProviderID, r.Model, string(r.Status), string(r.Phase), r.Note,
			c.steps, c.sources, c.report, c.suggestions, c.limits, c.usage, r.Error,
			optionalTime(r.ReadAt), formatTime(r.CreatedAt), optionalTime(r.StartedAt), optionalTime(r.FinishedAt), formatTime(r.UpdatedAt)); err != nil {
			return err
		}
		return writeRunLinks(ctx, conn, r.ID, r.Links)
	})
	return r, err
}

func writeRunLinks(ctx context.Context, conn *sql.Conn, runID string, links []domain.ResearchLink) error {
	for i, l := range links {
		if _, err := conn.ExecContext(ctx, `INSERT OR REPLACE INTO research_run_links(run_id,position,url,title,host,icon,asset_id,status,notice) VALUES(?,?,?,?,?,?,?,?,?)`,
			runID, i, l.URL, l.Title, l.Host, l.Icon, l.AssetID, l.Status, l.Notice); err != nil {
			return err
		}
	}
	return nil
}

// GetResearchRun returns one run with its links.
func (s *Store) GetResearchRun(ctx context.Context, id string) (domain.ResearchRun, error) {
	r, err := scanResearchRun(s.db.QueryRowContext(ctx, `SELECT `+researchRunCols+` FROM research_runs WHERE id=?`, strings.TrimSpace(id)))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ResearchRun{}, researchRunNotFound()
	}
	if err != nil {
		return domain.ResearchRun{}, err
	}
	runs := []domain.ResearchRun{r}
	if err := s.loadRunLinks(ctx, runs); err != nil {
		return domain.ResearchRun{}, err
	}
	return runs[0], nil
}

func researchRunNotFound() error {
	return domain.NewError(domain.ErrNotFound, "research run not found")
}

// loadRunLinks fills Links in one query. The store has a single connection, so it must not be called while rows are open.
func (s *Store) loadRunLinks(ctx context.Context, runs []domain.ResearchRun) error {
	if len(runs) == 0 {
		return nil
	}
	at := make(map[string]int, len(runs))
	args := make([]any, len(runs))
	for i, r := range runs {
		at[r.ID], args[i] = i, r.ID
	}
	rows, err := s.db.QueryContext(ctx, `SELECT run_id,url,title,host,icon,asset_id,status,notice FROM research_run_links WHERE run_id IN (`+
		strings.TrimSuffix(strings.Repeat("?,", len(args)), ",")+`) ORDER BY run_id,position`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var l domain.ResearchLink
		if err := rows.Scan(&id, &l.URL, &l.Title, &l.Host, &l.Icon, &l.AssetID, &l.Status, &l.Notice); err != nil {
			return err
		}
		i := at[id]
		runs[i].Links = append(runs[i].Links, l)
	}
	return rows.Err()
}

func (s *Store) queryResearchRuns(ctx context.Context, tail string, args ...any) ([]domain.ResearchRun, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+researchRunCols+` FROM research_runs `+tail, args...)
	if err != nil {
		return nil, err
	}
	out := []domain.ResearchRun{}
	for rows.Next() {
		r, err := scanResearchRun(rows)
		if err != nil {
			_ = rows.Close()
			return nil, err
		}
		out = append(out, r)
	}
	err = rows.Err()
	if closeErr := rows.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return nil, err
	}
	return out, s.loadRunLinks(ctx, out)
}

// maxListedRuns is as far back as one list, and so search, looks.
const maxListedRuns = 200

// ListResearchRuns returns runs newest first.
func (s *Store) ListResearchRuns(ctx context.Context, f ResearchRunFilter) ([]domain.ResearchRun, error) {
	if f.Limit <= 0 {
		f.Limit = 50
	}
	f.Limit = min(f.Limit, maxListedRuns)
	where, args := []string{"1=1"}, []any{}
	if f.Status != "" {
		where, args = append(where, "status=?"), append(args, f.Status)
	}
	if f.SessionID != "" {
		where, args = append(where, "session_id=?"), append(args, f.SessionID)
	}
	if f.AssetID != "" {
		where, args = append(where, "id IN (SELECT run_id FROM research_run_links WHERE asset_id=?)"), append(args, f.AssetID)
	}
	if f.Unread {
		where = append(where, "read_at='' AND status NOT IN ('queued','running')")
	}
	return s.queryResearchRuns(ctx, `WHERE `+strings.Join(where, " AND ")+` ORDER BY created_at DESC, id DESC LIMIT ?`, append(args, f.Limit)...)
}

// OpenResearchRuns returns every run that waits or works, oldest first.
func (s *Store) OpenResearchRuns(ctx context.Context) ([]domain.ResearchRun, error) {
	return s.queryResearchRuns(ctx, `WHERE status IN ('queued','running') ORDER BY created_at, id`)
}

// CountResearchRuns counts finished runs nobody has opened, and runs that wait or work.
func (s *Store) CountResearchRuns(ctx context.Context) (unread, open int, err error) {
	err = s.db.QueryRowContext(ctx, `SELECT
		COALESCE(SUM(status NOT IN ('queued','running') AND read_at=''),0),
		COALESCE(SUM(status IN ('queued','running')),0)
		FROM research_runs`).Scan(&unread, &open)
	return unread, open, err
}

// SaveResearchRun writes what the run itself changes. The conversation and the read mark belong to others and stay.
func (s *Store) SaveResearchRun(ctx context.Context, r domain.ResearchRun) error {
	r.UpdatedAt = time.Now().UTC()
	c, err := encodeRun(r)
	if err != nil {
		return err
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `UPDATE research_runs SET origin=?,title=?,question=?,locale=?,agent_id=?,provider_id=?,model=?,status=?,phase=?,note=?,steps_json=?,sources_json=?,report_json=?,suggestions_json=?,limits_json=?,usage_json=?,error=?,started_at=?,finished_at=?,updated_at=? WHERE id=?`,
			string(r.Origin), r.Title, r.Question, r.Locale, r.AgentID, r.ProviderID, r.Model, string(r.Status), string(r.Phase), r.Note,
			c.steps, c.sources, c.report, c.suggestions, c.limits, c.usage, r.Error,
			optionalTime(r.StartedAt), optionalTime(r.FinishedAt), formatTime(r.UpdatedAt), r.ID)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 {
			if err != nil {
				return err
			}
			return researchRunNotFound()
		}
		return writeRunLinks(ctx, conn, r.ID, r.Links)
	})
}

// execOneRun runs a statement that must touch the run.
func (s *Store) execOneRun(ctx context.Context, query string, args ...any) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, query, args...)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return researchRunNotFound()
		}
		return nil
	})
}

// SetResearchRunSession moves a run to another conversation.
func (s *Store) SetResearchRunSession(ctx context.Context, id, sessionID string) error {
	return s.execOneRun(ctx, `UPDATE research_runs SET session_id=?,updated_at=? WHERE id=?`, sessionID, formatTime(time.Now().UTC()), id)
}

// MarkResearchRunRead records that somebody has opened the run.
func (s *Store) MarkResearchRunRead(ctx context.Context, id string) error {
	now := formatTime(time.Now().UTC())
	return s.execOneRun(ctx, `UPDATE research_runs SET read_at=?,updated_at=? WHERE id=?`, now, now, id)
}

// SetResearchRunUnread clears the read mark: there is something new to look at.
func (s *Store) SetResearchRunUnread(ctx context.Context, id string) error {
	return s.execOneRun(ctx, `UPDATE research_runs SET read_at='',updated_at=? WHERE id=?`, formatTime(time.Now().UTC()), id)
}

// SaveResearchSuggestions writes only the suggestions, so a decision cannot undo anything else.
func (s *Store) SaveResearchSuggestions(ctx context.Context, id string, suggestions []domain.ResearchSuggestion) error {
	raw, err := researchJSON(suggestions, "[]")
	if err != nil {
		return err
	}
	return s.execOneRun(ctx, `UPDATE research_runs SET suggestions_json=?,updated_at=? WHERE id=?`, raw, formatTime(time.Now().UTC()), id)
}

// DeleteResearchRun removes a run and its links. The saved cards stay.
func (s *Store) DeleteResearchRun(ctx context.Context, id string) error {
	return s.execOneRun(ctx, `DELETE FROM research_runs WHERE id=?`, id)
}

// GetResearchSettings returns how research starts and works.
func (s *Store) GetResearchSettings(ctx context.Context) (domain.ResearchSettings, error) {
	var v domain.ResearchSettings
	var auto int
	var updated string
	err := s.db.QueryRowContext(ctx, `SELECT auto,agent_id,provider_id,model,max_pages,max_searches,max_minutes,updated_at FROM research_settings WHERE id=1`).
		Scan(&auto, &v.AgentID, &v.ProviderID, &v.Model, &v.Limits.MaxPages, &v.Limits.MaxSearches, &v.Limits.MaxMinutes, &updated)
	v.Auto, v.UpdatedAt = auto != 0, parseTime(updated)
	return v, err
}

// SaveResearchSettings keeps the limits inside what one run may do.
func (s *Store) SaveResearchSettings(ctx context.Context, v domain.ResearchSettings) (domain.ResearchSettings, error) {
	v.UpdatedAt = time.Now().UTC()
	v.Limits = v.Limits.Clamp()
	v.AgentID, v.ProviderID, v.Model = strings.TrimSpace(v.AgentID), strings.TrimSpace(v.ProviderID), strings.TrimSpace(v.Model)
	auto := 0
	if v.Auto {
		auto = 1
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `INSERT INTO research_settings(id,auto,agent_id,provider_id,model,max_pages,max_searches,max_minutes,updated_at) VALUES(1,?,?,?,?,?,?,?,?)
			ON CONFLICT(id) DO UPDATE SET auto=excluded.auto,agent_id=excluded.agent_id,provider_id=excluded.provider_id,model=excluded.model,max_pages=excluded.max_pages,max_searches=excluded.max_searches,max_minutes=excluded.max_minutes,updated_at=excluded.updated_at`,
			auto, v.AgentID, v.ProviderID, v.Model, v.Limits.MaxPages, v.Limits.MaxSearches, v.Limits.MaxMinutes, formatTime(v.UpdatedAt))
		return err
	})
	return v, err
}

// RecordCreatedAssets puts newly made cards into the history, so that undo removes them and redo brings them back. It
// returns an empty id when none of them exists.
func (s *Store) RecordCreatedAssets(ctx context.Context, actor, summary string, ids []string) (string, error) {
	var changeID string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		snaps, err := captureAssetSnapshots(ctx, conn, ids)
		if err != nil || len(snaps) == 0 {
			return err
		}
		redo, err := json.Marshal(snaps)
		if err != nil {
			return err
		}
		for i := range snaps {
			snaps[i].Deleted = true
		}
		undo, err := json.Marshal(snaps)
		if err != nil {
			return err
		}
		changeID, err = insertChangeLogWithRedoTx(ctx, conn, actor, summary, len(snaps), string(undo), string(redo))
		return err
	})
	return changeID, err
}
