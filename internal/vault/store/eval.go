package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evalgate"
)

type EvalInput struct {
	Action   string `json:"action"`
	Target   string `json:"target_id"`
	After    string `json:"after_text"`
	Revision int64  `json:"revision,omitempty"`
}

func invalidEval() error { return domain.NewError(domain.ErrInvalidArgument, "invalid review request") }
func staleEval() error {
	return domain.NewError(domain.ErrRevisionConflict, "review or target changed; refresh before continuing")
}

func writableAgent(ctx context.Context, q dbExecQuerier) error {
	var mode string
	if err := q.QueryRowContext(ctx, "SELECT sandbox_mode FROM acp_agents WHERE slug='weft-byok' AND enabled=1").Scan(&mode); err != nil || (mode != "confirm_all" && mode != "workspace_write") {
		return domain.NewError(domain.ErrPathDenied, "agent cannot write")
	}
	return nil
}

func evalTarget(ctx context.Context, q dbExecQuerier, action, id string) (title, text, version, scope string, final bool, err error) {
	switch action {
	case "inspect", "patch_doc", "rewrite_chapter":
		scope = "docs"
		var stage string
		err = q.QueryRowContext(ctx, "SELECT title,markdown_doc,revision,stage FROM creator_projects WHERE id=?", id).Scan(&title, &text, &version, &stage)
		final = stage != "building" && stage != "idea"
	case "asset_summary":
		scope = "library"
		var sensitivity, rights string
		err = q.QueryRowContext(ctx, "SELECT title,coalesce(summary,''),revision,sensitivity,rights FROM assets WHERE id=? AND deleted_at IS NULL", id).Scan(&title, &text, &version, &sensitivity, &rights)
		final = sensitivity != "normal" || rights == "user-private"
	case "canvas_note":
		scope = "canvas"
		err = q.QueryRowContext(ctx, "SELECT title,body_md,updated_at FROM canvas_nodes WHERE id=? AND kind='note'", id).Scan(&title, &text, &version)
	default:
		err = invalidEval()
	}
	if errors.Is(err, sql.ErrNoRows) {
		err = domain.NewError(domain.ErrNotFound, "review target not found")
	}
	return
}

var reviewLink = regexp.MustCompile(`(?i)weft://(asset|project|topic|task)/([a-z0-9_-]*)`)

// Check references against the same snapshot that may receive the auto-edit.
func checkReviewText(ctx context.Context, q *sql.Conn, text string) (string, error) {
	seen := map[string]bool{}
	fenced := false
	previous := 0
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "```") {
			fenced = !fenced
			continue
		}
		if fenced {
			continue
		}
		depth := len(line) - len(strings.TrimLeft(line, "#"))
		if depth > 0 && (depth == len(line) || line[depth] == ' ') {
			if depth > 6 || depth == len(line) || previous > 0 && depth > previous+1 {
				return "Markdown 标题层级异常", nil
			}
			previous = depth
		}
		for _, m := range reviewLink.FindAllStringSubmatch(line, -1) {
			if seen[m[0]] {
				continue
			}
			seen[m[0]] = true
			if len(seen) > 512 {
				return "引用过多，请人工核对", nil
			}
			table := map[string]string{"asset": "assets", "project": "creator_projects", "topic": "topics", "task": "creator_tasks"}[strings.ToLower(m[1])]
			query := "SELECT 1 FROM " + table + " WHERE id=?"
			if table == "assets" {
				query += " AND deleted_at IS NULL"
			}
			var found int
			err := q.QueryRowContext(ctx, query, m[2]).Scan(&found)
			if errors.Is(err, sql.ErrNoRows) {
				return "存在失效的 weft:// 引用", nil
			}
			if err != nil {
				return "", err
			}
		}
	}
	return "", nil
}

func (s *Store) StartEval(ctx context.Context, in EvalInput) (evalgate.ApprovalCard, error) {
	var c evalgate.ApprovalCard
	err := s.withWriteTx(ctx, func(q *sql.Conn) error {
		title, before, ver, scope, final, err := evalTarget(ctx, q, in.Action, in.Target)
		if err != nil {
			return err
		}
		if in.Action == "inspect" {
			in.After = before
		} else {
			if err = writableAgent(ctx, q); err != nil {
				return err
			}
			if before == in.After || strings.TrimSpace(in.After) == "" {
				return invalidEval()
			}
			if in.Revision != 0 && ver != strconv.FormatInt(in.Revision, 10) {
				return staleEval()
			}
		}
		if !safeReviewText(title + " " + before + " " + in.After + " " + in.Target) {
			return invalidEval()
		}
		avoid, err := avoidRules(ctx, q, scope)
		if err != nil {
			return err
		}
		id := "ev_" + NewULID()
		c = evalgate.ApprovalCard{ID: id, RunID: id, UnitID: in.Target, Action: in.Action, Title: title, CreatedAt: formatTime(time.Now().UTC()), Preview: &evalgate.ApprovalPreview{Kind: "text", BeforeText: before, AfterText: in.After}, BlastRadius: evalgate.BlastRadius{Scope: scope, FilesAffected: 1, Targets: []string{in.Target}, Reversible: true}}
		policy := evalgate.DefaultPolicy()
		if final && in.Action != "inspect" {
			policy.L2Actions = append(policy.L2Actions, in.Action)
		}
		evalgate.Engine{Policy: policy}.Fast(&c, avoid)
		if c.Judge.FastPassed {
			reason, err := checkReviewText(ctx, q, c.Preview.AfterText)
			if err != nil {
				return err
			}
			if reason != "" {
				c.Judge.FastPassed = false
				c.Judge.Reason = reason
				if c.Tier != evalgate.TierL0 {
					c.Tier = evalgate.TierL2
					c.RiskTier = c.Tier
				}
			}
		}
		if in.Action != "inspect" && c.Preview.AfterText == before {
			return invalidEval()
		}
		return saveEvaluation(ctx, q, &c, ver)
	})
	return c, err
}

func saveEvaluation(ctx context.Context, q *sql.Conn, c *evalgate.ApprovalCard, ver string) error {
	c.Status = "pending"
	if c.Tier == evalgate.TierL0 {
		c.Status = "completed"
	}
	if _, err := q.ExecContext(ctx, "INSERT INTO eval_runs VALUES(?,?,?)", c.ID, marshalJSONString(c, "{}"), ver); err != nil {
		return err
	}
	if c.Tier == evalgate.TierL1 {
		return applyEval(ctx, q, c, ver, false)
	}
	return nil
}

func saveCard(ctx context.Context, q *sql.Conn, c *evalgate.ApprovalCard, ver string) error {
	_, err := q.ExecContext(ctx, "UPDATE eval_runs SET card=?,version=? WHERE id=?", marshalJSONString(c, "{}"), ver, c.ID)
	return err
}

func applyEval(ctx context.Context, q *sql.Conn, c *evalgate.ApprovalCard, ver string, undo bool) error {
	now := time.Now().UTC()
	stamp := formatTime(now)
	text := c.Preview.AfterText
	if !undo {
		if err := writableAgent(ctx, q); err != nil {
			return err
		}
	}
	if c.Action != "inbox_draft" {
		_, _, current, _, _, err := evalTarget(ctx, q, c.Action, c.UnitID)
		if err != nil {
			return err
		}
		if current != ver {
			return staleEval()
		}
	}
	if undo {
		var payload string
		if err := q.QueryRowContext(ctx, "SELECT before_payload_json FROM eval_snapshots WHERE id=? AND rolled_back_at IS NULL", c.SnapshotID).Scan(&payload); err != nil {
			return staleEval()
		}
		if err := json.Unmarshal([]byte(payload), &text); err != nil {
			return err
		}
		if _, err := q.ExecContext(ctx, "UPDATE eval_snapshots SET rolled_back_at=? WHERE id=?", stamp, c.SnapshotID); err != nil {
			return err
		}
		c.Status = "rolled_back"
		c.CanRollback = false
	} else {
		c.SnapshotID = "snap_" + NewULID()
		if _, err := q.ExecContext(ctx, "INSERT INTO eval_snapshots VALUES(?,?,?,?,NULL)", c.SnapshotID, c.ID, marshalJSONString(c.Preview.BeforeText, "null"), stamp); err != nil {
			return err
		}
		c.Status = "applied"
		c.CanRollback = true
	}
	var err error
	switch c.Action {
	case "patch_doc", "rewrite_chapter":
		p, e := loadProject(ctx, q, c.UnitID, false)
		if e != nil {
			return e
		}
		e = insertProjectRevisionTx(ctx, q, domain.ProjectRevision{ID: "rev_" + NewULID(), ProjectID: p.ID, Title: p.Title, Summary: p.Summary, MarkdownDoc: p.MarkdownDoc, Actor: "agent", Reason: c.ID, CharCount: utf8.RuneCountInString(p.MarkdownDoc), CreatedAt: stamp})
		if e != nil {
			return e
		}
		_, err = applyProjectPatchTx(ctx, q, p, ProjectPatch{MarkdownDoc: &text})
	case "asset_summary":
		err = execOne(ctx, q, "UPDATE assets SET summary=? WHERE id=? AND deleted_at IS NULL", text, c.UnitID)
		if err == nil {
			err = refreshAssetRevisionAndFTS(ctx, q, c.UnitID, stamp)
		}
	case "canvas_note":
		_, err = q.ExecContext(ctx, "UPDATE canvas_nodes SET body_md=?,updated_at=? WHERE id=?", text, stamp, c.UnitID)
	case "inbox_draft":
		if undo {
			res, e := q.ExecContext(ctx, "DELETE FROM distill_inbox WHERE id=? AND status='pending'", c.UnitID)
			if e != nil {
				return e
			}
			if n, _ := res.RowsAffected(); n != 1 {
				return staleEval()
			}
		} else {
			err = insertSuggestion(ctx, q, c)
		}
		if err != nil {
			return err
		}
		return saveCard(ctx, q, c, ver)
	default:
		return invalidEval()
	}
	if err != nil {
		return err
	}
	_, _, ver, _, _, err = evalTarget(ctx, q, c.Action, c.UnitID)
	if err != nil {
		return err
	}
	return saveCard(ctx, q, c, ver)
}

func (s *Store) DecideEval(ctx context.Context, id, action, preference, kind, scope string) (evalgate.ApprovalCard, error) {
	var c evalgate.ApprovalCard
	err := s.withWriteTx(ctx, func(q *sql.Conn) error {
		var data, ver string
		query := "SELECT card,version FROM eval_runs WHERE id=?"
		if action == "rollback" {
			query = "SELECT card,version FROM eval_runs WHERE id=(SELECT run_id FROM eval_snapshots WHERE id=?)"
		}
		if err := q.QueryRowContext(ctx, query, id).Scan(&data, &ver); err != nil {
			return domain.NewError(domain.ErrNotFound, "review not found")
		}
		if err := json.Unmarshal([]byte(data), &c); err != nil {
			return err
		}
		if c.Judge != nil && c.Judge.SlowStatus == "running" {
			c.Judge.SlowStatus = "cancelled"
		}
		c.DecidedAt = formatTime(time.Now().UTC())
		if preference = strings.TrimSpace(preference); preference != "" && (action == "reject" || action == "rollback") {
			if kind == "" {
				kind = "avoid"
			}
			if scope == "" {
				scope = c.BlastRadius.Scope
			}
			if !domain.TasteRuleKind(kind).Valid() || !safeReviewText(preference) {
				return invalidEval()
			}
			_, err := q.ExecContext(ctx, "INSERT INTO taste_rules(id,kind,scope,title,rule_text,rationale,evidence_refs_json,confidence,enabled,private_only,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,1,1,?,?)", "tst_"+NewULID(), kind, scope, preference, preference, c.Title, marshalJSONString([]string{c.ID}, "[]"), c.DecidedAt, c.DecidedAt)
			if err != nil {
				return err
			}
		}
		if action == "rollback" && c.CanRollback {
			return applyEval(ctx, q, &c, ver, true)
		}
		if c.Status != "pending" {
			return staleEval()
		}
		switch action {
		case "approve":
			return applyEval(ctx, q, &c, ver, false)
		case "reject":
			c.Status = "rejected"
			return saveCard(ctx, q, &c, ver)
		}
		return invalidEval()
	})
	return c, err
}

func (s *Store) EvalRuns(ctx context.Context, id, status string, snapshots bool) ([]evalgate.ApprovalCard, error) {
	return s.TargetReviews(ctx, id, status, snapshots, "")
}

func (s *Store) TargetReviews(ctx context.Context, id, status string, snapshots bool, target string) ([]evalgate.ApprovalCard, error) {
	query := "SELECT card FROM eval_runs WHERE 1=1"
	var args []any
	if id != "" {
		query += " AND id=?"
		args = append(args, id)
	}
	if status != "" {
		query += " AND json_extract(card,'$.status')=?"
		args = append(args, status)
	}
	if snapshots {
		query += " AND json_extract(card,'$.snapshot_id') IS NOT NULL"
	}
	if target != "" {
		query += " AND json_extract(card,'$.unit_id')=?"
		args = append(args, target)
	}
	rows, err := s.db.QueryContext(ctx, query+" ORDER BY rowid DESC", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []evalgate.ApprovalCard{}
	for rows.Next() {
		var data string
		var c evalgate.ApprovalCard
		if err := rows.Scan(&data); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(data), &c); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) EvalSummary(ctx context.Context) (map[string]any, error) {
	var total, pending, applied int
	var latest string
	err := s.db.QueryRowContext(ctx, `SELECT count(*),(SELECT count(*) FROM eval_runs WHERE json_extract(card,'$.status')='pending'),(SELECT count(*) FROM eval_runs WHERE json_extract(card,'$.status')='applied'),coalesce((SELECT id FROM eval_runs ORDER BY rowid DESC LIMIT 1),'') FROM eval_runs`).Scan(&total, &pending, &applied, &latest)
	return map[string]any{"total": total, "pending": pending, "applied": applied, "latest": latest}, err
}

func avoidRules(ctx context.Context, q dbExecQuerier, scope string) ([]string, error) {
	rows, err := q.QueryContext(ctx, "SELECT rule_text FROM taste_rules WHERE enabled=1 AND kind='avoid' AND scope IN ('global',?)", scope)
	if err != nil {
		return nil, err
	}
	var avoid []string
	for rows.Next() {
		var word string
		if err = rows.Scan(&word); err != nil {
			rows.Close()
			return nil, err
		}
		avoid = append(avoid, strings.TrimSpace(word))
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, err
	}
	return avoid, nil
}

// SaveJudge only changes the judge of a still-pending card. A late model
// answer can never reopen a decision or invalidate its revision check.
func (s *Store) SaveJudge(ctx context.Context, id string, report evalgate.JudgeReport) error {
	res, err := s.db.ExecContext(ctx, `UPDATE eval_runs SET card=json_set(card,'$.judge',json(?)) WHERE id=? AND json_extract(card,'$.status')='pending'`, marshalJSONString(report, "{}"), id)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err == nil && n == 0 {
		return staleEval()
	}
	return err
}

func safeReviewText(text string) bool {
	return !strings.Contains(strings.ToLower(text), "file://") && !absPathHintRe.MatchString(strings.NewReplacer("\"", " ", "`", " ", "=", " ", "\n", " ", "\\n", " ").Replace(text))
}
