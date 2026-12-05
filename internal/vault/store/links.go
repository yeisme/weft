package store

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// ValidateVersionedSolutionRef verifies that solutionRef is a versioned
// promptrepo:// reference (e.g. promptrepo://official/image/x@1.0.0-beta.1).
func ValidateVersionedSolutionRef(ref string) bool {
	s := strings.TrimSpace(ref)
	if !strings.HasPrefix(s, "promptrepo://") {
		return false
	}
	rest := strings.TrimPrefix(s, "promptrepo://")
	at := strings.LastIndex(rest, "@")
	if at <= 0 || at == len(rest)-1 {
		return false
	}
	pathPart := rest[:at]
	verPart := rest[at+1:]
	if q := strings.IndexByte(verPart, '?'); q >= 0 {
		verPart = verPart[:q]
	}
	return strings.Count(pathPart, "/") >= 2 && strings.TrimSpace(verPart) != ""
}

// CreateLink associates a Vault asset with a versioned promptrepo:// ref in
// template_asset_links (never touching any Git template repository).
func (s *Store) CreateLink(ctx context.Context, link domain.TemplateAssetLink) (domain.TemplateAssetLink, error) {
	link.AssetID = strings.TrimSpace(link.AssetID)
	link.RepoID = strings.TrimSpace(link.RepoID)
	link.SolutionRef = strings.TrimSpace(link.SolutionRef)
	link.Role = strings.TrimSpace(link.Role)
	link.Locale = strings.TrimSpace(link.Locale)
	if link.Locale == "" {
		link.Locale = "en"
	}

	if link.AssetID == "" || link.RepoID == "" {
		return domain.TemplateAssetLink{}, domain.NewError(domain.ErrInvalidArgument, "asset_id and repo_id are required")
	}
	if !ValidateVersionedSolutionRef(link.SolutionRef) {
		return domain.TemplateAssetLink{}, domain.NewError(domain.ErrInvalidArgument, "solution_ref must be a versioned promptrepo:// reference (e.g. promptrepo://repo/pkg/id@version)")
	}
	if !link.Purpose.Valid() {
		return domain.TemplateAssetLink{}, domain.NewError(domain.ErrInvalidArgument, "invalid template link purpose")
	}
	if len(bytes.TrimSpace(link.BindingJSON)) > 0 && !json.Valid(link.BindingJSON) {
		return domain.TemplateAssetLink{}, domain.NewError(domain.ErrInvalidArgument, "binding_json must be valid JSON")
	}
	if link.ID == "" {
		link.ID = NewLinkID()
	}
	if link.CreatedAt.IsZero() {
		link.CreatedAt = time.Now().UTC()
	}

	var stored domain.TemplateAssetLink
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var assetExists int
		if err := conn.QueryRowContext(ctx,
			`SELECT COUNT(*) FROM assets WHERE id = ? AND deleted_at IS NULL`, link.AssetID,
		).Scan(&assetExists); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to verify linked asset", err)
		}
		if assetExists == 0 {
			return domain.NewError(domain.ErrNotFound, "asset not found")
		}

		if _, err := conn.ExecContext(ctx, `
			INSERT INTO template_asset_links(
				id, asset_id, repo_id, solution_ref, role, locale,
				purpose, pinned_template_digest, binding_json, created_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(asset_id, solution_ref, role, purpose) DO UPDATE SET
				repo_id = excluded.repo_id,
				locale = excluded.locale,
				pinned_template_digest = excluded.pinned_template_digest,
				binding_json = excluded.binding_json`,
			link.ID,
			link.AssetID,
			link.RepoID,
			link.SolutionRef,
			link.Role,
			link.Locale,
			string(link.Purpose),
			nullIfEmpty(link.PinnedTemplateDigest),
			nullIfEmpty(string(bytes.TrimSpace(link.BindingJSON))),
			formatTime(link.CreatedAt),
		); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to save template asset link", err)
		}

		row := conn.QueryRowContext(ctx, `
			SELECT id, asset_id, repo_id, solution_ref, role, locale,
			       purpose, pinned_template_digest, binding_json, created_at
			FROM template_asset_links
			WHERE asset_id = ? AND solution_ref = ? AND role = ? AND purpose = ?`,
			link.AssetID, link.SolutionRef, link.Role, string(link.Purpose),
		)
		var err error
		stored, err = scanTemplateAssetLink(row)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to load stored template asset link", err)
		}
		return nil
	})
	if err != nil {
		return domain.TemplateAssetLink{}, err
	}
	return stored, nil
}

// ListLinks queries template_asset_links filtered by optional solutionRef, role,
// and locale. Links whose backing asset was soft-deleted are excluded.
func (s *Store) ListLinks(ctx context.Context, solutionRef, role, locale string) ([]domain.TemplateAssetLink, error) {
	where := []string{`a.deleted_at IS NULL`}
	args := make([]any, 0, 3)

	if ref := strings.TrimSpace(solutionRef); ref != "" {
		where = append(where, `l.solution_ref = ?`)
		args = append(args, ref)
	}
	if r := strings.TrimSpace(role); r != "" {
		where = append(where, `l.role = ?`)
		args = append(args, r)
	}
	if loc := strings.TrimSpace(locale); loc != "" {
		where = append(where, `l.locale = ?`)
		args = append(args, loc)
	}

	query := `
		SELECT l.id, l.asset_id, l.repo_id, l.solution_ref, l.role, l.locale,
		       l.purpose, l.pinned_template_digest, l.binding_json, l.created_at
		FROM template_asset_links l
		JOIN assets a ON a.id = l.asset_id
		WHERE ` + strings.Join(where, " AND ") + `
		ORDER BY l.created_at DESC, l.id DESC`

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to list template asset links", err)
	}
	defer rows.Close()

	links := make([]domain.TemplateAssetLink, 0)
	for rows.Next() {
		l, err := scanTemplateAssetLink(rows)
		if err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan template asset link", err)
		}
		links = append(links, l)
	}
	if err := rows.Err(); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed iterating template asset links", err)
	}
	return links, nil
}

// DeleteLink deletes a template_asset_links row by ID.
func (s *Store) DeleteLink(ctx context.Context, id string) error {
	if strings.TrimSpace(id) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "link id is required")
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM template_asset_links WHERE id = ?`, id)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to delete template asset link", err)
		}
		if affected, _ := res.RowsAffected(); affected == 0 {
			return domain.NewError(domain.ErrNotFound, "template asset link not found")
		}
		return nil
	})
}

func scanTemplateAssetLink(sc rowScanner) (domain.TemplateAssetLink, error) {
	var (
		l         domain.TemplateAssetLink
		purpose   string
		pinned    sql.NullString
		binding   sql.NullString
		createdAt string
	)
	if err := sc.Scan(
		&l.ID, &l.AssetID, &l.RepoID, &l.SolutionRef, &l.Role, &l.Locale,
		&purpose, &pinned, &binding, &createdAt,
	); err != nil {
		return domain.TemplateAssetLink{}, err
	}
	l.Purpose = domain.LinkPurpose(purpose)
	if pinned.Valid {
		l.PinnedTemplateDigest = pinned.String
	}
	if binding.Valid && binding.String != "" {
		l.BindingJSON = json.RawMessage(binding.String)
	}
	l.CreatedAt = parseTime(createdAt)
	return l, nil
}
