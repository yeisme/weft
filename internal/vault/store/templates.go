package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func (s *Store) UserTemplates(ctx context.Context) ([]domain.WorkspaceTemplate, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT data FROM workspace_templates ORDER BY rowid DESC")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []domain.WorkspaceTemplate
	for rows.Next() {
		var data string
		var t domain.WorkspaceTemplate
		if err = rows.Scan(&data); err != nil {
			return nil, err
		}
		if err = json.Unmarshal([]byte(data), &t); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Store) DeleteTemplate(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, "DELETE FROM workspace_templates WHERE id=?", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewError(domain.ErrPathDenied, "only user templates can be deleted")
	}
	return nil
}

func safeTemplateText(text string) string {
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		if !safeReviewText(line) {
			lines[i] = "…"
		}
	}
	return strings.Join(lines, "\n")
}

func (s *Store) CaptureTemplate(ctx context.Context, t domain.WorkspaceTemplate, board, project, topic string) (domain.WorkspaceTemplate, error) {
	t.ID = "tpl_" + NewULID()
	t.Slug = t.ID
	t.Source = "user"
	switch {
	case project != "":
		p, err := s.GetProject(ctx, project)
		if err != nil {
			return t, err
		}
		t.Kind = "document"
		t.Payload = domain.TemplatePayload{Markdown: p.MarkdownDoc}
		t.Summary = p.Summary
		if t.Title == "" {
			t.Title = p.Title
		}
	case board != "":
		nodes, edges, err := s.GetCanvasBoard(ctx, board)
		if err != nil {
			return t, err
		}
		t.Kind = "board"
		t.Payload = domain.TemplatePayload{Nodes: nodes, Edges: edges}
		if t.Title == "" {
			t.Title = board
		}
	case topic != "":
		watches, err := s.ListResearchWatches(ctx, ResearchWatchFilter{TargetKind: "topic", TargetID: topic})
		if err != nil {
			return t, err
		}
		if len(watches) == 0 {
			return t, domain.NewError(domain.ErrInvalidArgument, "话题还没有调研计划")
		}
		w := watches[0]
		t.Kind = "research"
		t.Payload = domain.TemplatePayload{URLs: w.URLs, Schedule: w.Schedule, Prompt: w.Prompt}
		if t.Title == "" {
			t.Title = w.Name
		}
	}
	t.Title = safeTemplateText(strings.TrimSpace(t.Title))
	t.Summary = safeTemplateText(t.Summary)
	p := &t.Payload
	p.Markdown = safeTemplateText(p.Markdown)
	p.Prompt = safeTemplateText(p.Prompt)
	for i, n := range p.Nodes {
		p.Nodes[i] = domain.CanvasNode{ID: n.ID, Title: safeTemplateText(n.Title), BodyMD: safeTemplateText(n.BodyMD), X: n.X, Y: n.Y, W: n.W, H: n.H, Kind: domain.CanvasNodeNote}
	}
	for i, e := range p.Edges {
		p.Edges[i] = domain.CanvasEdge{SourceNodeID: e.SourceNodeID, TargetNodeID: e.TargetNodeID, Label: safeTemplateText(e.Label)}
	}
	if t.Title == "" || !ValidTemplate(t) {
		return t, domain.NewError(domain.ErrInvalidArgument, "invalid or empty template")
	}
	_, err := s.db.ExecContext(ctx, "INSERT INTO workspace_templates VALUES(?,?)", t.ID, marshalJSONString(t, "{}"))
	return t, err
}

func ValidTemplate(t domain.WorkspaceTemplate) bool {
	p := t.Payload
	raw := marshalJSONString(t, "{}")
	if !safeReviewText(raw) {
		return false
	}
	switch t.Kind {
	case "board":
		return len(p.Nodes) > 0 && len(p.Nodes) <= 500
	case "research":
		return p.Schedule.Valid() && (len(p.URLs) > 0 || p.Prompt != "")
	case "document":
		return p.Markdown != ""
	case "inspiration":
		return len(p.Folders) > 0
	}
	return false
}

func (s *Store) Instantiate(ctx context.Context, t domain.WorkspaceTemplate, name string) (map[string]string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		name = t.Title
	}
	if !ValidTemplate(t) || name == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid template")
	}
	p := t.Payload
	out := map[string]string{}
	if t.Kind == "document" {
		doc, err := s.CreateProject(ctx, domain.CreatorProject{Title: name, Summary: t.Summary, MarkdownDoc: strings.ReplaceAll(p.Markdown, "{{title}}", name)}, nil)
		if err != nil {
			return nil, err
		}
		out["project_id"] = doc.ID
		return out, nil
	}
	stamp := formatTime(time.Now().UTC())
	err := s.withWriteTx(ctx, func(q *sql.Conn) error {
		var target string
		switch t.Kind {
		case "board":
			target = strings.NewReplacer(":", "-", "/", "-", "#", "-", "?", "-").Replace(name)
			var count int
			if err := q.QueryRowContext(ctx, "SELECT count(*) FROM canvas_nodes WHERE board_id=?", target).Scan(&count); err != nil {
				return err
			}
			if count != 0 || target == "default" {
				target += "-" + NewULID()[20:]
			}
			ids := map[string]string{}
			for i, n := range p.Nodes {
				id := NewCanvasNodeID()
				if n.ID != "" {
					if ids[n.ID] != "" {
						return invalidEval()
					}
					ids[n.ID] = id
				}
				if _, err := q.ExecContext(ctx, "INSERT INTO canvas_nodes("+canvasNodeCols+") VALUES(?,?,'note','',?,?,?,?,?,?,'',0,?,'{}',?,?)", id, target, n.Title, n.BodyMD, n.X, n.Y, max(160, n.W), max(100, n.H), i+1, stamp, stamp); err != nil {
					return err
				}
			}
			for _, e := range p.Edges {
				if ids[e.SourceNodeID] == "" || ids[e.TargetNodeID] == "" {
					return invalidEval()
				}
				if _, err := q.ExecContext(ctx, "INSERT INTO canvas_edges("+canvasEdgeCols+") VALUES(?,?,?,?,?,'solid','',?)", NewCanvasEdgeID(), target, ids[e.SourceNodeID], ids[e.TargetNodeID], e.Label, stamp); err != nil {
					return err
				}
			}
			out["board_id"] = target
		case "research":
			target = NewTopicID()
			wid := NewResearchWatchID()
			if _, err := q.ExecContext(ctx, `INSERT INTO topics(id,slug,name,description,color,icon,status,tags_json,sort_order,created_at,updated_at) VALUES(?,?,?,?,'','','active','[]',0,?,?)`, target, strings.ToLower(target), name, t.Summary, stamp, stamp); err != nil {
				return err
			}
			if _, err := q.ExecContext(ctx, "INSERT INTO research_watches("+researchWatchCols+") VALUES(?,'topic',?,?,?,'[]',?,?,'weft-byok',0,'','','idle','',0,?,?)", wid, target, name, marshalJSONString(p.URLs, "[]"), p.Prompt, p.Schedule, stamp, stamp); err != nil {
				return err
			}
			out["topic_id"] = target
			out["watch_id"] = wid
		case "inspiration":
			parent := ""
			for i, label := range append([]string{name}, p.Folders...) {
				id := NewCollectionID()
				pos, err := nextCollectionPositionTx(ctx, q, parent, domain.CollectionFolder)
				if err != nil {
					return err
				}
				if _, err = q.ExecContext(ctx, "INSERT INTO collections(id,kind,name,parent_id,query_expr,icon,color,position,note,revision,created_at,updated_at) VALUES(?,'folder',?,?,'','','',?,?,1,?,?)", id, label, parent, pos, strings.Join(t.Tags, " · "), stamp, stamp); err != nil {
					return err
				}
				if i == 0 {
					parent = id
				}
			}
			out["collection_id"] = parent
			return nil
		}
		out["change_id"] = "instance_" + NewULID()
		_, err := q.ExecContext(ctx, "INSERT INTO template_instances VALUES(?,?,?,?,?,?)", out["change_id"], t.Kind, target, stamp, len(p.Nodes), len(p.Edges))
		return err
	})
	return out, err
}

func (s *Store) UndoTemplate(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(q *sql.Conn) error {
		var kind, target, stamp string
		var nodes, edges int
		if err := q.QueryRowContext(ctx, "SELECT kind,target,stamp,nodes,edges FROM template_instances WHERE id=?", id).Scan(&kind, &target, &stamp, &nodes, &edges); err != nil {
			return staleEval()
		}
		var ok bool
		if kind == "board" {
			err := q.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM canvas_nodes WHERE board_id=?1)=?2 AND (SELECT count(*) FROM canvas_edges WHERE board_id=?1)=?3 AND NOT EXISTS(SELECT 1 FROM canvas_nodes WHERE board_id=?1 AND updated_at<>?4) AND NOT EXISTS(SELECT 1 FROM canvas_edges WHERE board_id=?1 AND created_at<>?4)`, target, nodes, edges, stamp).Scan(&ok)
			if err != nil || !ok {
				return staleEval()
			}
			if _, err = q.ExecContext(ctx, "DELETE FROM canvas_edges WHERE board_id=?", target); err != nil {
				return err
			}
			if _, err = q.ExecContext(ctx, "DELETE FROM canvas_nodes WHERE board_id=?", target); err != nil {
				return err
			}
		} else {
			err := q.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM topics WHERE id=?1 AND updated_at=?2) AND (SELECT count(*) FROM research_watches WHERE target_id=?1)=1 AND EXISTS(SELECT 1 FROM research_watches WHERE target_id=?1 AND updated_at=?2 AND enabled=0) AND NOT EXISTS(SELECT 1 FROM topic_modules WHERE topic_id=?1) AND NOT EXISTS(SELECT 1 FROM creator_tasks WHERE topic_id=?1) AND NOT EXISTS(SELECT 1 FROM research_digests WHERE target_id=?1) AND NOT EXISTS(SELECT 1 FROM canvas_nodes WHERE board_id='topic:'||?1 OR ref_id=?1)`, target, stamp).Scan(&ok)
			if err != nil || !ok {
				return staleEval()
			}
			if _, err = q.ExecContext(ctx, "DELETE FROM research_watches WHERE target_id=?", target); err != nil {
				return err
			}
			if _, err = q.ExecContext(ctx, "DELETE FROM topics WHERE id=?", target); err != nil {
				return err
			}
		}
		_, err := q.ExecContext(ctx, "DELETE FROM template_instances WHERE id=?", id)
		return err
	})
}
