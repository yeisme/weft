package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
)

type ProjectPatch struct {
	Title, Summary, MarkdownDoc, CoverAssetID, Currency, ShowcaseURL *string
	CustomFooter, AppendMarkdown                                     *string
	HideBranding                                                     *bool
	Stage                                                            *domain.ProjectStage
	LicenseTier                                                      *domain.LicenseTier
	PriceCents, SalesCount, RevenueCents                             *int64
	Tags                                                             *[]string
}

const projectSelectCols = `id,slug,title,summary,stage,markdown_doc,COALESCE(cover_asset_id,''),license_tier,price_cents,currency,sales_count,revenue_cents,export_count,showcase_url,hide_branding,custom_footer,tags_json,revision,created_at,updated_at`

func slugifyProjectTitle(title string) string {
	var b strings.Builder
	prevDash := false
	for _, r := range strings.ToLower(strings.TrimSpace(title)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
		if b.Len() >= 48 {
			break
		}
	}
	if s := strings.Trim(b.String(), "-"); s != "" {
		return s
	}
	return "project-" + strings.ToLower(NewULID()[:8])
}

func (s *Store) ListProjects(ctx context.Context, stage domain.ProjectStage) ([]domain.CreatorProject, error) {
	if stage != "" && !stage.Valid() {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid project stage")
	}
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	return listProjectsTx(ctx, tx, stage)
}

func listProjectsTx(ctx context.Context, q dbExecQuerier, stage domain.ProjectStage) ([]domain.CreatorProject, error) {
	query, args := `SELECT `+projectSelectCols+` FROM creator_projects`, []any(nil)
	if stage != "" {
		query, args = query+` WHERE stage=?`, append(args, string(stage))
	}
	rows, err := q.QueryContext(ctx, query+` ORDER BY updated_at DESC,id DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	projects, byID := make([]domain.CreatorProject, 0), make(map[string]int)
	for rows.Next() {
		p, err := scanProject(rows)
		if err != nil {
			return nil, err
		}
		byID[p.ID] = len(projects)
		projects = append(projects, p)
	}
	if len(projects) == 0 {
		return projects, rows.Err()
	}
	paRows, err := q.QueryContext(ctx, `SELECT project_id,asset_id,role,position,added_at FROM project_assets ORDER BY project_id,position,asset_id`)
	if err != nil {
		return nil, err
	}
	defer paRows.Close()
	for paRows.Next() {
		var pa domain.ProjectAsset
		var role, added string
		if paRows.Scan(&pa.ProjectID, &pa.AssetID, &role, &pa.Position, &added) == nil {
			pa.Role, pa.AddedAt = domain.ProjectAssetRole(role), parseTime(added)
			if idx, ok := byID[pa.ProjectID]; ok {
				projects[idx].Assets = append(projects[idx].Assets, pa)
			}
		}
	}
	return projects, paRows.Err()
}

func (s *Store) GetProject(ctx context.Context, idOrSlug string) (domain.CreatorProject, error) {
	if strings.TrimSpace(idOrSlug) == "" {
		return domain.CreatorProject{}, domain.NewError(domain.ErrInvalidArgument, "project id is required")
	}
	return loadProject(ctx, s.db, strings.TrimSpace(idOrSlug), true)
}

func (s *Store) CreateProject(ctx context.Context, p domain.CreatorProject, initialAssetIDs []string) (domain.CreatorProject, error) {
	p.Title = strings.TrimSpace(p.Title)
	if p.Title == "" {
		return domain.CreatorProject{}, domain.NewError(domain.ErrInvalidArgument, "project title is required")
	}
	if p.ID == "" {
		p.ID = NewProjectID()
	}
	if strings.TrimSpace(p.Slug) == "" {
		p.Slug = slugifyProjectTitle(p.Title)
	}
	if p.Stage == "" {
		p.Stage = domain.ProjectBuilding
	}
	if p.LicenseTier == "" {
		p.LicenseTier = domain.LicenseFree
	}
	if !p.Stage.Valid() || !p.LicenseTier.Valid() {
		return domain.CreatorProject{}, domain.NewError(domain.ErrInvalidArgument, "invalid project stage or license tier")
	}
	if strings.TrimSpace(p.Currency) == "" {
		p.Currency = "USD"
	}
	if p.Tags == nil {
		p.Tags = []string{}
	}
	tagsJSON, _ := json.Marshal(p.Tags)
	now := time.Now().UTC()
	if p.CreatedAt.IsZero() {
		p.CreatedAt = now
	}
	if p.UpdatedAt.IsZero() {
		p.UpdatedAt = p.CreatedAt
	}
	var created domain.CreatorProject
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var exists int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM creator_projects WHERE slug=?`, p.Slug).Scan(&exists); err != nil {
			return err
		}
		if exists > 0 {
			p.Slug += "-" + strings.ToLower(p.ID[len(p.ID)-6:])
		}
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO creator_projects(id,slug,title,summary,stage,markdown_doc,cover_asset_id,license_tier,price_cents,currency,sales_count,revenue_cents,export_count,showcase_url,hide_branding,custom_footer,tags_json,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
			p.ID, p.Slug, p.Title, p.Summary, string(p.Stage), p.MarkdownDoc, nullIfEmpty(p.CoverAssetID),
			string(p.LicenseTier), p.PriceCents, p.Currency, p.SalesCount, p.RevenueCents, p.ExportCount,
			p.ShowcaseURL, p.HideBranding, p.CustomFooter, string(tagsJSON), formatTime(p.CreatedAt), formatTime(p.UpdatedAt),
		); err != nil {
			return err
		}
		for i, aid := range initialAssetIDs {
			if aid = strings.TrimSpace(aid); aid != "" {
				if _, err := conn.ExecContext(ctx, `INSERT OR IGNORE INTO project_assets(project_id,asset_id,role,position,added_at) SELECT ?,id,'inspiration',?,? FROM assets WHERE id=? AND deleted_at IS NULL`, p.ID, float64(i+1), formatTime(now), aid); err != nil {
					return err
				}
			}
		}
		var err error
		created, err = loadProject(ctx, conn, p.ID, true)
		return err
	})
	return created, err
}

func (s *Store) UpdateProject(ctx context.Context, id string, patch ProjectPatch) (domain.CreatorProject, error) {
	if strings.TrimSpace(id) == "" {
		return domain.CreatorProject{}, domain.NewError(domain.ErrInvalidArgument, "project id is required")
	}
	var updated domain.CreatorProject
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		cur, err := loadProject(ctx, conn, id, false)
		if err != nil {
			return err
		}
		updated, err = applyProjectPatchTx(ctx, conn, cur, patch)
		return err
	})
	return updated, err
}

// UpdateProjectWithRevision atomically snapshots the pre-edit project state
// (when saveRevision is true) and applies the computed patch in a single write
// transaction. If the snapshot fails, the project is not modified.
func (s *Store) UpdateProjectWithRevision(
	ctx context.Context,
	id, actor, reason string,
	prepare func(cur domain.CreatorProject) (patch ProjectPatch, saveRevision bool, err error),
) (domain.CreatorProject, *domain.ProjectRevision, error) {
	if strings.TrimSpace(id) == "" {
		return domain.CreatorProject{}, nil, domain.NewError(domain.ErrInvalidArgument, "project id is required")
	}
	if strings.TrimSpace(actor) == "" {
		actor = "user"
	}
	if strings.TrimSpace(reason) == "" {
		reason = "edit"
	}
	var updated domain.CreatorProject
	var savedRev *domain.ProjectRevision
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		cur, err := loadProject(ctx, conn, id, false)
		if err != nil {
			return err
		}
		patch, saveRev, err := prepare(cur)
		if err != nil {
			return err
		}
		if saveRev {
			rev := domain.ProjectRevision{
				ID:          "rev_" + NewULID(),
				ProjectID:   cur.ID,
				Title:       cur.Title,
				Summary:     cur.Summary,
				MarkdownDoc: cur.MarkdownDoc,
				Actor:       actor,
				Reason:      reason,
				CharCount:   utf8.RuneCountInString(cur.MarkdownDoc),
				CreatedAt:   formatTime(time.Now().UTC()),
			}
			if err := insertProjectRevisionTx(ctx, conn, rev); err != nil {
				return err
			}
			savedRev = &rev
		}
		updated, err = applyProjectPatchTx(ctx, conn, cur, patch)
		return err
	})
	if err != nil {
		return domain.CreatorProject{}, nil, err
	}
	return updated, savedRev, nil
}

func applyProjectPatchTx(ctx context.Context, conn *sql.Conn, cur domain.CreatorProject, patch ProjectPatch) (domain.CreatorProject, error) {
	if patch.Title != nil {
		if cur.Title = strings.TrimSpace(*patch.Title); cur.Title == "" {
			return domain.CreatorProject{}, domain.NewError(domain.ErrInvalidArgument, "project title cannot be empty")
		}
	}
	if patch.Summary != nil {
		cur.Summary = *patch.Summary
	}
	if patch.Stage != nil {
		if !patch.Stage.Valid() {
			return domain.CreatorProject{}, domain.NewError(domain.ErrInvalidArgument, "invalid project stage")
		}
		cur.Stage = *patch.Stage
	}
	if patch.MarkdownDoc != nil {
		cur.MarkdownDoc = *patch.MarkdownDoc
	}
	if patch.AppendMarkdown != nil {
		if text := strings.TrimSpace(*patch.AppendMarkdown); text != "" {
			cur.MarkdownDoc = strings.TrimLeft(strings.TrimRight(cur.MarkdownDoc, " \t\n")+"\n\n"+text+"\n", "\n")
		}
	}
	if patch.CoverAssetID != nil {
		cur.CoverAssetID = strings.TrimSpace(*patch.CoverAssetID)
	}
	if patch.LicenseTier != nil {
		if !patch.LicenseTier.Valid() {
			return domain.CreatorProject{}, domain.NewError(domain.ErrInvalidArgument, "invalid license tier")
		}
		cur.LicenseTier = *patch.LicenseTier
	}
	if patch.PriceCents != nil {
		cur.PriceCents = max(0, *patch.PriceCents)
	}
	if patch.Currency != nil && strings.TrimSpace(*patch.Currency) != "" {
		cur.Currency = strings.ToUpper(strings.TrimSpace(*patch.Currency))
	}
	if patch.SalesCount != nil {
		cur.SalesCount = max(0, *patch.SalesCount)
	}
	if patch.RevenueCents != nil {
		cur.RevenueCents = max(0, *patch.RevenueCents)
	}
	if patch.ShowcaseURL != nil {
		cur.ShowcaseURL = strings.TrimSpace(*patch.ShowcaseURL)
	}
	if patch.HideBranding != nil {
		cur.HideBranding = *patch.HideBranding
	}
	if patch.CustomFooter != nil {
		cur.CustomFooter = *patch.CustomFooter
	}
	if patch.Tags != nil {
		cur.Tags = *patch.Tags
	}
	if cur.Tags == nil {
		cur.Tags = []string{}
	}
	tagsJSON, _ := json.Marshal(cur.Tags)
	if _, err := conn.ExecContext(ctx,
		`UPDATE creator_projects SET title=?,summary=?,stage=?,markdown_doc=?,cover_asset_id=?,license_tier=?,price_cents=?,currency=?,sales_count=?,revenue_cents=?,showcase_url=?,hide_branding=?,custom_footer=?,tags_json=?,revision=revision+1,updated_at=? WHERE id=?`,
		cur.Title, cur.Summary, string(cur.Stage), cur.MarkdownDoc, nullIfEmpty(cur.CoverAssetID),
		string(cur.LicenseTier), cur.PriceCents, cur.Currency, cur.SalesCount, cur.RevenueCents,
		cur.ShowcaseURL, cur.HideBranding, cur.CustomFooter, string(tagsJSON), formatTime(time.Now().UTC()), cur.ID,
	); err != nil {
		return domain.CreatorProject{}, err
	}
	return loadProject(ctx, conn, cur.ID, true)
}

func (s *Store) DeleteProject(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM creator_projects WHERE id=?`, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "project not found")
		}
		return nil
	})
}

func (s *Store) LinkProjectAsset(ctx context.Context, projectID, assetID string, role domain.ProjectAssetRole, pos float64) (domain.CreatorProject, error) {
	if role == "" {
		role = domain.RoleInspiration
	}
	if !role.Valid() {
		return domain.CreatorProject{}, domain.NewError(domain.ErrInvalidArgument, "invalid project asset role")
	}
	var updated domain.CreatorProject
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var c1, c2 int
		if conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM creator_projects WHERE id=?`, projectID).Scan(&c1) != nil || c1 == 0 {
			return domain.NewError(domain.ErrNotFound, "project not found")
		}
		if conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE id=? AND deleted_at IS NULL`, assetID).Scan(&c2) != nil || c2 == 0 {
			return domain.NewError(domain.ErrNotFound, "asset not found")
		}
		now := formatTime(time.Now().UTC())
		if _, err := conn.ExecContext(ctx, `INSERT INTO project_assets(project_id,asset_id,role,position,added_at) VALUES(?,?,?,?,?) ON CONFLICT(project_id,asset_id) DO UPDATE SET role=excluded.role,position=excluded.position`, projectID, assetID, string(role), pos, now); err != nil {
			return err
		}
		_, _ = conn.ExecContext(ctx, `UPDATE creator_projects SET revision=revision+1,updated_at=? WHERE id=?`, now, projectID)
		var err error
		updated, err = loadProject(ctx, conn, projectID, true)
		return err
	})
	return updated, err
}

func (s *Store) UnlinkProjectAsset(ctx context.Context, projectID, assetID string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM project_assets WHERE project_id=? AND asset_id=?`, projectID, assetID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "project asset link not found")
		}
		_, _ = conn.ExecContext(ctx, `UPDATE creator_projects SET revision=revision+1,updated_at=? WHERE id=?`, formatTime(time.Now().UTC()), projectID)
		return nil
	})
}

func (s *Store) PromoteProject(ctx context.Context, projectID string, targetStage domain.ProjectStage, cascadeAssets bool) (domain.CreatorProject, []string, error) {
	if !targetStage.Valid() {
		return domain.CreatorProject{}, nil, domain.NewError(domain.ErrInvalidArgument, "invalid target stage")
	}
	var updated domain.CreatorProject
	var cascaded []string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		cur, err := loadProject(ctx, conn, projectID, false)
		if err != nil {
			return err
		}
		now := formatTime(time.Now().UTC())
		if _, err := conn.ExecContext(ctx, `UPDATE creator_projects SET stage=?,revision=revision+1,updated_at=? WHERE id=?`, string(targetStage), now, cur.ID); err != nil {
			return err
		}
		if cascadeAssets {
			as := domain.AssetStage(targetStage)
			if !as.Valid() {
				as = domain.StageBuilding
			}
			for _, pa := range cur.Assets {
				if _, err := conn.ExecContext(ctx, `UPDATE assets SET stage=?,revision=revision+1,updated_at=? WHERE id=? AND deleted_at IS NULL`, string(as), now, pa.AssetID); err == nil {
					cascaded = append(cascaded, pa.AssetID)
				}
			}
		}
		updated, err = loadProject(ctx, conn, cur.ID, true)
		return err
	})
	return updated, cascaded, err
}

func (s *Store) IncrementProjectExport(ctx context.Context, projectID string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `UPDATE creator_projects SET export_count=export_count+1,updated_at=? WHERE id=?`, formatTime(time.Now().UTC()), projectID)
		return err
	})
}

func loadProject(ctx context.Context, q dbExecQuerier, idOrSlug string, hydrateAssets bool) (domain.CreatorProject, error) {
	p, err := scanProject(q.QueryRowContext(ctx, `SELECT `+projectSelectCols+` FROM creator_projects WHERE id=? OR slug=?`, idOrSlug, idOrSlug))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.CreatorProject{}, domain.NewError(domain.ErrNotFound, "project not found")
	}
	if err != nil {
		return domain.CreatorProject{}, err
	}
	paRows, err := q.QueryContext(ctx, `SELECT project_id,asset_id,role,position,added_at FROM project_assets WHERE project_id=? ORDER BY position,asset_id`, p.ID)
	if err != nil {
		return domain.CreatorProject{}, err
	}
	for paRows.Next() {
		var pa domain.ProjectAsset
		var role, added string
		if paRows.Scan(&pa.ProjectID, &pa.AssetID, &role, &pa.Position, &added) == nil {
			pa.Role, pa.AddedAt = domain.ProjectAssetRole(role), parseTime(added)
			p.Assets = append(p.Assets, pa)
		}
	}
	paRows.Close()
	if hydrateAssets {
		for i := range p.Assets {
			if a, err := loadAssetByID(ctx, q, p.Assets[i].AssetID); err == nil {
				p.Assets[i].Asset = &a
			}
		}
	}
	return p, nil
}

func scanProject(sc rowScanner) (domain.CreatorProject, error) {
	var p domain.CreatorProject
	var stage, tier, tagsRaw, cr, up string
	if err := sc.Scan(&p.ID, &p.Slug, &p.Title, &p.Summary, &stage, &p.MarkdownDoc, &p.CoverAssetID, &tier, &p.PriceCents, &p.Currency, &p.SalesCount, &p.RevenueCents, &p.ExportCount, &p.ShowcaseURL, &p.HideBranding, &p.CustomFooter, &tagsRaw, &p.Revision, &cr, &up); err != nil {
		return domain.CreatorProject{}, err
	}
	p.Stage, p.LicenseTier = domain.ProjectStage(stage), domain.LicenseTier(tier)
	_ = json.Unmarshal([]byte(tagsRaw), &p.Tags)
	if p.Tags == nil {
		p.Tags = []string{}
	}
	p.CreatedAt, p.UpdatedAt = parseTime(cr), parseTime(up)
	return p, nil
}
