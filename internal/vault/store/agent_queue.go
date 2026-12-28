package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// AgentQueueRow is one message that waits behind a running turn. The rows are the queue: their order is the
// order in which the messages run.
type AgentQueueRow struct {
	TurnID, SessionID, RunID string
	Request                  apitypes.AgentPromptRequest
	CreatedAt                time.Time
}

// Enqueue adds a waiting message at the end, or in front of all others. A task that asked for it shows as
// waiting until it starts.
func (s *Store) Enqueue(ctx context.Context, row AgentQueueRow, front bool) error {
	raw, err := queuedJSON(row.Request)
	if err != nil {
		return err
	}
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		place := `SELECT COALESCE(MAX(position),0)+1 FROM agent_queue WHERE session_id=?`
		if front {
			place = `SELECT COALESCE(MIN(position),1)-1 FROM agent_queue WHERE session_id=?`
		}
		var position int
		if err := c.QueryRowContext(ctx, place, row.SessionID).Scan(&position); err != nil {
			return err
		}
		if _, err := c.ExecContext(ctx, `INSERT INTO agent_queue(turn_id,session_id,run_id,position,request_json,created_at) VALUES(?,?,?,?,?,?)`,
			row.TurnID, row.SessionID, row.RunID, position, string(raw), fixedStamp(row.CreatedAt)); err != nil {
			return err
		}
		_, err := c.ExecContext(ctx, `UPDATE creator_task_sessions SET status='queued' WHERE session_id=? AND run_id=? AND status='running'`, row.SessionID, row.RunID)
		return err
	})
}

// Queue lists the waiting messages of a conversation in their order.
func (s *Store) Queue(ctx context.Context, sessionID string) ([]AgentQueueRow, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT turn_id,session_id,run_id,request_json,created_at FROM agent_queue WHERE session_id=? ORDER BY position,rowid`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AgentQueueRow
	for rows.Next() {
		var row AgentQueueRow
		var raw, created string
		if err := rows.Scan(&row.TurnID, &row.SessionID, &row.RunID, &raw, &created); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(raw), &row.Request); err != nil {
			return nil, err
		}
		row.CreatedAt = parseTime(created)
		out = append(out, row)
	}
	return out, rows.Err()
}

// SetQueuedRequest replaces what a waiting message asks for.
func (s *Store) SetQueuedRequest(ctx context.Context, turnID string, req apitypes.AgentPromptRequest) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	raw, err := queuedJSON(req)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `UPDATE agent_queue SET request_json=? WHERE turn_id=?`, string(raw), turnID)
	return err
}

// queuedJSON writes a request so that it reads back the same: an empty list of assets takes them out of the
// conversation, and no list keeps them.
func queuedJSON(req apitypes.AgentPromptRequest) ([]byte, error) {
	if req.AssetIDs == nil || len(req.AssetIDs) > 0 {
		return json.Marshal(req)
	}
	return json.Marshal(struct {
		apitypes.AgentPromptRequest
		AssetIDs []string `json:"asset_ids"`
	}{req, req.AssetIDs})
}

// Dequeue removes a waiting message.
func (s *Store) Dequeue(ctx context.Context, row AgentQueueRow) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		return dropQueued(ctx, c, row.SessionID, row.TurnID, row.RunID)
	})
}

func dropQueued(ctx context.Context, q dbExecQuerier, sessionID, turnID, runID string) error {
	if _, err := q.ExecContext(ctx, `DELETE FROM agent_queue WHERE turn_id=?`, turnID); err != nil {
		return err
	}
	_, err := q.ExecContext(ctx, `UPDATE creator_task_sessions SET status='running' WHERE session_id=? AND run_id=? AND status='queued'`, sessionID, runID)
	return err
}

// FinishTaskRun tells the task a turn belongs to how it ended, for a turn that waited over a restart and so
// has nobody left who would. It returns the task, or nothing when the turn is no task's.
func (s *Store) FinishTaskRun(ctx context.Context, sessionID, runID, status string) (domain.CreatorTask, bool, error) {
	var taskID, linked string
	err := s.db.QueryRowContext(ctx, `SELECT task_id,created_at FROM creator_task_sessions WHERE session_id=? AND run_id=?`, sessionID, runID).Scan(&taskID, &linked)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.CreatorTask{}, false, nil
	}
	if err != nil {
		return domain.CreatorTask{}, false, err
	}
	task, err := s.GetTask(ctx, taskID)
	if err != nil {
		return domain.CreatorTask{}, false, err
	}
	// A task somebody has changed since it was handed over is theirs to move.
	snapshot := task
	if task.UpdatedAt.After(parseTime(linked)) {
		snapshot.UpdatedAt = time.Unix(0, 1)
	}
	if err := s.FinishDispatchedTask(ctx, snapshot, sessionID, status); err != nil {
		return domain.CreatorTask{}, false, err
	}
	task, err = s.GetTask(ctx, taskID)
	return task, err == nil, err
}
