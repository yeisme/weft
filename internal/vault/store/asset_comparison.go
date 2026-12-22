package store

import (
	"context"
	"database/sql"
	"encoding/json"

	"github.com/yeisme/weft/internal/domain"
)

// SaveAssetComparison commits the completed thread, run and both messages together.
func (s *Store) SaveAssetComparison(ctx context.Context, sess domain.AgentSession, run domain.AgentRun) (domain.AgentSession, error) {
	if err := domain.ValidatePublicData(run); err != nil {
		return domain.AgentSession{}, err
	}
	ids, _ := json.Marshal(sess.AssetIDs)
	calls, _ := json.Marshal(run.ToolCalls)
	// Fixed precision preserves lexical order for runs finishing within a millisecond.
	const stamp = "2006-01-02T15:04:05.000000000Z"
	start, end := run.CreatedAt.UTC().Format(stamp), run.CompletedAt.UTC().Format(stamp)
	err := s.withWriteTx(ctx, func(c *sql.Conn) error {
		// Recheck visibility under the write lock in case a selected asset was
		// restricted or removed between the native tool reads and persistence.
		for _, id := range sess.AssetIDs {
			var visible bool
			if err := c.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM assets WHERE id=? AND deleted_at IS NULL AND sensitivity IN ('normal','personal'))`, id).Scan(&visible); err != nil {
				return err
			}
			if !visible {
				return domain.NewError(domain.ErrPathDenied, "asset unavailable")
			}
		}
		result, err := c.ExecContext(ctx, `INSERT INTO agent_sessions(id,agent_id,agent_slug,title,status,asset_ids_json,locale,target_hash,created_at,updated_at)
 SELECT ?,id,slug,?,?,?,?,?,?,? FROM acp_agents WHERE id=? AND enabled=1 AND builtin=1 AND kind='byok'`, sess.ID, sess.Title, sess.Status, string(ids), sess.Locale, sess.TargetHash, start, end, sess.AgentID)
		if err != nil {
			return err
		}
		if n, err := result.RowsAffected(); err != nil || n != 1 {
			return domain.NewError(domain.ErrInvalidArgument, "built-in agent unavailable")
		}
		_, err = c.ExecContext(ctx, `INSERT INTO agent_runs(id,agent_id,context_kind,context_ref,prompt,mode,status,response_markdown,tool_calls_json,proposals_json,duration_ms,created_at,completed_at)
 VALUES(?,?,?,?,?,?,?,?,?,'[]',?,?,?)`, run.ID, run.AgentID, run.ContextKind, run.ContextRef, run.Prompt, run.Mode, run.Status, run.ResponseMarkdown, string(calls), run.DurationMS, start, end)
		if err != nil {
			return err
		}
		_, err = c.ExecContext(ctx, `INSERT INTO agent_messages(id,session_id,role,content_markdown,duration_ms,provider_mode,agent_id,run_id,created_at)
 VALUES(?,?,'user',?,0,'',?,?,?),(?,?,'assistant',?,?,?,?,?,?)`,
			NewAgentMessageID(), sess.ID, run.Prompt, sess.AgentID, run.ID, start,
			NewAgentMessageID(), sess.ID, run.ResponseMarkdown, run.DurationMS, run.Mode, sess.AgentID, run.ID, end)
		return err
	})
	if err != nil {
		return domain.AgentSession{}, err
	}
	return s.GetAgentSession(ctx, sess.ID)
}
