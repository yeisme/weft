package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// AgentTurn is the row a turn of a conversation keeps in agent_runs, from its first moment to its end.
type AgentTurn struct {
	RunID, SessionID, TurnID, AgentSlug, Mode, Prompt string
	Status, Phase, Response, Error                    string
	Steps                                             []apitypes.AgentRunStepDTO
	Artifacts                                         []apitypes.AgentRunArtifactDTO
	ToolCalls                                         []domain.AgentToolCall
	Proposals                                         []domain.AgentProposal
	Usage                                             domain.AgentUsage
	DurationMS                                        int64
	CreatedAt, CompletedAt                            time.Time
}

// TurnStart is everything a turn writes before the Agent is asked.
type TurnStart struct {
	Session domain.AgentSession
	Message domain.AgentMessage // what the person asked
	Turn    AgentTurn
	Queued  bool // the message leaves the queue in the same transaction
}

// TurnEnd is everything a turn writes when it is over.
type TurnEnd struct {
	Session domain.AgentSession // only its status and target are written
	Message domain.AgentMessage
	Turn    AgentTurn
}

// fixedStamp keeps the text of two times in the order of the times.
func fixedStamp(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.UTC().Format("2006-01-02T15:04:05.000000000Z")
}

// BeginTurn writes the message and the running row together, so a turn is never half there.
func (s *Store) BeginTurn(ctx context.Context, start TurnStart) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		if err := updateAgentSession(ctx, c, start.Session); err != nil {
			return err
		}
		if _, err := insertAgentMessage(ctx, c, start.Message); err != nil {
			return err
		}
		t := start.Turn
		steps, artifacts := jsonList(t.Steps), jsonList(t.Artifacts)
		if _, err := c.ExecContext(ctx, `INSERT INTO agent_runs(id,agent_id,context_kind,context_ref,prompt,mode,status,response_markdown,tool_calls_json,proposals_json,duration_ms,created_at,completed_at,session_id,turn_id,phase,steps_json,artifacts_json)
VALUES(?,?,'agent_session',?,?,?,'running','','[]','[]',0,?,'',?,?,?,?,?)`,
			t.RunID, t.AgentSlug, t.SessionID, t.Prompt, t.Mode, fixedStamp(t.CreatedAt), t.SessionID, t.TurnID, t.Phase, steps, artifacts); err != nil {
			return err
		}
		if !start.Queued {
			return nil
		}
		return dropQueued(ctx, c, t.SessionID, t.TurnID, t.RunID)
	})
}

// SaveTurnProgress keeps the row of a running turn up to date. A turn that has ended is left alone.
func (s *Store) SaveTurnProgress(ctx context.Context, t AgentTurn) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `UPDATE agent_runs SET phase=?,steps_json=?,artifacts_json=?,response_markdown=?,usage_json=? WHERE id=? AND status='running'`,
		t.Phase, jsonList(t.Steps), jsonList(t.Artifacts), t.Response, usageJSON(t.Usage), t.RunID)
	return err
}

// EndTurn writes the reply, the outcome of the run and the state of the conversation together.
func (s *Store) EndTurn(ctx context.Context, end TurnEnd) (domain.AgentMessage, error) {
	var saved domain.AgentMessage
	err := s.withWriteTx(ctx, func(c *sql.Conn) error {
		var err error
		if saved, err = insertAgentMessage(ctx, c, end.Message); err != nil {
			return err
		}
		t := end.Turn
		if _, err := c.ExecContext(ctx, `UPDATE agent_runs SET mode=?,status=?,phase=?,response_markdown=?,error=?,steps_json=?,artifacts_json=?,usage_json=?,tool_calls_json=?,
proposals_json=CASE WHEN applied_count>0 OR EXISTS (SELECT 1 FROM json_each(agent_runs.proposals_json) WHERE json_extract(value,'$.applying')=1) THEN proposals_json ELSE ? END,duration_ms=?,completed_at=? WHERE id=?`,
			t.Mode, t.Status, t.Phase, t.Response, t.Error, jsonList(t.Steps), jsonList(t.Artifacts), usageJSON(t.Usage), jsonList(t.ToolCalls),
			jsonList(t.Proposals), t.DurationMS, fixedStamp(t.CompletedAt), t.RunID); err != nil {
			return err
		}
		return setSessionOutcome(ctx, c, end.Session)
	})
	return saved, err
}

// InterruptRunningTurns ends the turns a stopped daemon left open. note gives the words for a conversation's
// locale; they are added to it once, after whatever the turn had written.
func (s *Store) InterruptRunningTurns(ctx context.Context, note func(locale string) string) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		open, err := queryTurns(ctx, c, `status='running'`)
		if err != nil {
			return err
		}
		now := time.Now().UTC()
		for _, t := range open {
			sess, err := scanAgentSession(c.QueryRowContext(ctx, `SELECT `+agentSessionCols+` FROM agent_sessions WHERE id=?`, t.SessionID))
			if errors.Is(err, sql.ErrNoRows) {
				sess = domain.AgentSession{}
			} else if err != nil {
				return err
			}
			words := note(sess.Locale)
			var calls []domain.AgentToolCall
			for i, step := range t.Steps {
				if step.Status == "running" {
					t.Steps[i].Status, t.Steps[i].FinishedAt = "error", now.Format(time.RFC3339Nano)
				}
				if step.Kind == "tool" {
					calls = append(calls, domain.AgentToolCall{Tool: firstOf(step.Tool, step.Label), ArgsSummary: step.ArgsSummary, ResultPreview: step.ResultPreview, Status: t.Steps[i].Status, DurationMS: step.DurationMS})
				}
			}
			if _, err := c.ExecContext(ctx, `UPDATE agent_runs SET status='interrupted',phase='error',error=?,steps_json=?,tool_calls_json=?,completed_at=? WHERE id=?`,
				words, jsonList(t.Steps), jsonList(calls), fixedStamp(now), t.RunID); err != nil {
				return err
			}
			if _, err := c.ExecContext(ctx, `UPDATE creator_task_sessions SET status='failed' WHERE run_id=? AND status='running'`, t.RunID); err != nil {
				return err
			}
			if sess.ID == "" {
				continue
			}
			content := words
			if t.Response != "" {
				content = t.Response + "\n\n" + words
			}
			if _, err := insertAgentMessage(ctx, c, domain.AgentMessage{
				SessionID: sess.ID, Role: "assistant", ContentMarkdown: content, Status: "interrupted",
				AgentID: sess.AgentID, ProviderID: sess.ProviderID, Model: sess.Model, ProviderMode: t.Mode, RunID: t.RunID,
			}); err != nil {
				return err
			}
			if _, err := c.ExecContext(ctx, `UPDATE agent_sessions SET status='failed',updated_at=? WHERE id=?`, formatTime(now), sess.ID); err != nil {
				return err
			}
		}
		// Nothing can be running when the daemon starts.
		_, err = c.ExecContext(ctx, `UPDATE agent_sessions SET status='failed' WHERE status='running'`)
		return err
	})
}

// LatestTurn returns the newest stored turn of a conversation, if it has one.
func (s *Store) LatestTurn(ctx context.Context, sessionID string) (AgentTurn, bool, error) {
	turns, err := queryTurns(ctx, s.db, `session_id=? ORDER BY julianday(created_at) DESC, rowid DESC LIMIT 1`, sessionID)
	if err != nil || len(turns) == 0 {
		return AgentTurn{}, false, err
	}
	return turns[0], true, nil
}

// TurnExists says whether a turn of this conversation has started at some time.
func (s *Store) TurnExists(ctx context.Context, sessionID, turnID string) (bool, error) {
	var found bool
	err := s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM agent_runs WHERE session_id=? AND turn_id=?)`, sessionID, turnID).Scan(&found)
	return found, err
}

func queryTurns(ctx context.Context, q dbExecQuerier, where string, args ...any) ([]AgentTurn, error) {
	rows, err := q.QueryContext(ctx, `SELECT id,session_id,turn_id,agent_id,mode,prompt,status,phase,response_markdown,error,steps_json,artifacts_json,usage_json,duration_ms,created_at,completed_at FROM agent_runs WHERE `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AgentTurn
	for rows.Next() {
		var t AgentTurn
		var steps, artifacts, usage, created, completed string
		if err := rows.Scan(&t.RunID, &t.SessionID, &t.TurnID, &t.AgentSlug, &t.Mode, &t.Prompt, &t.Status, &t.Phase, &t.Response, &t.Error, &steps, &artifacts, &usage, &t.DurationMS, &created, &completed); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(steps), &t.Steps)
		_ = json.Unmarshal([]byte(artifacts), &t.Artifacts)
		_ = json.Unmarshal([]byte(usage), &t.Usage)
		t.CreatedAt, t.CompletedAt = parseTime(created), parseTime(completed)
		out = append(out, t)
	}
	return out, rows.Err()
}

// jsonList writes a list as JSON, and an empty one as [] rather than null.
func jsonList[T any](list []T) string {
	if len(list) == 0 {
		return "[]"
	}
	raw, err := json.Marshal(list)
	if err != nil {
		return "[]"
	}
	return string(raw)
}

func usageJSON(u domain.AgentUsage) string {
	if !u.Reported {
		return "{}"
	}
	raw, _ := json.Marshal(u)
	return string(raw)
}

func firstOf(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

// ActivityRow is one run of an Agent, a turn or a research, as the activity list reads it.
type ActivityRow struct {
	ID, Kind, TaskTitle, Prompt, Status, Phase, Note, Result, Error string
	SessionID, AgentID, AgentSlug, AgentName, Locale                string
	AssetIDs                                                        []string
	NeedsYou, Read                                                  bool
	Usage                                                           domain.AgentUsage
	DurationMS                                                      int64
	CreatedAt, FinishedAt                                           time.Time
}

// Open says the run is waiting or working.
func (r ActivityRow) Open() bool { return r.Status == "queued" || r.Status == "running" }

// julianday orders times written with different precision, which text order does not.
const turnActivity = `SELECT r.id, CASE WHEN t.task_id IS NULL THEN 'chat' ELSE 'task' END, COALESCE(k.title,''), r.prompt, r.status, r.phase, r.response_markdown, r.error,
 COALESCE(s.id,''), COALESCE(a.id,''), COALESCE(a.slug,r.agent_id), COALESCE(a.name,p.name,''), COALESCE(s.locale,''), COALESCE(s.asset_ids_json,'[]'),
 r.proposals_json, r.read_at<>'' OR r.turn_id='', r.usage_json, r.duration_ms, r.created_at, r.completed_at
FROM agent_runs r
LEFT JOIN creator_task_sessions t ON t.run_id=r.id
LEFT JOIN creator_tasks k ON k.id=t.task_id
LEFT JOIN agent_sessions s ON s.id=CASE WHEN r.session_id<>'' THEN r.session_id WHEN r.context_kind='agent_session' THEN r.context_ref ELSE '' END
LEFT JOIN acp_agents a ON a.id=(SELECT id FROM acp_agents WHERE slug=r.agent_id OR id=r.agent_id LIMIT 1)
LEFT JOIN agent_profiles p ON p.slug=r.agent_id`

// liveLinks are the cards of a research that are still in the library. What lies in the trash cannot be opened.
const liveLinks = `FROM research_run_links l JOIN assets x ON x.id=l.asset_id AND x.deleted_at IS NULL WHERE l.run_id=r.id`

// researchToOpen leaves out what is finished and has nothing left to show: its conversation is deleted, and so are its links.
const researchToOpen = `(r.status IN ('queued','running') OR r.session_id<>'' OR EXISTS(SELECT 1 ` + liveLinks + `))`

// The research table is written by internal/research; the list only reads it and keeps its read mark.
const researchActivity = `SELECT r.id, r.title, r.question, r.status, r.phase, r.note, r.error, r.session_id, r.agent_id, COALESCE(a.slug,''), COALESCE(a.name,''), r.locale,
 COALESCE((SELECT group_concat(l.asset_id,' ') ` + liveLinks + `),''),
 COALESCE((SELECT url FROM research_run_links l WHERE l.run_id=r.id ORDER BY position LIMIT 1),''),
 r.report_json, r.suggestions_json, r.read_at, r.usage_json, r.created_at, r.started_at, r.finished_at
FROM research_runs r LEFT JOIN acp_agents a ON a.id=r.agent_id`

// AgentActivity returns the runs of both kinds, newest first: the open ones on top, then up to limit of them
// in all. A before asks for the page after that time; open runs were all on the first one.
func (s *Store) AgentActivity(ctx context.Context, limit int, before time.Time) ([]ActivityRow, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	var open []ActivityRow
	finished, args := ` WHERE r.status NOT IN ('queued','running')`, []any{}
	if before.IsZero() {
		var err error
		if open, err = s.activity(ctx, ` WHERE r.status IN ('queued','running')`, 100); err != nil {
			return nil, err
		}
	} else {
		finished += ` AND julianday(r.created_at) <= julianday(?)`
		args = append(args, fixedStamp(before))
	}
	done, err := s.activity(ctx, finished, limit+8, args...) // a few spare for the ones within the same millisecond
	if err != nil {
		return nil, err
	}
	if !before.IsZero() {
		done = slices.DeleteFunc(done, func(r ActivityRow) bool { return !r.CreatedAt.Before(before) })
	}
	out := append(open, done...)
	return out[:min(len(out), limit)], nil
}

// activity reads the rows of both tables that match, newest first.
func (s *Store) activity(ctx context.Context, where string, limit int, args ...any) ([]ActivityRow, error) {
	order := ` ORDER BY julianday(r.created_at) DESC, r.rowid DESC LIMIT ?`
	args = append(args, limit)
	out, err := s.turnRows(ctx, turnActivity+where+order, args...)
	if err != nil {
		return nil, err
	}
	research, err := s.researchRows(ctx, researchActivity+where+` AND `+researchToOpen+order, args...)
	if err != nil {
		return nil, err
	}
	out = append(out, research...)
	slices.SortStableFunc(out, func(a, b ActivityRow) int { return b.CreatedAt.Compare(a.CreatedAt) })
	return out, nil
}

func (s *Store) turnRows(ctx context.Context, query string, args ...any) ([]ActivityRow, error) {
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ActivityRow
	for rows.Next() {
		var r ActivityRow
		var assets, proposals, usage, created, completed string
		if err := rows.Scan(&r.ID, &r.Kind, &r.TaskTitle, &r.Prompt, &r.Status, &r.Phase, &r.Result, &r.Error,
			&r.SessionID, &r.AgentID, &r.AgentSlug, &r.AgentName, &r.Locale, &assets,
			&proposals, &r.Read, &usage, &r.DurationMS, &created, &completed); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(assets), &r.AssetIDs)
		_ = json.Unmarshal([]byte(usage), &r.Usage)
		var open []domain.AgentProposal
		_ = json.Unmarshal([]byte(proposals), &open)
		r.NeedsYou = slices.ContainsFunc(open, func(p domain.AgentProposal) bool { return !p.Applied })
		r.CreatedAt, r.FinishedAt = parseTime(created), parseTime(completed)
		if r.Open() {
			r.FinishedAt = time.Time{}
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) researchRows(ctx context.Context, query string, args ...any) ([]ActivityRow, error) {
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ActivityRow
	for rows.Next() {
		r := ActivityRow{Kind: "research"}
		var title, question, assets, link, report, suggestions, readAt, usage, created, started, finished string
		if err := rows.Scan(&r.ID, &title, &question, &r.Status, &r.Phase, &r.Note, &r.Error, &r.SessionID, &r.AgentID, &r.AgentSlug, &r.AgentName, &r.Locale,
			&assets, &link, &report, &suggestions, &readAt, &usage, &created, &started, &finished); err != nil {
			return nil, err
		}
		if r.Status == "done" {
			r.Status = "ok"
		}
		_, address, _ := strings.Cut(link, "://")
		r.Prompt = firstOf(title, firstOf(question, strings.TrimSuffix(address, "/")))
		r.AssetIDs = strings.Fields(assets)
		_ = json.Unmarshal([]byte(usage), &r.Usage)
		var found domain.ResearchReport
		_ = json.Unmarshal([]byte(report), &found)
		r.Result = found.Headline
		var open []domain.ResearchSuggestion
		_ = json.Unmarshal([]byte(suggestions), &open)
		r.NeedsYou = slices.ContainsFunc(open, func(g domain.ResearchSuggestion) bool { return g.State == "open" })
		r.Read, r.CreatedAt = readAt != "", parseTime(created)
		if !r.Open() {
			r.FinishedAt = parseTime(finished)
			if begun := parseTime(started); !begun.IsZero() && !r.FinishedAt.IsZero() {
				r.DurationMS = max(0, r.FinishedAt.Sub(begun).Milliseconds())
			}
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ActivityCounts counts all open runs, and all finished ones nobody has looked at. Only a turn can be missed:
// what a skill or a comparison finds is shown to whoever asked for it.
func (s *Store) ActivityCounts(ctx context.Context) (active, unread int, err error) {
	err = s.db.QueryRowContext(ctx, `SELECT
 (SELECT COUNT(*) FROM agent_runs WHERE status='running') + (SELECT COUNT(*) FROM research_runs WHERE status IN ('queued','running')),
 (SELECT COUNT(*) FROM agent_runs WHERE status<>'running' AND read_at='' AND turn_id<>'') + (SELECT COUNT(*) FROM research_runs r WHERE status NOT IN ('queued','running') AND read_at='' AND `+researchToOpen+`)`).Scan(&active, &unread)
	return active, unread, err
}

// MarkActivityRead marks finished runs as seen. A run that still works stays unread for what it comes to.
func (s *Store) MarkActivityRead(ctx context.Context, ids []string, all bool) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		now := fixedStamp(time.Now())
		turns := `UPDATE agent_runs SET read_at=? WHERE read_at='' AND status<>'running'`
		research := `UPDATE research_runs SET read_at=? WHERE read_at='' AND status NOT IN ('queued','running')`
		if all {
			if _, err := c.ExecContext(ctx, turns, now); err != nil {
				return err
			}
			_, err := c.ExecContext(ctx, research, now)
			return err
		}
		for _, id := range ids {
			if _, err := c.ExecContext(ctx, turns+` AND id=?`, now, id); err != nil {
				return err
			}
			if _, err := c.ExecContext(ctx, research+` AND id=?`, now, id); err != nil {
				return err
			}
		}
		return nil
	})
}

// OpenResearch says whether a research run works in this conversation.
func (s *Store) OpenResearch(ctx context.Context, sessionID string) (bool, error) {
	var open bool
	err := s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM research_runs WHERE session_id=? AND status IN ('queued','running'))`, sessionID).Scan(&open)
	return open, err
}
