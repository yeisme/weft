package store

import (
	"context"
	"database/sql"
	"encoding/json"

	"github.com/yeisme/weft/internal/domain"
)

type ProviderRecord struct {
	domain.AgentProvider
	CredentialRef string `json:"-"`
}

func (s *Store) Providers(ctx context.Context) ([]ProviderRecord, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT id,name,kind,base_url,default_model,credential_ref,is_default,created_at,updated_at FROM agent_providers ORDER BY is_default DESC,id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ProviderRecord{}
	for rows.Next() {
		var p ProviderRecord
		var c, u string
		if err := rows.Scan(&p.ID, &p.Name, &p.Kind, &p.BaseURL, &p.DefaultModel, &p.CredentialRef, &p.IsDefault, &c, &u); err != nil {
			return nil, err
		}
		p.CreatedAt = parseTime(c)
		p.UpdatedAt = parseTime(u)
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) SaveProvider(ctx context.Context, p ProviderRecord) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		if p.IsDefault {
			if _, err := c.ExecContext(ctx, "UPDATE agent_providers SET is_default=0 WHERE is_default=1"); err != nil {
				return err
			}
		}
		_, err := c.ExecContext(ctx, `INSERT INTO agent_providers(id,name,kind,base_url,default_model,credential_ref,is_default,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,base_url=excluded.base_url,default_model=excluded.default_model,credential_ref=excluded.credential_ref,is_default=excluded.is_default,updated_at=excluded.updated_at`,
			p.ID, p.Name, p.Kind, p.BaseURL, p.DefaultModel, p.CredentialRef, p.IsDefault, formatTime(p.CreatedAt), formatTime(p.UpdatedAt))
		return err
	})
}

func (s *Store) DeleteProvider(ctx context.Context, id string) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, "DELETE FROM agent_providers WHERE id=?", id)
	return err
}

func (s *Store) Profiles(ctx context.Context) ([]domain.AgentProfile, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id,slug,name,description,icon,accent_color,system_prompt,coalesce(provider_id,''),model,allowed_tools_json,builtin,enabled,created_at,updated_at FROM agent_profiles ORDER BY builtin DESC, created_at, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.AgentProfile{}
	for rows.Next() {
		var p domain.AgentProfile
		var tools, c, u string
		if err := rows.Scan(&p.ID, &p.Slug, &p.Name, &p.Description, &p.Icon, &p.AccentColor, &p.SystemPrompt, &p.ProviderID, &p.Model, &tools, &p.Builtin, &p.Enabled, &c, &u); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(tools), &p.AllowedTools)
		if p.AllowedTools == nil {
			p.AllowedTools = []string{}
		}
		p.CreatedAt = parseTime(c)
		p.UpdatedAt = parseTime(u)
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) SaveProfile(ctx context.Context, p domain.AgentProfile) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	tools, err := json.Marshal(p.AllowedTools)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO agent_profiles(id,slug,name,description,icon,accent_color,system_prompt,provider_id,model,allowed_tools_json,builtin,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug,name=excluded.name,description=excluded.description,icon=excluded.icon,accent_color=excluded.accent_color,system_prompt=excluded.system_prompt,provider_id=excluded.provider_id,model=excluded.model,allowed_tools_json=excluded.allowed_tools_json,enabled=excluded.enabled,updated_at=excluded.updated_at`,
		p.ID, p.Slug, p.Name, p.Description, p.Icon, p.AccentColor, p.SystemPrompt, nullIfEmpty(p.ProviderID), p.Model, string(tools), p.Builtin, p.Enabled, formatTime(p.CreatedAt), formatTime(p.UpdatedAt))
	if err != nil {
		return domain.WrapError(domain.ErrInvalidArgument, "invalid provider or duplicate skill slug", err)
	}
	return nil
}

func (s *Store) DeleteProfile(ctx context.Context, id string) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, "DELETE FROM agent_profiles WHERE id=? AND builtin=0", id)
	return err
}

// SaveRun writes a run that somebody has already seen the end of, or writes it again. What the person has
// decided since, an applied proposal or a read mark, stays.
func (s *Store) SaveRun(ctx context.Context, r domain.AgentRun) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	if err := domain.ValidatePublicData(r); err != nil {
		return err
	}
	calls, err := json.Marshal(r.ToolCalls)
	if err != nil {
		return err
	}
	props, err := json.Marshal(r.Proposals)
	if err != nil {
		return err
	}
	read := ""
	if r.ContextKind != "agent_session" {
		read = formatTime(r.CompletedAt)
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO agent_runs(id,agent_id,context_kind,context_ref,prompt,mode,status,response_markdown,tool_calls_json,proposals_json,applied_count,duration_ms,created_at,completed_at,read_at)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(id) DO UPDATE SET agent_id=excluded.agent_id,context_kind=excluded.context_kind,context_ref=excluded.context_ref,
prompt=excluded.prompt,mode=excluded.mode,status=excluded.status,response_markdown=excluded.response_markdown,
tool_calls_json=excluded.tool_calls_json,duration_ms=excluded.duration_ms,completed_at=excluded.completed_at,
proposals_json=CASE WHEN agent_runs.applied_count>0 THEN agent_runs.proposals_json ELSE excluded.proposals_json END`,
		r.ID, r.AgentID, r.ContextKind, r.ContextRef, r.Prompt, r.Mode, r.Status, r.ResponseMarkdown, string(calls), string(props), r.AppliedCount, r.DurationMS, formatTime(r.CreatedAt), formatTime(r.CompletedAt), read)
	return err
}

// listedRuns leaves out what the run list never held: chat turns that still run, did not end well, or have
// nothing to look at or decide.
const listedRuns = `(context_kind<>'agent_session' OR (status='ok' AND (tool_calls_json NOT IN ('','null','[]') OR proposals_json NOT IN ('','null','[]'))))`

// Runs lists runs, newest first. Asked for one run by its id, it gives that one whatever it is.
func (s *Store) Runs(ctx context.Context, skillID, id string, limit int) ([]domain.AgentRun, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := s.db.QueryContext(ctx, `SELECT id,agent_id,context_kind,context_ref,prompt,mode,status,response_markdown,tool_calls_json,proposals_json,applied_count,duration_ms,created_at,completed_at FROM agent_runs WHERE (?='' OR agent_id=?) AND (id=? OR (?='' AND `+listedRuns+`)) ORDER BY created_at DESC LIMIT ?`,
		skillID, skillID, id, id, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.AgentRun{}
	for rows.Next() {
		var r domain.AgentRun
		var calls, props, c, u string
		if err := rows.Scan(&r.ID, &r.AgentID, &r.ContextKind, &r.ContextRef, &r.Prompt, &r.Mode, &r.Status, &r.ResponseMarkdown, &calls, &props, &r.AppliedCount, &r.DurationMS, &c, &u); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(calls), &r.ToolCalls)
		_ = json.Unmarshal([]byte(props), &r.Proposals)
		r.CreatedAt = parseTime(c)
		r.CompletedAt = parseTime(u)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) MarkProposal(ctx context.Context, r *domain.AgentRun, idx int) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		if idx < 0 || idx >= len(r.Proposals) {
			return domain.NewError(domain.ErrNotFound, "proposal not found")
		}
		r.Proposals[idx].Applied = true
		b, err := json.Marshal(r.Proposals)
		if err != nil {
			return err
		}
		res, err := c.ExecContext(ctx, "UPDATE agent_runs SET proposals_json=?,applied_count=applied_count+1 WHERE id=? AND applied_count=?", string(b), r.ID, r.AppliedCount)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return domain.NewError(domain.ErrRevisionConflict, "proposal state changed")
		}
		r.AppliedCount++
		return nil
	})
}
