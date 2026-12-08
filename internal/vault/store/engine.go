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

const automationRuleCols = `id,slug,name,description,trigger_event,filter_query,action_kind,action_config_json,source_file,enabled,builtin,run_count,last_run_at,created_at,updated_at`

func scanAutomationRule(sc rowScanner) (domain.AutomationRule, error) {
	var r domain.AutomationRule
	var kind, cfgRaw, cr, up string
	var enabled, builtin int
	if err := sc.Scan(
		&r.ID, &r.Slug, &r.Name, &r.Description, &r.TriggerEvent, &r.FilterQuery,
		&kind, &cfgRaw, &r.SourceFile, &enabled, &builtin, &r.RunCount, &r.LastRunAt, &cr, &up,
	); err != nil {
		return domain.AutomationRule{}, err
	}
	r.ActionKind = domain.AutomationRuleActionKind(kind)
	r.Enabled = enabled != 0
	r.Builtin = builtin != 0
	_ = json.Unmarshal([]byte(cfgRaw), &r.ActionConfig)
	if r.ActionConfig == nil {
		r.ActionConfig = map[string]any{}
	}
	r.CreatedAt = parseTime(cr)
	r.UpdatedAt = parseTime(up)
	return r, nil
}

func (s *Store) ListAutomationRules(ctx context.Context) ([]domain.AutomationRule, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+automationRuleCols+` FROM automation_rules ORDER BY builtin DESC, created_at ASC, id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.AutomationRule{}
	for rows.Next() {
		r, err := scanAutomationRule(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) GetAutomationRule(ctx context.Context, idOrSlug string) (domain.AutomationRule, error) {
	key := strings.TrimSpace(idOrSlug)
	if key == "" {
		return domain.AutomationRule{}, domain.NewError(domain.ErrInvalidArgument, "rule id or slug is required")
	}
	r, err := scanAutomationRule(s.db.QueryRowContext(ctx, `SELECT `+automationRuleCols+` FROM automation_rules WHERE id=? OR slug=?`, key, key))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.AutomationRule{}, domain.NewError(domain.ErrNotFound, "automation rule not found")
	}
	return r, err
}

func (s *Store) SaveAutomationRule(ctx context.Context, r domain.AutomationRule) (domain.AutomationRule, error) {
	if err := s.requireWritable(); err != nil {
		return domain.AutomationRule{}, err
	}
	r.Name = strings.TrimSpace(r.Name)
	r.Slug = strings.TrimSpace(r.Slug)
	if r.Slug == "" {
		r.Slug = slugifyProjectTitle(r.Name)
	}
	if !domain.ValidSlug(r.Slug) || r.Name == "" {
		return domain.AutomationRule{}, domain.NewError(domain.ErrInvalidArgument, "valid rule slug and name are required")
	}
	r.TriggerEvent = strings.TrimSpace(r.TriggerEvent)
	if r.TriggerEvent == "" {
		return domain.AutomationRule{}, domain.NewError(domain.ErrInvalidArgument, "trigger_event is required")
	}
	if !r.ActionKind.Valid() {
		return domain.AutomationRule{}, domain.NewError(domain.ErrInvalidArgument, "invalid action_kind")
	}
	if r.ActionConfig == nil {
		r.ActionConfig = map[string]any{}
	}
	now := time.Now().UTC()
	if r.ID == "" {
		r.ID = NewRuleID()
	}
	if r.CreatedAt.IsZero() {
		r.CreatedAt = now
	}
	r.UpdatedAt = now
	cfgJSON, _ := json.Marshal(r.ActionConfig)
	enabledInt, builtinInt := 0, 0
	if r.Enabled {
		enabledInt = 1
	}
	if r.Builtin {
		builtinInt = 1
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO automation_rules(
  id,slug,name,description,trigger_event,filter_query,action_kind,action_config_json,
  source_file,enabled,builtin,run_count,last_run_at,created_at,updated_at
) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(slug) DO UPDATE SET
  name=excluded.name,description=excluded.description,trigger_event=excluded.trigger_event,
  filter_query=excluded.filter_query,action_kind=excluded.action_kind,
  action_config_json=excluded.action_config_json,source_file=excluded.source_file,
  enabled=excluded.enabled,updated_at=excluded.updated_at`,
			r.ID, r.Slug, r.Name, r.Description, r.TriggerEvent, r.FilterQuery,
			string(r.ActionKind), string(cfgJSON), r.SourceFile, enabledInt, builtinInt,
			r.RunCount, r.LastRunAt, formatTime(r.CreatedAt), formatTime(r.UpdatedAt),
		)
		if err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "invalid automation rule", err)
		}
		var saved domain.AutomationRule
		saved, err = scanAutomationRule(conn.QueryRowContext(ctx, `SELECT `+automationRuleCols+` FROM automation_rules WHERE slug=?`, r.Slug))
		if err == nil {
			r = saved
		}
		return err
	})
	return r, err
}

func (s *Store) DeleteAutomationRule(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var builtin int
		err := conn.QueryRowContext(ctx, `SELECT builtin FROM automation_rules WHERE id=?`, id).Scan(&builtin)
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "automation rule not found")
		}
		if err != nil {
			return err
		}
		if builtin != 0 {
			return domain.NewError(domain.ErrInvalidArgument, "built-in automation rule cannot be deleted")
		}
		_, err = conn.ExecContext(ctx, `DELETE FROM automation_rules WHERE id=? AND builtin=0`, id)
		return err
	})
}

func (s *Store) RecordAutomationRun(ctx context.Context, run domain.AutomationRun) (domain.AutomationRun, error) {
	if err := s.requireWritable(); err != nil {
		return domain.AutomationRun{}, err
	}
	if run.ID == "" {
		run.ID = NewRuleRunID()
	}
	if run.CreatedAt.IsZero() {
		run.CreatedAt = time.Now().UTC()
	}
	if run.Status == "" {
		run.Status = "ok"
	}
	nowStr := formatTime(run.CreatedAt)
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if _, err := conn.ExecContext(ctx, `
INSERT INTO automation_runs(id,rule_id,rule_name,trigger_event,trigger_ref,status,summary,duration_ms,created_at)
VALUES(?,?,?,?,?,?,?,?,?)`,
			run.ID, run.RuleID, run.RuleName, run.TriggerEvent, run.TriggerRef, run.Status, run.Summary, run.DurationMS, nowStr,
		); err != nil {
			return err
		}
		_, _ = conn.ExecContext(ctx, `UPDATE automation_rules SET run_count=run_count+1, last_run_at=?, updated_at=? WHERE id=?`, nowStr, nowStr, run.RuleID)
		return nil
	})
	return run, err
}

func (s *Store) ListAutomationRuns(ctx context.Context, ruleID string, limit int) ([]domain.AutomationRun, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.db.QueryContext(ctx, `
SELECT id,rule_id,rule_name,trigger_event,trigger_ref,status,summary,duration_ms,created_at
FROM automation_runs WHERE (?='' OR rule_id=?) ORDER BY created_at DESC, id DESC LIMIT ?`,
		strings.TrimSpace(ruleID), strings.TrimSpace(ruleID), limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.AutomationRun{}
	for rows.Next() {
		var r domain.AutomationRun
		var cr string
		if err := rows.Scan(&r.ID, &r.RuleID, &r.RuleName, &r.TriggerEvent, &r.TriggerRef, &r.Status, &r.Summary, &r.DurationMS, &cr); err != nil {
			return nil, err
		}
		r.CreatedAt = parseTime(cr)
		out = append(out, r)
	}
	return out, rows.Err()
}
