package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math/bits"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evalgate"
)

func (s *Store) WatchSkills(ctx context.Context) ([]domain.WatchSkillBinding, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT data,last_run FROM watch_skills ORDER BY id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.WatchSkillBinding{}
	for rows.Next() {
		var data string
		var last int64
		var b domain.WatchSkillBinding
		if err = rows.Scan(&data, &last); err != nil {
			return nil, err
		}
		if err = json.Unmarshal([]byte(data), &b); err != nil {
			return nil, err
		}
		b.LastRun = last
		out = append(out, b)
	}
	return out, rows.Err()
}

func (s *Store) SaveWatchSkill(ctx context.Context, b domain.WatchSkillBinding) (domain.WatchSkillBinding, error) {
	skill := map[string]string{"folder_ingest": "curate-incoming-batch", "research_digest": "digest-to-pattern", "schedule_curation": "vault-hygiene-audit"}[b.Trigger]
	if skill == "" || b.Skill != "" && b.Skill != skill || absPathHintRe.MatchString(b.Ref) {
		return b, invalidEval()
	}
	b.Skill = skill
	if b.Delivery == "" {
		b.Delivery = "inbox_suggestion"
	}
	if b.Delivery != "inbox_suggestion" && b.Delivery != "l1_auto_draft" && b.Delivery != "l2_approval" {
		return b, invalidEval()
	}
	if b.Trigger == "schedule_curation" && b.Ref != "weekly" && b.Ref != "daily" {
		return b, invalidEval()
	}
	if b.Limit <= 0 {
		b.Limit = 12
	}
	if b.Debounce <= 0 {
		b.Debounce = 10
	}
	if b.ID == "" {
		b.ID = "ws_" + NewULID()
		_, err := s.db.ExecContext(ctx, "INSERT INTO watch_skills(id,data) VALUES(?,?)", b.ID, marshalJSONString(b, "{}"))
		return b, err
	}
	_, err := s.db.ExecContext(ctx, "UPDATE watch_skills SET data=? WHERE id=?", marshalJSONString(b, "{}"), b.ID)
	return b, err
}

func (s *Store) DeleteWatchSkill(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM watch_skills WHERE id=?", id)
	return err
}

func (s *Store) PreviewSkill(ctx context.Context, b domain.WatchSkillBinding, ids []string) (evalgate.ApprovalCard, error) {
	c := evalgate.ApprovalCard{Summary: b.Trigger, Action: "inbox_draft", Preview: &evalgate.ApprovalPreview{Kind: "text"}, BlastRadius: evalgate.BlastRadius{Scope: "playbook", Reversible: true, FilesAffected: 1}}
	switch b.Trigger {
	case "folder_ingest":
		if len(ids) == 0 {
			rows, err := s.db.QueryContext(ctx, `SELECT DISTINCT a.id FROM watch_skill_samples s, json_each(s.asset_ids) j JOIN assets a ON a.id=j.value WHERE (?='' OR s.ref=?) AND a.deleted_at IS NULL ORDER BY a.created_at DESC LIMIT 12`, b.Ref, b.Ref)
			if err != nil {
				return c, err
			}
			for rows.Next() {
				var id string
				if err = rows.Scan(&id); err != nil {
					rows.Close()
					return c, err
				}
				ids = append(ids, id)
			}
			rows.Close()
			if err = rows.Err(); err != nil {
				return c, err
			}
		}
		var hashes []uint64
		var lines []string
		for _, id := range ids[:min(len(ids), 100)] {
			a, err := s.GetAsset(ctx, id)
			if err != nil {
				return c, err
			}
			line := a.Title
			for _, tag := range a.Tags {
				if tag.NS != "sample" && !domain.IsSelfWrittenTagKey(tag.Key()) {
					line += " · " + tag.Key()
				}
			}
			if a.Blob != nil {
				if len(a.Blob.Palette) > 0 {
					line += " · " + a.Blob.Palette[0]
				}
				if h := a.Blob.PHash; h != nil {
					for _, prev := range hashes {
						if bits.OnesCount64(*h^prev) <= 6 {
							line += " · 疑似重复，请对照"
							break
						}
					}
					hashes = append(hashes, *h)
				}
			}
			lines = append(lines, line)
			c.BlastRadius.Targets = append(c.BlastRadius.Targets, "weft://asset/"+id)
		}
		c.Title = fmt.Sprintf("入库初筛 · %d 项", len(lines))
		c.Preview.AfterText = strings.Join(lines, "\n")
	case "research_digest":
		f := ResearchDigestFilter{WatchID: b.Ref, Limit: 1}
		var d domain.ResearchDigest
		if len(ids) > 0 {
			var err error
			d, err = s.GetResearchDigest(ctx, ids[0])
			if err != nil {
				return c, err
			}
		} else {
			items, _, err := s.ListResearchDigests(ctx, f)
			if err != nil {
				return c, err
			}
			if len(items) == 0 {
				return c, nil
			}
			d = items[0]
		}
		c.Title = d.Title
		c.Preview.AfterText = d.SummaryMD
		if len(d.DiffHighlights) > 0 {
			c.Preview.AfterText = strings.Join(d.DiffHighlights, "\n")
		}
		c.BlastRadius.Targets = []string{"weft://digest/" + d.ID}
	case "schedule_curation":
		var assets, docs, nodes, conflicts int
		err := s.db.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM assets a WHERE deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM asset_tags WHERE asset_id=a.id)),(SELECT count(*) FROM creator_projects WHERE stage IN ('building','idea') AND julianday(updated_at)<julianday('now','-7 days')),(SELECT count(*) FROM canvas_nodes n WHERE NOT EXISTS(SELECT 1 FROM canvas_edges WHERE source_node_id=n.id OR target_node_id=n.id)),(SELECT count(*) FROM taste_rules a JOIN taste_rules b ON a.rule_text=b.rule_text AND a.scope=b.scope WHERE a.enabled AND b.enabled AND a.kind='avoid' AND b.kind='prefer')`).Scan(&assets, &docs, &nodes, &conflicts)
		if err != nil {
			return c, err
		}
		c.Title = "知识库体检"
		c.Preview.AfterText = fmt.Sprintf("为 %d 个素材补标签\n复查 %d 篇一周未动的草稿\n检查 %d 个孤立节点\n核对 %d 对相反偏好", assets, docs, nodes, conflicts)
	}
	if absPathHintRe.MatchString(c.Title + " " + c.Preview.AfterText) {
		return c, invalidEval()
	}
	return c, nil
}

func insertSuggestion(ctx context.Context, q *sql.Conn, c *evalgate.ApprovalCard) error {
	body := c.Preview.AfterText
	payload := map[string]any{"title": c.Title, "summary": body, "user_flow": strings.Split(body, "\n")}
	_, err := q.ExecContext(ctx, `INSERT INTO distill_inbox(id,proposal_kind,trigger_source,title,summary,payload_json,source_refs_json,status,committed_ref_id,created_at,updated_at) VALUES(?,'pattern_card',?,?,?,?,?,'pending','',?,?)`, c.UnitID, c.Summary, c.Title, body, marshalJSONString(payload, "{}"), marshalJSONString(c.BlastRadius.Targets, "[]"), c.CreatedAt, c.CreatedAt)
	return err
}

// TriggerSkills receives one completed scan batch or digest. Claim the window
// and deliver in one transaction so simultaneous scans cannot double-deliver.
func (s *Store) TriggerSkills(ctx context.Context, trigger, ref string, ids []string) error {
	bindings, err := s.WatchSkills(ctx)
	if err != nil {
		return err
	}
	if trigger == "folder_ingest" && len(ids) > 0 {
		if _, err = s.db.ExecContext(ctx, "INSERT OR REPLACE INTO watch_skill_samples VALUES(?,?)", ref, marshalJSONString(ids[:min(100, len(ids))], "[]")); err != nil {
			return err
		}
	}
	now := time.Now().UTC()
	var deliveries []error
	for _, b := range bindings {
		if !b.Enabled || b.Trigger != trigger || trigger != "schedule_curation" && b.Ref != "" && b.Ref != ref {
			continue
		}
		interval := b.Debounce
		if trigger == "schedule_curation" {
			interval = 86400
			if b.Ref == "weekly" {
				interval *= 7
			}
		}
		if now.Unix()-b.LastRun < interval {
			continue
		}
		c, err := s.PreviewSkill(ctx, b, ids)
		if err != nil {
			deliveries = append(deliveries, err)
			continue
		}
		if c.Preview.AfterText == "" {
			continue
		}
		c.CreatedAt = formatTime(now)
		c.UnitID = "dst_" + NewULID()
		c.ID = "ev_" + NewULID()
		c.RunID = c.ID
		err = s.withWriteTx(ctx, func(q *sql.Conn) error {
			res, err := q.ExecContext(ctx, `UPDATE watch_skills SET last_run=?,runs=CASE WHEN window_start<=? THEN 1 ELSE runs+1 END,window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END WHERE id=? AND last_run=? AND json_extract(data,'$.enabled')=1 AND (runs<? OR window_start<=?)`, now.Unix(), now.Unix()-3600, now.Unix()-3600, now.Unix(), b.ID, b.LastRun, b.Limit, now.Unix()-3600)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n != 1 {
				return nil
			}
			if b.Delivery == "inbox_suggestion" {
				return insertSuggestion(ctx, q, &c)
			}
			if err = writableAgent(ctx, q); err != nil {
				return err
			}
			policy := evalgate.DefaultPolicy()
			if b.Delivery == "l2_approval" {
				policy.L2Actions = append(policy.L2Actions, c.Action)
			}
			avoid, err := avoidRules(ctx, q, "playbook")
			if err != nil {
				return err
			}
			evalgate.Engine{Policy: policy}.Judge(ctx, &c, avoid, nil)
			return saveEvaluation(ctx, q, &c, "")
		})
		if err != nil {
			deliveries = append(deliveries, err)
		}
	}
	return errors.Join(deliveries...)
}
