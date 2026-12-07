package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

type ProviderRecord struct {
	domain.AgentProvider
	CredentialRef string `json:"-"`
}

func (s *Store) Providers(ctx context.Context) ([]ProviderRecord, error) {
	rows, e := s.db.QueryContext(ctx, "SELECT id,name,kind,base_url,default_model,credential_ref,is_default,created_at,updated_at FROM agent_providers ORDER BY is_default DESC,id")
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []ProviderRecord{}
	for rows.Next() {
		var p ProviderRecord
		var c, u string
		if e := rows.Scan(&p.ID, &p.Name, &p.Kind, &p.BaseURL, &p.DefaultModel, &p.CredentialRef, &p.IsDefault, &c, &u); e != nil {
			return nil, e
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
			if _, e := c.ExecContext(ctx, "UPDATE agent_providers SET is_default=0 WHERE is_default=1"); e != nil {
				return e
			}
		}
		_, e := c.ExecContext(ctx, `INSERT INTO agent_providers(id,name,kind,base_url,default_model,credential_ref,is_default,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,base_url=excluded.base_url,default_model=excluded.default_model,credential_ref=excluded.credential_ref,is_default=excluded.is_default,updated_at=excluded.updated_at`, p.ID, p.Name, p.Kind, p.BaseURL, p.DefaultModel, p.CredentialRef, p.IsDefault, formatTime(p.CreatedAt), formatTime(p.UpdatedAt))
		return e
	})
}

func (s *Store) DeleteProvider(ctx context.Context, id string) error {
	if e := s.requireWritable(); e != nil {
		return e
	}
	_, e := s.db.ExecContext(ctx, "DELETE FROM agent_providers WHERE id=?", id)
	return e
}

func (s *Store) Profiles(ctx context.Context) ([]domain.AgentProfile, error) {
	rows, e := s.db.QueryContext(ctx, `SELECT id,slug,name,description,icon,accent_color,system_prompt,coalesce(provider_id,''),model,allowed_tools_json,builtin,enabled,created_at,updated_at FROM agent_profiles ORDER BY builtin DESC, created_at,id`)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []domain.AgentProfile{}
	for rows.Next() {
		var p domain.AgentProfile
		var tools, c, u string
		e := rows.Scan(&p.ID, &p.Slug, &p.Name, &p.Description, &p.Icon, &p.AccentColor, &p.SystemPrompt, &p.ProviderID, &p.Model, &tools, &p.Builtin, &p.Enabled, &c, &u)
		if e != nil {
			return nil, e
		}
		if e = json.Unmarshal([]byte(tools), &p.AllowedTools); e != nil {
			return nil, e
		}
		p.CreatedAt = parseTime(c)
		p.UpdatedAt = parseTime(u)
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) SaveProfile(ctx context.Context, p domain.AgentProfile) error {
	if e := s.requireWritable(); e != nil {
		return e
	}
	tools, e := json.Marshal(p.AllowedTools)
	if e != nil {
		return e
	}
	_, e = s.db.ExecContext(ctx, `INSERT INTO agent_profiles(id,slug,name,description,icon,accent_color,system_prompt,provider_id,model,allowed_tools_json,builtin,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug,name=excluded.name,description=excluded.description,icon=excluded.icon,accent_color=excluded.accent_color,system_prompt=excluded.system_prompt,provider_id=excluded.provider_id,model=excluded.model,allowed_tools_json=excluded.allowed_tools_json,enabled=excluded.enabled,updated_at=excluded.updated_at`, p.ID, p.Slug, p.Name, p.Description, p.Icon, p.AccentColor, p.SystemPrompt, nullIfEmpty(p.ProviderID), p.Model, string(tools), p.Builtin, p.Enabled, formatTime(p.CreatedAt), formatTime(p.UpdatedAt))
	if e != nil {
		return domain.WrapError(domain.ErrInvalidArgument, "invalid provider or duplicate profile slug", e)
	}
	return nil
}

func (s *Store) DeleteProfile(ctx context.Context, id string) error {
	if e := s.requireWritable(); e != nil {
		return e
	}
	_, e := s.db.ExecContext(ctx, "DELETE FROM agent_profiles WHERE id=? AND builtin=0", id)
	return e
}

func (s *Store) SaveRun(ctx context.Context, r domain.AgentRun) error {
	if e := s.requireWritable(); e != nil {
		return e
	}
	if e := domain.ValidatePublicData(r); e != nil {
		return e
	}
	calls, e := json.Marshal(r.ToolCalls)
	if e != nil {
		return e
	}
	props, e := json.Marshal(r.Proposals)
	if e != nil {
		return e
	}
	_, e = s.db.ExecContext(ctx, `INSERT INTO agent_runs(id,agent_id,context_kind,context_ref,prompt,mode,status,response_markdown,tool_calls_json,proposals_json,applied_count,duration_ms,created_at,completed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, r.ID, r.AgentID, r.ContextKind, r.ContextRef, r.Prompt, r.Mode, r.Status, r.ResponseMarkdown, string(calls), string(props), r.AppliedCount, r.DurationMS, formatTime(r.CreatedAt), formatTime(r.CompletedAt))
	return e
}

func (s *Store) Runs(ctx context.Context, agent, id string, limit int) ([]domain.AgentRun, error) {
	rows, e := s.db.QueryContext(ctx, `SELECT id,agent_id,context_kind,context_ref,prompt,mode,status,response_markdown,tool_calls_json,proposals_json,applied_count,duration_ms,created_at,completed_at FROM agent_runs WHERE (?='' OR agent_id=?) AND (?='' OR id=?) ORDER BY created_at DESC LIMIT ?`, agent, agent, id, id, limit)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []domain.AgentRun{}
	for rows.Next() {
		var r domain.AgentRun
		var calls, props, c, u string
		e = rows.Scan(&r.ID, &r.AgentID, &r.ContextKind, &r.ContextRef, &r.Prompt, &r.Mode, &r.Status, &r.ResponseMarkdown, &calls, &props, &r.AppliedCount, &r.DurationMS, &c, &u)
		if e != nil {
			return nil, e
		}
		if e = json.Unmarshal([]byte(calls), &r.ToolCalls); e != nil {
			return nil, e
		}
		if e = json.Unmarshal([]byte(props), &r.Proposals); e != nil {
			return nil, e
		}
		r.CreatedAt = parseTime(c)
		r.CompletedAt = parseTime(u)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) ApproveDramaProposal(ctx context.Context, r *domain.AgentRun, i int) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		p := r.Proposals[i]
		project, _ := p.PatchPayload["project_id"].(string)
		item, _ := p.PatchPayload["item_id"].(string)
		now := formatTime(time.Now())
		if strings.TrimSpace(project) == "" || item == "" {
			return domain.NewError(domain.ErrInvalidArgument, "missing proposal target")
		}
		result, e := c.ExecContext(ctx, "UPDATE drama_stage_items SET compiled_output=?,updated_at=? WHERE project_id=? AND id=? AND compiled_output=?", p.AfterText, now, project, item, p.BeforeText)
		if e != nil {
			return e
		}
		if n, _ := result.RowsAffected(); n != 1 {
			return domain.NewError(domain.ErrRevisionConflict, "the drama item has changed")
		}
		if _, e = c.ExecContext(ctx, "UPDATE drama_projects SET revision=revision+1,updated_at=? WHERE id=?", now, project); e != nil {
			return e
		}
		return markProposal(ctx, c, r, i)
	})
}

func markProposal(ctx context.Context, c dbExecQuerier, r *domain.AgentRun, i int) error {
	r.Proposals[i].Applied = true
	b, e := json.Marshal(r.Proposals)
	if e != nil {
		return e
	}
	res, e := c.ExecContext(ctx, "UPDATE agent_runs SET proposals_json=?,applied_count=applied_count+1 WHERE id=? AND applied_count=?", string(b), r.ID, r.AppliedCount)
	if e != nil {
		return e
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return domain.NewError(domain.ErrRevisionConflict, "proposal state changed")
	}
	r.AppliedCount++
	return nil
}

func (s *Store) MarkProposal(ctx context.Context, r *domain.AgentRun, i int) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error { return markProposal(ctx, c, r, i) })
}

func (s *Store) ApproveDemoProposal(ctx context.Context, r *domain.AgentRun, i int) error {
	p := r.Proposals[i]
	b, e := json.Marshal(p.PatchPayload)
	if e != nil {
		return e
	}
	var d domain.TemplateDemo
	if e = json.Unmarshal(b, &d); e != nil {
		return e
	}
	if e = ValidateDemo(d); e != nil {
		return e
	}
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		for _, id := range []string{d.MediaAssetID, d.PosterAssetID, d.CompareAssetID} {
			if id != "" {
				var found int
				if e := c.QueryRowContext(ctx, "SELECT COUNT(*) FROM assets WHERE id=? AND deleted_at IS NULL", id).Scan(&found); e != nil {
					return e
				}
				if found != 1 {
					return domain.NewError(domain.ErrNotFound, "demo asset unavailable")
				}
			}
		}
		d.ID = "demo_" + NewULID()
		d.CreatedAt = time.Now().UTC()
		d.UpdatedAt = d.CreatedAt
		vars, e := json.Marshal(d.VariablesJSON)
		if e != nil {
			return e
		}
		if _, e = insertDemo(ctx, c, d, string(vars)); e != nil {
			return e
		}
		return markProposal(ctx, c, r, i)
	})
}
