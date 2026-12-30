package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

const maxProjectRevisions = 30

func (s *Store) SaveProjectRevision(ctx context.Context, projectID, title, summary, markdownDoc, actor, reason string) (domain.ProjectRevision, error) {
	if strings.TrimSpace(actor) == "" {
		actor = "user"
	}
	if strings.TrimSpace(reason) == "" {
		reason = "edit"
	}
	rev := domain.ProjectRevision{
		ID:          "rev_" + NewULID(),
		ProjectID:   projectID,
		Title:       title,
		Summary:     summary,
		MarkdownDoc: markdownDoc,
		Actor:       actor,
		Reason:      reason,
		CharCount:   utf8.RuneCountInString(markdownDoc),
		CreatedAt:   formatTime(time.Now().UTC()),
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		return insertProjectRevisionTx(ctx, conn, rev)
	})
	return rev, err
}

func insertProjectRevisionTx(ctx context.Context, conn *sql.Conn, rev domain.ProjectRevision, protectedIDs ...string) error {
	if _, err := conn.ExecContext(ctx,
		`INSERT INTO project_revisions(id, project_id, title, summary, markdown_doc, actor, reason, char_count, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		rev.ID, rev.ProjectID, rev.Title, rev.Summary, rev.MarkdownDoc, rev.Actor, rev.Reason, rev.CharCount, rev.CreatedAt,
	); err != nil {
		return err
	}
	protectedID := ""
	if len(protectedIDs) > 0 {
		protectedID = strings.TrimSpace(protectedIDs[0])
	}
	if protectedID != "" {
		_, err := conn.ExecContext(ctx,
			`DELETE FROM project_revisions WHERE project_id=? AND id <> ? AND id NOT IN (SELECT id FROM project_revisions WHERE project_id=? AND id <> ? ORDER BY created_at DESC, id DESC LIMIT ?)`,
			rev.ProjectID, protectedID, rev.ProjectID, protectedID, maxProjectRevisions-1,
		)
		return err
	}
	_, err := conn.ExecContext(ctx,
		`DELETE FROM project_revisions WHERE project_id=? AND id NOT IN (SELECT id FROM project_revisions WHERE project_id=? ORDER BY created_at DESC, id DESC LIMIT ?)`,
		rev.ProjectID, rev.ProjectID, maxProjectRevisions,
	)
	return err
}

func (s *Store) ListProjectRevisions(ctx context.Context, projectID string) ([]apitypes.ProjectRevisionDTO, error) {
	if _, err := s.GetProject(ctx, projectID); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, project_id, title, summary, markdown_doc, actor, reason, char_count, created_at FROM project_revisions WHERE project_id=? ORDER BY created_at DESC, id DESC`,
		projectID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []apitypes.ProjectRevisionDTO{}
	for rows.Next() {
		var dto apitypes.ProjectRevisionDTO
		if err := rows.Scan(&dto.ID, &dto.ProjectID, &dto.Title, &dto.Summary, &dto.MarkdownDoc, &dto.Actor, &dto.Reason, &dto.CharCount, &dto.CreatedAt); err != nil {
			return nil, err
		}
		items = append(items, dto)
	}
	return items, rows.Err()
}

// ProjectRevisionDraft carries optional unsaved editor state to snapshot as
// before_restore when restoring an earlier revision.
type ProjectRevisionDraft struct {
	Title       string
	Summary     string
	MarkdownDoc string
}

func (s *Store) RestoreProjectRevision(ctx context.Context, projectID, revID string) (domain.CreatorProject, error) {
	return s.RestoreProjectRevisionWithDraft(ctx, projectID, revID, nil)
}

func (s *Store) RestoreProjectRevisionWithDraft(ctx context.Context, projectID, revID string, draft *ProjectRevisionDraft) (domain.CreatorProject, error) {
	now := formatTime(time.Now().UTC())
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var curTitle, curSummary, curDoc string
		if err := conn.QueryRowContext(ctx, `SELECT title, summary, markdown_doc FROM creator_projects WHERE id=?`, projectID).Scan(&curTitle, &curSummary, &curDoc); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return domain.NewError(domain.ErrNotFound, "project not found")
			}
			return err
		}
		var targetTitle, targetSummary, targetDoc string
		if err := conn.QueryRowContext(ctx, `SELECT title, summary, markdown_doc FROM project_revisions WHERE id=? AND project_id=?`, revID, projectID).Scan(&targetTitle, &targetSummary, &targetDoc); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return domain.NewError(domain.ErrNotFound, "project revision not found")
			}
			return err
		}
		snapTitle, snapSummary, snapDoc := curTitle, curSummary, curDoc
		if draft != nil {
			if draft.Title != curTitle || draft.Summary != curSummary || draft.MarkdownDoc != curDoc {
				server := domain.ProjectRevision{ID: "rev_" + NewULID(), ProjectID: projectID, Title: curTitle, Summary: curSummary, MarkdownDoc: curDoc, Actor: "user", Reason: "server_before_restore", CharCount: utf8.RuneCountInString(curDoc), CreatedAt: now}
				if err := insertProjectRevisionTx(ctx, conn, server, revID); err != nil {
					return err
				}
			}
			snapTitle, snapSummary, snapDoc = draft.Title, draft.Summary, draft.MarkdownDoc
		}
		snapshot := domain.ProjectRevision{
			ID:          "rev_" + NewULID(),
			ProjectID:   projectID,
			Title:       snapTitle,
			Summary:     snapSummary,
			MarkdownDoc: snapDoc,
			Actor:       "user",
			Reason:      "before_restore",
			CharCount:   utf8.RuneCountInString(snapDoc),
			CreatedAt:   now,
		}
		if err := insertProjectRevisionTx(ctx, conn, snapshot, revID); err != nil {
			return err
		}
		_, err := conn.ExecContext(ctx,
			`UPDATE creator_projects SET title=?, summary=?, markdown_doc=?, revision=revision+1, updated_at=? WHERE id=?`,
			targetTitle, targetSummary, targetDoc, now, projectID,
		)
		return err
	})
	if err != nil {
		return domain.CreatorProject{}, err
	}
	return s.GetProject(ctx, projectID)
}

func (s *Store) ListProjectBacklinks(ctx context.Context, projectID string) (apitypes.ProjectBacklinksResponse, error) {
	proj, err := s.GetProject(ctx, projectID)
	if err != nil {
		return apitypes.ProjectBacklinksResponse{}, err
	}
	mentionNeedle := "weft://project/" + proj.ID
	wikiBase := strings.ToLower(strings.TrimSpace(proj.Title))
	sharedAssets := map[string]struct{}{}
	for _, pa := range proj.Assets {
		sharedAssets[pa.AssetID] = struct{}{}
	}

	seen := map[string]struct{}{}
	items := []apitypes.ProjectBacklinkDTO{}
	addItem := func(item apitypes.ProjectBacklinkDTO) {
		key := item.SourceKind + ":" + item.SourceID + ":" + item.Relation
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		items = append(items, item)
	}

	// 1. Scan other creator_projects
	if rows, err := s.db.QueryContext(ctx, `SELECT id, title, summary, markdown_doc, updated_at FROM creator_projects WHERE id <> ?`, proj.ID); err == nil {
		defer rows.Close()
		for rows.Next() {
			var id, title, summary, doc, updatedAt string
			if rows.Scan(&id, &title, &summary, &doc, &updatedAt) == nil {
				combined := summary + "\n" + doc
				if rel, excerpt := matchProjectRef(combined, mentionNeedle, wikiBase); rel != "" {
					addItem(apitypes.ProjectBacklinkDTO{
						SourceKind: "project", SourceID: id, Title: title, Excerpt: excerpt,
						Route: "/build/" + id, Relation: rel, UpdatedAt: updatedAt,
					})
				}
			}
		}
	}

	// Shared assets across other projects
	if len(sharedAssets) > 0 {
		if rows, err := s.db.QueryContext(ctx, `
SELECT p.id, p.title, p.updated_at, pa.asset_id, COALESCE(a.title, '')
FROM project_assets pa
JOIN creator_projects p ON p.id = pa.project_id
LEFT JOIN assets a ON a.id = pa.asset_id
WHERE p.id <> ?`, proj.ID); err == nil {
			defer rows.Close()
			for rows.Next() {
				var id, title, updatedAt, assetID, assetTitle string
				if rows.Scan(&id, &title, &updatedAt, &assetID, &assetTitle) == nil {
					if _, ok := sharedAssets[assetID]; ok {
						excerpt := strings.TrimSpace(assetTitle)
						if excerpt == "" {
							excerpt = assetID
						}
						addItem(apitypes.ProjectBacklinkDTO{
							SourceKind: "project", SourceID: id, Title: title,
							Excerpt: excerpt,
							Route:   "/build/" + id, Relation: "shared_asset", UpdatedAt: updatedAt,
						})
					}
				}
			}
		}
	}

	for _, source := range []struct{ kind, route, query string }{
		{"task", "/tasks", `SELECT id,title,description_md,updated_at FROM creator_tasks`},
		{"topic", "/topics", `SELECT id,name,description,updated_at FROM topics`},
		{"canvas_node", "/tasks", `SELECT id,title,body_md,updated_at FROM canvas_nodes`},
	} {
		rows, err := s.db.QueryContext(ctx, source.query)
		if err != nil {
			return apitypes.ProjectBacklinksResponse{}, err
		}
		for rows.Next() {
			var id, title, body, updatedAt string
			if err := rows.Scan(&id, &title, &body, &updatedAt); err != nil {
				rows.Close()
				return apitypes.ProjectBacklinksResponse{}, err
			}
			if rel, excerpt := matchProjectRef(title+"\n"+body, mentionNeedle, wikiBase); rel != "" {
				addItem(apitypes.ProjectBacklinkDTO{SourceKind: source.kind, SourceID: id, Title: title, Excerpt: excerpt, Route: source.route, Relation: rel, UpdatedAt: updatedAt})
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return apitypes.ProjectBacklinksResponse{}, err
		}
	}

	return apitypes.ProjectBacklinksResponse{
		ProjectID: proj.ID,
		Items:     items,
		Total:     len(items),
	}, nil
}

func matchProjectRef(text, mentionNeedle, wikiBase string) (relation, excerpt string) {
	lower := strings.ToLower(text)
	if idx := strings.Index(lower, strings.ToLower(mentionNeedle)); idx >= 0 {
		return "mention", extractExcerptAround(text, idx, 140)
	}
	if wikiBase != "" {
		for _, suffix := range []string{"]]", "|", "#", "^"} {
			if idx := strings.Index(lower, "[["+wikiBase+suffix); idx >= 0 {
				return "wikilink", extractExcerptAround(text, idx, 140)
			}
		}
	}
	return "", ""
}

func extractExcerptAround(text string, byteIdx, maxRunes int) string {
	start := max(0, byteIdx-40)
	for start > 0 && !utf8.RuneStart(text[start]) {
		start--
	}
	sub := strings.TrimSpace(text[start:])
	sub = strings.ReplaceAll(sub, "\n", " ")
	runes := []rune(sub)
	if len(runes) > maxRunes {
		return strings.TrimSpace(string(runes[:maxRunes])) + "…"
	}
	return sub
}
