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
)

const acpAgentCols = `id,slug,name,kind,command,args_json,workdir,sandbox_mode,max_concurrency,timeout_sec,allowed_dirs_json,env_allowlist_json,enabled,builtin,status,last_health_at,last_error,remote_node_id,engine_id,provider_id,model,created_at,updated_at`

func scanACPAgent(sc rowScanner) (domain.ACPAgent, error) {
	var a domain.ACPAgent
	var kind, sandbox, argsRaw, dirsRaw, envRaw, created, updated string
	var enabled, builtin int
	if err := sc.Scan(
		&a.ID, &a.Slug, &a.Name, &kind, &a.Command, &argsRaw, &a.Workdir, &sandbox,
		&a.MaxConcurrency, &a.TimeoutSec, &dirsRaw, &envRaw, &enabled, &builtin,
		&a.Status, &a.LastHealthAt, &a.LastError, &a.RemoteNodeID, &a.EngineID, &a.ProviderID, &a.Model, &created, &updated,
	); err != nil {
		return domain.ACPAgent{}, err
	}
	a.Kind = domain.ACPAgentKind(kind)
	a.SandboxMode = domain.SandboxMode(sandbox)
	a.Enabled = enabled != 0
	a.Builtin = builtin != 0
	_ = json.Unmarshal([]byte(argsRaw), &a.Args)
	_ = json.Unmarshal([]byte(dirsRaw), &a.AllowedDirs)
	_ = json.Unmarshal([]byte(envRaw), &a.EnvAllowlist)
	if a.Args == nil {
		a.Args = []string{}
	}
	if a.AllowedDirs == nil {
		a.AllowedDirs = []string{}
	}
	if a.EnvAllowlist == nil {
		a.EnvAllowlist = []string{}
	}
	a.CreatedAt = parseTime(created)
	a.UpdatedAt = parseTime(updated)
	return a, nil
}

func (s *Store) ListACPAgents(ctx context.Context) ([]domain.ACPAgent, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+acpAgentCols+` FROM acp_agents ORDER BY builtin DESC, created_at ASC, id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ACPAgent{}
	for rows.Next() {
		a, err := scanACPAgent(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) GetACPAgent(ctx context.Context, idOrSlug string) (domain.ACPAgent, error) {
	key := strings.TrimSpace(idOrSlug)
	if key == "" {
		return domain.ACPAgent{}, domain.NewError(domain.ErrInvalidArgument, "agent id or slug is required")
	}
	a, err := scanACPAgent(s.db.QueryRowContext(ctx, `SELECT `+acpAgentCols+` FROM acp_agents WHERE id=? OR slug=?`, key, key))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ACPAgent{}, domain.NewError(domain.ErrNotFound, "agent not found")
	}
	return a, err
}

func (s *Store) SaveACPAgent(ctx context.Context, a domain.ACPAgent) (domain.ACPAgent, error) {
	if err := s.requireWritable(); err != nil {
		return domain.ACPAgent{}, err
	}
	if err := domain.ValidateAgentTarget(a.ProviderID, a.Model); err != nil {
		return domain.ACPAgent{}, err
	}
	a.Slug = strings.TrimSpace(a.Slug)
	a.Name = strings.TrimSpace(a.Name)
	if a.Slug == "" && a.Name != "" {
		a.Slug = slugifyProjectTitle(a.Name)
	}
	if !domain.ValidSlug(a.Slug) || a.Name == "" {
		return domain.ACPAgent{}, domain.NewError(domain.ErrInvalidArgument, "valid agent slug and name are required")
	}
	if !a.Kind.Valid() {
		return domain.ACPAgent{}, domain.NewError(domain.ErrInvalidArgument, "invalid agent kind")
	}
	a.RemoteNodeID = strings.TrimSpace(a.RemoteNodeID)
	a.EngineID = strings.TrimSpace(a.EngineID)
	if a.Kind == domain.AgentKindACPRemote && strings.EqualFold(a.EngineID, "agy-acp") {
		return domain.ACPAgent{}, domain.NewError(domain.ErrPathDenied, "agy_reverse_proxy_prohibited: agy-acp cannot be configured on a remote ACP agent")
	}
	if a.SandboxMode == "" {
		a.SandboxMode = domain.SandboxReadOnly
	}
	if !a.SandboxMode.Valid() {
		return domain.ACPAgent{}, domain.NewError(domain.ErrInvalidArgument, "invalid sandbox mode")
	}
	if a.MaxConcurrency <= 0 {
		a.MaxConcurrency = 2
	}
	if a.MaxConcurrency > 8 {
		a.MaxConcurrency = 8
	}
	if a.TimeoutSec < 5 {
		a.TimeoutSec = 120
	}
	if a.Status == "" {
		a.Status = "idle"
	}
	if a.Args == nil {
		a.Args = []string{}
	}
	if a.AllowedDirs == nil {
		a.AllowedDirs = []string{}
	}
	if a.EnvAllowlist == nil {
		a.EnvAllowlist = []string{}
	}
	now := time.Now().UTC()
	if a.ID == "" {
		a.ID = NewACPAgentID()
	}
	if a.CreatedAt.IsZero() {
		a.CreatedAt = now
	}
	a.UpdatedAt = now
	argsJSON, _ := json.Marshal(a.Args)
	dirsJSON, _ := json.Marshal(a.AllowedDirs)
	envJSON, _ := json.Marshal(a.EnvAllowlist)
	enabledInt, builtinInt := 0, 0
	if a.Enabled {
		enabledInt = 1
	}
	if a.Builtin {
		builtinInt = 1
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO acp_agents(
  id,slug,name,kind,command,args_json,workdir,sandbox_mode,max_concurrency,timeout_sec,
  allowed_dirs_json,env_allowlist_json,enabled,builtin,status,last_health_at,last_error,
  remote_node_id,engine_id,provider_id,model,created_at,updated_at
) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(id) DO UPDATE SET
  slug=excluded.slug,name=excluded.name,kind=excluded.kind,command=excluded.command,
  args_json=excluded.args_json,workdir=excluded.workdir,sandbox_mode=excluded.sandbox_mode,
  max_concurrency=excluded.max_concurrency,timeout_sec=excluded.timeout_sec,
  allowed_dirs_json=excluded.allowed_dirs_json,env_allowlist_json=excluded.env_allowlist_json,
  enabled=excluded.enabled,status=excluded.status,last_health_at=excluded.last_health_at,
  last_error=excluded.last_error,remote_node_id=excluded.remote_node_id,
  engine_id=excluded.engine_id,provider_id=excluded.provider_id,model=excluded.model,updated_at=excluded.updated_at`,
			a.ID, a.Slug, a.Name, string(a.Kind), a.Command, string(argsJSON), a.Workdir, string(a.SandboxMode),
			a.MaxConcurrency, a.TimeoutSec, string(dirsJSON), string(envJSON), enabledInt, builtinInt,
			a.Status, a.LastHealthAt, a.LastError, a.RemoteNodeID, a.EngineID, a.ProviderID, a.Model, formatTime(a.CreatedAt), formatTime(a.UpdatedAt),
		)
		if err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "duplicate agent slug or invalid fields", err)
		}
		return nil
	})
	return a, err
}

func (s *Store) UpdateACPAgentHealth(ctx context.Context, id, status, lastErr string, checkedAt time.Time) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	if checkedAt.IsZero() {
		checkedAt = time.Now().UTC()
	}
	_, err := s.db.ExecContext(ctx,
		`UPDATE acp_agents SET status=?, last_health_at=?, last_error=?, updated_at=? WHERE id=?`,
		status, formatTime(checkedAt), lastErr, formatTime(time.Now().UTC()), id,
	)
	return err
}

func (s *Store) DeleteACPAgent(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var builtin int
		err := conn.QueryRowContext(ctx, `SELECT builtin FROM acp_agents WHERE id=?`, id).Scan(&builtin)
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "agent not found")
		}
		if err != nil {
			return err
		}
		if builtin != 0 {
			return domain.NewError(domain.ErrInvalidArgument, "built-in agent cannot be deleted")
		}
		_, err = conn.ExecContext(ctx, `DELETE FROM acp_agents WHERE id=? AND builtin=0`, id)
		return err
	})
}

const agentSessionCols = `id,agent_id,agent_slug,title,status,asset_ids_json,project_id,query,locale,headless,provider_id,model,target_hash,created_at,updated_at`

func scanAgentSession(sc rowScanner) (domain.AgentSession, error) {
	var s domain.AgentSession
	var assetRaw, cr, up string
	var headless int
	if err := sc.Scan(&s.ID, &s.AgentID, &s.AgentSlug, &s.Title, &s.Status, &assetRaw, &s.ProjectID, &s.Query, &s.Locale, &headless, &s.ProviderID, &s.Model, &s.TargetHash, &cr, &up); err != nil {
		return domain.AgentSession{}, err
	}
	_ = json.Unmarshal([]byte(assetRaw), &s.AssetIDs)
	if s.AssetIDs == nil {
		s.AssetIDs = []string{}
	}
	s.Headless = headless != 0
	s.CreatedAt = parseTime(cr)
	s.UpdatedAt = parseTime(up)
	return s, nil
}

func (s *Store) CreateAgentSession(ctx context.Context, sess domain.AgentSession) (domain.AgentSession, error) {
	if err := s.requireWritable(); err != nil {
		return domain.AgentSession{}, err
	}
	if err := domain.ValidateAgentTarget(sess.ProviderID, sess.Model); err != nil {
		return domain.AgentSession{}, err
	}
	now := time.Now().UTC()
	if sess.ID == "" {
		sess.ID = NewAgentSessionID()
	}
	if sess.Status == "" {
		sess.Status = "idle"
	}
	if sess.Locale == "" {
		sess.Locale = "en"
	}
	if sess.AssetIDs == nil {
		sess.AssetIDs = []string{}
	}
	if sess.CreatedAt.IsZero() {
		sess.CreatedAt = now
	}
	sess.UpdatedAt = now
	assetJSON, _ := json.Marshal(sess.AssetIDs)
	headlessInt := 0
	if sess.Headless {
		headlessInt = 1
	}
	_, err := s.db.ExecContext(ctx, `
INSERT INTO agent_sessions(id,agent_id,agent_slug,title,status,asset_ids_json,project_id,query,locale,headless,provider_id,model,target_hash,created_at,updated_at)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		sess.ID, sess.AgentID, sess.AgentSlug, sess.Title, sess.Status, string(assetJSON),
		sess.ProjectID, sess.Query, sess.Locale, headlessInt, sess.ProviderID, sess.Model, sess.TargetHash, formatTime(sess.CreatedAt), formatTime(sess.UpdatedAt),
	)
	if err != nil {
		return domain.AgentSession{}, err
	}
	sess.Messages = []domain.AgentMessage{}
	return sess, nil
}

func (s *Store) ListAgentSessions(ctx context.Context, limit int) ([]domain.AgentSession, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+agentSessionCols+` FROM agent_sessions ORDER BY updated_at DESC, id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.AgentSession{}
	for rows.Next() {
		sess, err := scanAgentSession(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, sess)
	}
	return out, rows.Err()
}

func (s *Store) GetAgentSession(ctx context.Context, id string) (domain.AgentSession, error) {
	sess, err := scanAgentSession(s.db.QueryRowContext(ctx, `SELECT `+agentSessionCols+` FROM agent_sessions WHERE id=?`, strings.TrimSpace(id)))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.AgentSession{}, domain.NewError(domain.ErrNotFound, "agent session not found")
	}
	if err != nil {
		return domain.AgentSession{}, err
	}
	msgs, err := s.ListAgentMessages(ctx, sess.ID)
	if err != nil {
		return domain.AgentSession{}, err
	}
	sess.Messages = msgs
	return sess, nil
}

func (s *Store) UpdateAgentSession(ctx context.Context, sess domain.AgentSession) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	return updateAgentSession(ctx, s.db, sess)
}

func updateAgentSession(ctx context.Context, q dbExecQuerier, sess domain.AgentSession) error {
	if sess.AssetIDs == nil {
		sess.AssetIDs = []string{}
	}
	assetJSON, _ := json.Marshal(sess.AssetIDs)
	headlessInt := 0
	if sess.Headless {
		headlessInt = 1
	}
	_, err := q.ExecContext(ctx, `
UPDATE agent_sessions SET agent_id=?, agent_slug=?, provider_id=?, model=?, target_hash=?, title=?, status=?, asset_ids_json=?, project_id=?, query=?, locale=?, headless=?, updated_at=? WHERE id=?`,
		sess.AgentID, sess.AgentSlug, sess.ProviderID, sess.Model, sess.TargetHash, sess.Title, sess.Status, string(assetJSON), sess.ProjectID, sess.Query, sess.Locale, headlessInt, formatTime(time.Now().UTC()), sess.ID,
	)
	return err
}

// SetSessionOutcome writes how a conversation stands and whom it talks to, and nothing the person may have
// changed meanwhile, like its title.
func (s *Store) SetSessionOutcome(ctx context.Context, sess domain.AgentSession) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	return setSessionOutcome(ctx, s.db, sess)
}

func setSessionOutcome(ctx context.Context, q dbExecQuerier, sess domain.AgentSession) error {
	_, err := q.ExecContext(ctx, `UPDATE agent_sessions SET status=?, provider_id=?, model=?, target_hash=?, updated_at=? WHERE id=?`,
		sess.Status, sess.ProviderID, sess.Model, sess.TargetHash, formatTime(time.Now().UTC()), sess.ID)
	return err
}

func (s *Store) RenameAgentSession(ctx context.Context, id, title string) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	// updated_at stays: a new name is not new work, and the list of conversations is in that order.
	_, err := s.db.ExecContext(ctx, `UPDATE agent_sessions SET title=? WHERE id=?`, title, id)
	return err
}

// DeleteAgentSession removes a conversation with its messages, runs and waiting messages. Its tasks and
// research runs stay, without it. The schema takes messages, queue and task links with the session.
func (s *Store) DeleteAgentSession(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		if _, err := c.ExecContext(ctx, `UPDATE research_runs SET session_id='' WHERE session_id=?`, id); err != nil {
			return err
		}
		if _, err := c.ExecContext(ctx, `DELETE FROM agent_runs WHERE session_id=? OR (context_kind='agent_session' AND context_ref=?)`, id, id); err != nil {
			return err
		}
		res, err := c.ExecContext(ctx, `DELETE FROM agent_sessions WHERE id=?`, id)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 {
			return domain.NewError(domain.ErrNotFound, "agent session not found")
		}
		return nil
	})
}

// RewindAgentSession removes a message and everything after it, with their runs, and returns what is left.
// Messages are in the order they were written, whatever their times say.
func (s *Store) RewindAgentSession(ctx context.Context, sessionID, messageID string) (removed []domain.AgentMessage, err error) {
	all, err := s.ListAgentMessages(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	at := slices.IndexFunc(all, func(m domain.AgentMessage) bool { return m.ID == messageID })
	if at < 0 {
		return nil, domain.NewError(domain.ErrNotFound, "message not found in this conversation")
	}
	removed = all[at:]
	status := "idle"
	for _, m := range all[:at] {
		if m.Role != "assistant" {
			continue
		}
		switch m.Status {
		case "cancelled":
			status = "cancelled"
		case "failed", "interrupted":
			status = "failed"
		default:
			status = "completed"
		}
	}
	err = s.withWriteTx(ctx, func(c *sql.Conn) error {
		for _, m := range removed {
			if m.RunID != "" {
				if _, err := c.ExecContext(ctx, `DELETE FROM agent_runs WHERE id=?`, m.RunID); err != nil {
					return err
				}
			}
			if _, err := c.ExecContext(ctx, `DELETE FROM agent_messages WHERE id=?`, m.ID); err != nil {
				return err
			}
		}
		// A turn that left no reply has no message that names its run; it is found by when it began.
		if _, err := c.ExecContext(ctx, `DELETE FROM agent_runs WHERE session_id=? AND julianday(created_at)>=julianday(?)
AND id NOT IN (SELECT run_id FROM agent_messages WHERE session_id=?)`, sessionID, fixedStamp(removed[0].CreatedAt), sessionID); err != nil {
			return err
		}
		_, err := c.ExecContext(ctx, `UPDATE agent_sessions SET status=?, updated_at=? WHERE id=?`, status, formatTime(time.Now().UTC()), sessionID)
		return err
	})
	return removed, err
}

func (s *Store) ListAgentMessages(ctx context.Context, sessionID string) ([]domain.AgentMessage, error) {
	rows, err := s.db.QueryContext(ctx, `
SELECT m.id,m.session_id,m.role,m.content_markdown,m.tool_name,m.status,m.duration_ms,m.provider_mode,m.agent_id,m.provider_id,m.model,m.proposals_json,m.run_id,m.created_at,COALESCE(r.tool_calls_json,'[]')
FROM agent_messages m
LEFT JOIN agent_runs r ON r.id = m.run_id AND m.run_id != ''
WHERE m.session_id=? ORDER BY m.rowid`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.AgentMessage{}
	for rows.Next() {
		var m domain.AgentMessage
		var propsRaw, callsRaw, cr string
		if err := rows.Scan(&m.ID, &m.SessionID, &m.Role, &m.ContentMarkdown, &m.ToolName, &m.Status, &m.DurationMS, &m.ProviderMode, &m.AgentID, &m.ProviderID, &m.Model, &propsRaw, &m.RunID, &cr, &callsRaw); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(propsRaw), &m.Proposals)
		if m.Proposals == nil {
			m.Proposals = []domain.AgentProposal{}
		}
		_ = json.Unmarshal([]byte(callsRaw), &m.ToolCalls)
		m.CreatedAt = parseTime(cr)
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *Store) AppendAgentMessage(ctx context.Context, m domain.AgentMessage) (domain.AgentMessage, error) {
	if err := s.requireWritable(); err != nil {
		return domain.AgentMessage{}, err
	}
	return insertAgentMessage(ctx, s.db, m)
}

func insertAgentMessage(ctx context.Context, q dbExecQuerier, m domain.AgentMessage) (domain.AgentMessage, error) {
	if m.ID == "" {
		m.ID = NewAgentMessageID()
	}
	if m.Status == "" {
		m.Status = "done"
	}
	if m.Proposals == nil {
		m.Proposals = []domain.AgentProposal{}
	}
	if m.CreatedAt.IsZero() {
		m.CreatedAt = time.Now().UTC()
	}
	propsJSON, _ := json.Marshal(m.Proposals)
	_, err := q.ExecContext(ctx, `
INSERT INTO agent_messages(id,session_id,role,content_markdown,tool_name,status,duration_ms,provider_mode,agent_id,provider_id,model,proposals_json,run_id,created_at)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		m.ID, m.SessionID, m.Role, m.ContentMarkdown, m.ToolName, m.Status, m.DurationMS, m.ProviderMode, m.AgentID, m.ProviderID, m.Model, string(propsJSON), m.RunID, formatTime(m.CreatedAt),
	)
	if err != nil {
		return domain.AgentMessage{}, err
	}
	_, err = q.ExecContext(ctx, `UPDATE agent_sessions SET updated_at=? WHERE id=?`, formatTime(time.Now().UTC()), m.SessionID)
	return m, err
}

func (s *Store) SyncAgentMessageProposalsByRun(ctx context.Context, runID string, proposals []domain.AgentProposal) error {
	if err := s.requireWritable(); err != nil || strings.TrimSpace(runID) == "" {
		return err
	}
	propsJSON, _ := json.Marshal(proposals)
	_, err := s.db.ExecContext(ctx, `UPDATE agent_messages SET proposals_json=? WHERE run_id=?`, string(propsJSON), runID)
	return err
}
