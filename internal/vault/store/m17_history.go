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

const (
	trashRetentionDays  = 30
	maxProjectRevisions = 30
)

func (s *Store) ListTrash(ctx context.Context) (apitypes.ListTrashResponse, error) {
	rows, err := s.db.QueryContext(ctx, `
SELECT a.id, a.title, COALESCE(b.media_kind, 'document'), a.stage, a.deleted_at
FROM assets a
LEFT JOIN blobs b ON b.sha256 = a.blob_sha256
WHERE a.deleted_at IS NOT NULL
ORDER BY a.deleted_at DESC`)
	if err != nil {
		return apitypes.ListTrashResponse{}, err
	}
	defer rows.Close()

	items := []apitypes.TrashAssetDTO{}
	ids := []string{}
	now := time.Now().UTC()
	for rows.Next() {
		var item apitypes.TrashAssetDTO
		if err := rows.Scan(&item.ID, &item.Title, &item.MediaKind, &item.Stage, &item.DeletedAt); err != nil {
			return apitypes.ListTrashResponse{}, err
		}
		if item.MediaKind == "image" {
			item.ThumbURL = "/api/v1/vault/assets/" + item.ID + "/content?variant=thumb256"
		}
		deletedAt := parseTime(item.DeletedAt)
		elapsedDays := int(now.Sub(deletedAt).Hours() / 24)
		item.RetentionDaysLeft = max(0, trashRetentionDays-elapsedDays)
		item.Tags = []string{}
		items = append(items, item)
		ids = append(ids, item.ID)
	}
	if err := rows.Err(); err != nil {
		return apitypes.ListTrashResponse{}, err
	}
	if len(ids) > 0 {
		if conn, err := s.db.Conn(ctx); err == nil {
			defer conn.Close()
			if tagMap, tagErr := loadAssetsTagsBatch(ctx, conn, ids); tagErr == nil {
				for i := range items {
					for _, t := range tagMap[items[i].ID] {
						items[i].Tags = append(items[i].Tags, t.Key())
					}
				}
			}
		}
	}
	return apitypes.ListTrashResponse{Items: items, Total: len(items)}, nil
}

func (s *Store) RestoreTrash(ctx context.Context, assetIDs []string) ([]string, error) {
	if len(assetIDs) == 0 {
		return []string{}, nil
	}
	restored := []string{}
	now := formatTime(time.Now().UTC())
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		seen := map[string]struct{}{}
		for _, id := range assetIDs {
			id = strings.TrimSpace(id)
			if id == "" {
				continue
			}
			if _, dup := seen[id]; dup {
				continue
			}
			seen[id] = struct{}{}
			res, err := conn.ExecContext(ctx, `UPDATE assets SET deleted_at=NULL WHERE id=? AND deleted_at IS NOT NULL`, id)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				if err := refreshAssetRevisionAndFTS(ctx, conn, id, now); err != nil {
					return err
				}
				restored = append(restored, id)
			}
		}
		return nil
	})
	return restored, err
}

// PurgeTrashItem deletes a trashed asset for good and returns the folders it was filed in.
// Render evidence is an immutable record, so the asset it names as output stays.
func (s *Store) PurgeTrashItem(ctx context.Context, assetID string) ([]string, error) {
	assetID = strings.TrimSpace(assetID)
	var folderIDs []string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		// A live asset keeps its memberships, so look in the trash before removing anything.
		var trashed, pinned int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE id=? AND deleted_at IS NOT NULL`, assetID).Scan(&trashed); err != nil {
			return err
		}
		if trashed == 0 {
			return domain.NewError(domain.ErrNotFound, "trash item not found")
		}
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM render_evidence WHERE output_asset_id=?`, assetID).Scan(&pinned); err != nil {
			return err
		}
		if pinned > 0 {
			return domain.NewError(domain.ErrEvidenceImmutable, "this asset is the output of a render evidence record and cannot be permanently deleted")
		}
		var err error
		if folderIDs, err = loadStringCol(ctx, conn, `SELECT collection_id FROM collection_items WHERE asset_id=? ORDER BY collection_id`, assetID); err != nil {
			return err
		}
		for _, query := range []string{
			`DELETE FROM collection_items WHERE asset_id=?`,
			`DELETE FROM template_asset_links WHERE asset_id=?`,
			`DELETE FROM assets WHERE id=?`,
		} {
			if _, err := conn.ExecContext(ctx, query, assetID); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return folderIDs, nil
}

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

func insertProjectRevisionTx(ctx context.Context, conn *sql.Conn, rev domain.ProjectRevision) error {
	if _, err := conn.ExecContext(ctx,
		`INSERT INTO project_revisions(id, project_id, title, summary, markdown_doc, actor, reason, char_count, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		rev.ID, rev.ProjectID, rev.Title, rev.Summary, rev.MarkdownDoc, rev.Actor, rev.Reason, rev.CharCount, rev.CreatedAt,
	); err != nil {
		return err
	}
	_, _ = conn.ExecContext(ctx,
		`DELETE FROM project_revisions WHERE project_id=? AND id NOT IN (SELECT id FROM project_revisions WHERE project_id=? ORDER BY created_at DESC, id DESC LIMIT ?)`,
		rev.ProjectID, rev.ProjectID, maxProjectRevisions,
	)
	return nil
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

func (s *Store) RestoreProjectRevision(ctx context.Context, projectID, revID string) (domain.CreatorProject, error) {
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
		snapshot := domain.ProjectRevision{
			ID:          "rev_" + NewULID(),
			ProjectID:   projectID,
			Title:       curTitle,
			Summary:     curSummary,
			MarkdownDoc: curDoc,
			Actor:       "user",
			Reason:      "before_restore",
			CharCount:   utf8.RuneCountInString(curDoc),
			CreatedAt:   now,
		}
		if err := insertProjectRevisionTx(ctx, conn, snapshot); err != nil {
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

	// 2. Scan creator_tasks
	if rows, err := s.db.QueryContext(ctx, `SELECT id, title, description, updated_at FROM creator_tasks`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var id, title, desc, updatedAt string
			if rows.Scan(&id, &title, &desc, &updatedAt) == nil {
				if rel, excerpt := matchProjectRef(title+"\n"+desc, mentionNeedle, wikiBase); rel != "" {
					addItem(apitypes.ProjectBacklinkDTO{
						SourceKind: "task", SourceID: id, Title: title, Excerpt: excerpt,
						Route: "/tasks", Relation: rel, UpdatedAt: updatedAt,
					})
				}
			}
		}
	}

	// 3. Scan topics
	if rows, err := s.db.QueryContext(ctx, `SELECT id, title, summary, notes, updated_at FROM topics`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var id, title, summary, notes, updatedAt string
			if rows.Scan(&id, &title, &summary, &notes, &updatedAt) == nil {
				if rel, excerpt := matchProjectRef(summary+"\n"+notes, mentionNeedle, wikiBase); rel != "" {
					addItem(apitypes.ProjectBacklinkDTO{
						SourceKind: "topic", SourceID: id, Title: title, Excerpt: excerpt,
						Route: "/topics", Relation: rel, UpdatedAt: updatedAt,
					})
				}
			}
		}
	}

	// 4. Scan canvas_nodes
	if rows, err := s.db.QueryContext(ctx, `SELECT id, title, body, updated_at FROM canvas_nodes`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var id, title, body, updatedAt string
			if rows.Scan(&id, &title, &body, &updatedAt) == nil {
				if rel, excerpt := matchProjectRef(title+"\n"+body, mentionNeedle, wikiBase); rel != "" {
					addItem(apitypes.ProjectBacklinkDTO{
						SourceKind: "canvas_node", SourceID: id, Title: title, Excerpt: excerpt,
						Route: "/tasks", Relation: rel, UpdatedAt: updatedAt,
					})
				}
			}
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
