package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func validateTranslationEntityType(t string) error {
	if t != "asset" && t != "project" {
		return domain.NewError(domain.ErrInvalidArgument, "entity_type must be asset or project")
	}
	return nil
}

func (s *Store) ListTranslations(ctx context.Context, entityType, entityID string) ([]domain.ContentTranslation, error) {
	if err := validateTranslationEntityType(entityType); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `
SELECT entity_type,entity_id,locale,title,summary,note,markdown_doc,source_hash,provider_mode,updated_at
FROM content_translations WHERE entity_type=? AND entity_id=? ORDER BY locale ASC`,
		entityType, strings.TrimSpace(entityID),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ContentTranslation{}
	for rows.Next() {
		var tr domain.ContentTranslation
		var upd string
		if err := rows.Scan(&tr.EntityType, &tr.EntityID, &tr.Locale, &tr.Title, &tr.Summary, &tr.Note, &tr.MarkdownDoc, &tr.SourceHash, &tr.ProviderMode, &upd); err != nil {
			return nil, err
		}
		tr.UpdatedAt = parseTime(upd)
		out = append(out, tr)
	}
	return out, rows.Err()
}

func (s *Store) ListTranslationsForEntities(ctx context.Context, entityType string, entityIDs []string) ([]domain.ContentTranslation, error) {
	if err := validateTranslationEntityType(entityType); err != nil {
		return nil, err
	}
	if len(entityIDs) == 0 {
		return []domain.ContentTranslation{}, nil
	}
	placeholders := make([]string, len(entityIDs))
	args := make([]any, 0, len(entityIDs)+1)
	args = append(args, entityType)
	for i, id := range entityIDs {
		placeholders[i] = "?"
		args = append(args, id)
	}
	rows, err := s.db.QueryContext(ctx, `
SELECT entity_type,entity_id,locale,title,summary,note,markdown_doc,source_hash,provider_mode,updated_at
FROM content_translations WHERE entity_type=? AND entity_id IN (`+strings.Join(placeholders, ",")+`)
ORDER BY entity_id ASC, locale ASC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ContentTranslation{}
	for rows.Next() {
		var tr domain.ContentTranslation
		var upd string
		if err := rows.Scan(&tr.EntityType, &tr.EntityID, &tr.Locale, &tr.Title, &tr.Summary, &tr.Note, &tr.MarkdownDoc, &tr.SourceHash, &tr.ProviderMode, &upd); err != nil {
			return nil, err
		}
		tr.UpdatedAt = parseTime(upd)
		out = append(out, tr)
	}
	return out, rows.Err()
}

func (s *Store) GetTranslation(ctx context.Context, entityType, entityID, locale string) (domain.ContentTranslation, error) {
	if err := validateTranslationEntityType(entityType); err != nil {
		return domain.ContentTranslation{}, err
	}
	var tr domain.ContentTranslation
	var upd string
	err := s.db.QueryRowContext(ctx, `
SELECT entity_type,entity_id,locale,title,summary,note,markdown_doc,source_hash,provider_mode,updated_at
FROM content_translations WHERE entity_type=? AND entity_id=? AND locale=?`,
		entityType, strings.TrimSpace(entityID), strings.TrimSpace(locale),
	).Scan(&tr.EntityType, &tr.EntityID, &tr.Locale, &tr.Title, &tr.Summary, &tr.Note, &tr.MarkdownDoc, &tr.SourceHash, &tr.ProviderMode, &upd)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ContentTranslation{}, domain.NewError(domain.ErrNotFound, "translation not found")
	}
	if err != nil {
		return domain.ContentTranslation{}, err
	}
	tr.UpdatedAt = parseTime(upd)
	return tr, nil
}

func (s *Store) UpsertTranslation(ctx context.Context, tr domain.ContentTranslation) (domain.ContentTranslation, error) {
	if err := s.requireWritable(); err != nil {
		return domain.ContentTranslation{}, err
	}
	if err := validateTranslationEntityType(tr.EntityType); err != nil {
		return domain.ContentTranslation{}, err
	}
	tr.EntityID = strings.TrimSpace(tr.EntityID)
	tr.Locale = strings.TrimSpace(tr.Locale)
	if tr.EntityID == "" || tr.Locale == "" {
		return domain.ContentTranslation{}, domain.NewError(domain.ErrInvalidArgument, "entity_id and locale are required")
	}
	if tr.ProviderMode == "" {
		tr.ProviderMode = "manual"
	}
	tr.UpdatedAt = time.Now().UTC()
	_, err := s.db.ExecContext(ctx, `
INSERT INTO content_translations(entity_type,entity_id,locale,title,summary,note,markdown_doc,source_hash,provider_mode,updated_at)
VALUES(?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(entity_type,entity_id,locale) DO UPDATE SET
  title=excluded.title,summary=excluded.summary,note=excluded.note,markdown_doc=excluded.markdown_doc,
  source_hash=excluded.source_hash,provider_mode=excluded.provider_mode,updated_at=excluded.updated_at`,
		tr.EntityType, tr.EntityID, tr.Locale, tr.Title, tr.Summary, tr.Note, tr.MarkdownDoc,
		tr.SourceHash, tr.ProviderMode, formatTime(tr.UpdatedAt),
	)
	return tr, err
}

func (s *Store) DeleteTranslation(ctx context.Context, entityType, entityID, locale string) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	if err := validateTranslationEntityType(entityType); err != nil {
		return err
	}
	res, err := s.db.ExecContext(ctx, `DELETE FROM content_translations WHERE entity_type=? AND entity_id=? AND locale=?`,
		entityType, strings.TrimSpace(entityID), strings.TrimSpace(locale),
	)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewError(domain.ErrNotFound, "translation not found")
	}
	return nil
}

func (s *Store) ListGlossaryTerms(ctx context.Context, targetLocale string) ([]domain.GlossaryTerm, error) {
	loc := strings.TrimSpace(targetLocale)
	rows, err := s.db.QueryContext(ctx, `
SELECT id,source_term,target_locale,target_term,locked,updated_at
FROM glossary_terms WHERE (?='' OR target_locale=?) ORDER BY source_term ASC, target_locale ASC`, loc, loc)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.GlossaryTerm{}
	for rows.Next() {
		var g domain.GlossaryTerm
		var locked int
		var upd string
		if err := rows.Scan(&g.ID, &g.SourceTerm, &g.TargetLocale, &g.TargetTerm, &locked, &upd); err != nil {
			return nil, err
		}
		g.Locked = locked != 0
		g.UpdatedAt = parseTime(upd)
		out = append(out, g)
	}
	return out, rows.Err()
}

func (s *Store) UpsertGlossaryTerm(ctx context.Context, g domain.GlossaryTerm) (domain.GlossaryTerm, error) {
	if err := s.requireWritable(); err != nil {
		return domain.GlossaryTerm{}, err
	}
	g.SourceTerm = strings.TrimSpace(g.SourceTerm)
	g.TargetLocale = strings.TrimSpace(g.TargetLocale)
	g.TargetTerm = strings.TrimSpace(g.TargetTerm)
	if g.SourceTerm == "" || g.TargetLocale == "" || g.TargetTerm == "" {
		return domain.GlossaryTerm{}, domain.NewError(domain.ErrInvalidArgument, "source_term, target_locale, and target_term are required")
	}
	if g.ID == "" {
		g.ID = NewGlossaryID()
	}
	g.UpdatedAt = time.Now().UTC()
	lockedInt := 0
	if g.Locked {
		lockedInt = 1
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO glossary_terms(id,source_term,target_locale,target_term,locked,updated_at)
VALUES(?,?,?,?,?,?)
ON CONFLICT(source_term,target_locale) DO UPDATE SET
  target_term=excluded.target_term,locked=excluded.locked,updated_at=excluded.updated_at`,
			g.ID, g.SourceTerm, g.TargetLocale, g.TargetTerm, lockedInt, formatTime(g.UpdatedAt),
		)
		if err != nil {
			return err
		}
		var upd string
		return conn.QueryRowContext(ctx,
			`SELECT id,locked,updated_at FROM glossary_terms WHERE source_term=? AND target_locale=?`,
			g.SourceTerm, g.TargetLocale,
		).Scan(&g.ID, &lockedInt, &upd)
	})
	return g, err
}

func (s *Store) DeleteGlossaryTerm(ctx context.Context, id string) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	res, err := s.db.ExecContext(ctx, `DELETE FROM glossary_terms WHERE id=?`, strings.TrimSpace(id))
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewError(domain.ErrNotFound, "glossary term not found")
	}
	return nil
}
