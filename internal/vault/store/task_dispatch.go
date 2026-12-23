package store

import (
	"context"
	"database/sql"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

type TaskAgentRun struct {
	SessionID, RunID, AgentID, Status string
	AgentName, ProviderID, Model      string
	CreatedAt                         time.Time
}

// DiscardUnstartedTaskSession only removes the empty session created for a
// rejected request. Never remove a session with messages or an admitted run.
func (s *Store) DiscardUnstartedTaskSession(ctx context.Context, sessionID string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `DELETE FROM agent_sessions WHERE id=? AND status='idle'
			AND NOT EXISTS (SELECT 1 FROM agent_messages WHERE session_id=?)
			AND NOT EXISTS (SELECT 1 FROM creator_task_sessions WHERE session_id=?)`, sessionID, sessionID, sessionID)
		return err
	})
}

func (s *Store) LinkTaskSession(ctx context.Context, task domain.CreatorTask, sessionID, runID string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `INSERT INTO creator_task_sessions(task_id,session_id,run_id,created_at)
			SELECT id,?,?,? FROM creator_tasks WHERE id=? AND updated_at=?`,
			sessionID, runID, formatTime(time.Now()), task.ID, formatTime(task.UpdatedAt))
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err == nil && n == 0 {
			return domain.NewError(domain.ErrRevisionConflict, "task has changed")
		}
		return err
	})
}

// Only the newest dispatch can advance a task, and only if its original
// snapshot is still current. Human edits and later retries take precedence.
// Newest means last written (rowid): created_at text does not sort by time.
func (s *Store) FinishDispatchedTask(ctx context.Context, task domain.CreatorTask, sessionID, status string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `UPDATE creator_task_sessions SET status=?
			WHERE task_id=? AND session_id=? AND status='running'`, status, task.ID, sessionID)
		if err != nil || status != "completed" {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 {
			return err
		}
		_, err = conn.ExecContext(ctx, `UPDATE creator_tasks SET status='review', updated_at=?
			WHERE id=? AND updated_at=? AND status IN ('todo','in_progress')
			AND ?=(SELECT session_id FROM creator_task_sessions WHERE task_id=? ORDER BY rowid DESC LIMIT 1)`,
			formatTime(time.Now()), task.ID, formatTime(task.UpdatedAt), sessionID, task.ID)
		return err
	})
}

func (s *Store) TaskAgentRuns(ctx context.Context, taskID string) ([]TaskAgentRun, error) {
	// Each dispatch owns a fresh session. Its first prompt identifies the
	// original agent. A matching reply captures the actual provider/model
	// after fallback. Never borrow the session's later target for retries.
	rows, err := s.db.QueryContext(ctx, `SELECT l.session_id,l.run_id,
		COALESCE(NULLIF(u.agent_id,''),NULLIF(r.agent_id,''),s.agent_id),COALESCE(a.name,''),
		COALESCE(r.provider_id,u.provider_id,''),COALESCE(r.model,u.model,''),l.status,l.created_at
		FROM creator_task_sessions l JOIN agent_sessions s ON s.id=l.session_id
		LEFT JOIN agent_messages u ON u.rowid=(
			SELECT rowid FROM agent_messages WHERE session_id=l.session_id AND role='user'
			ORDER BY created_at,rowid LIMIT 1)
		LEFT JOIN agent_messages r ON r.rowid=(
			SELECT rowid FROM agent_messages WHERE session_id=l.session_id AND role='assistant'
			AND run_id=l.run_id AND l.run_id<>'' ORDER BY created_at,rowid LIMIT 1)
		LEFT JOIN acp_agents a ON a.id=COALESCE(NULLIF(u.agent_id,''),NULLIF(r.agent_id,''),s.agent_id)
		WHERE l.task_id=? ORDER BY l.rowid DESC`, taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var runs []TaskAgentRun
	for rows.Next() {
		var run TaskAgentRun
		var created string
		if err := rows.Scan(&run.SessionID, &run.RunID, &run.AgentID, &run.AgentName, &run.ProviderID, &run.Model, &run.Status, &created); err != nil {
			return nil, err
		}
		run.CreatedAt = parseTime(created)
		runs = append(runs, run)
	}
	return runs, rows.Err()
}
