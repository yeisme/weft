package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
)

const (
	defaultListLimit = 50
	maxListLimit     = 200
)

// CreateAsset inserts the blob record (idempotently), creates an active asset
// row with an ast_<ULID> identifier, stores normalized snake_case tags, and
// populates asset_fts inside one BEGIN IMMEDIATE transaction.
func (s *Store) CreateAsset(ctx context.Context, asset domain.Asset, blob domain.BlobMeta) (domain.Asset, error) {
	if !cas.IsValidSHA256(blob.SHA256) {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "valid 64-char sha256 digest is required")
	}
	if !cas.AllowedMIME(blob.MIME) {
		return domain.Asset{}, domain.NewError(domain.ErrUnsupportedMedia, "unsupported blob MIME")
	}
	if blob.Size <= 0 || strings.TrimSpace(blob.MIME) == "" {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "blob size and mime are required")
	}

	if asset.ID == "" {
		asset.ID = NewAssetID()
	}
	asset.BlobSHA256 = blob.SHA256
	if asset.Kind == "" {
		asset.Kind = domain.AssetKindReference
	}
	if !asset.Kind.Valid() {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset kind")
	}
	if !asset.Slot.Valid() {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset slot")
	}
	if !asset.ViewID.Valid() {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset view_id")
	}
	if asset.Rights == "" {
		asset.Rights = domain.RightsUserPrivate
	}
	if !asset.Rights.Valid() {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset rights")
	}
	if asset.Sensitivity == "" {
		asset.Sensitivity = domain.SensitivityNormal
	}
	if !asset.Sensitivity.Valid() {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset sensitivity")
	}
	if asset.QAStatus == "" {
		asset.QAStatus = domain.QAPending
	}
	if !asset.QAStatus.Valid() {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset qa_status")
	}

	asset.SourceLabel = SanitizeSourceLabel(asset.SourceLabel)
	cleanTags, err := validateAndDedupeTags(asset.Tags)
	if err != nil {
		return domain.Asset{}, err
	}
	asset.Tags = cleanTags

	now := time.Now().UTC()
	if asset.CreatedAt.IsZero() {
		asset.CreatedAt = now
	}
	if asset.UpdatedAt.IsZero() {
		asset.UpdatedAt = asset.CreatedAt
	}
	if blob.CreatedAt.IsZero() {
		blob.CreatedAt = asset.CreatedAt
	}
	asset.Revision = 1

	var paletteJSON sql.NullString
	if len(blob.Palette) > 0 {
		raw, err := json.Marshal(blob.Palette)
		if err != nil {
			return domain.Asset{}, domain.WrapError(domain.ErrInternal, "failed to encode palette", err)
		}
		paletteJSON = sql.NullString{String: string(raw), Valid: true}
	}

	var created domain.Asset
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT OR IGNORE INTO blobs(
				sha256, size, mime, media_kind, duration_ms, width, height,
				has_alpha, alpha_coverage, edge_fringe_ratio, fake_alpha_suspect,
				palette, phash, analysis_version, created_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			blob.SHA256,
			blob.Size,
			blob.MIME, cas.MediaKind(blob.MIME), blob.DurationMS,
			nullInt(blob.Width),
			nullInt(blob.Height),
			nullBoolPtr(blob.HasAlpha),
			nullFloatPtr(blob.AlphaCoverage),
			nullFloatPtr(blob.EdgeFringeRatio),
			nullBoolPtr(blob.FakeAlphaSuspect),
			paletteJSON,
			nullUint64Ptr(blob.PHash),
			blob.AnalysisVersion,
			formatTime(blob.CreatedAt),
		)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to insert vault blob", err)
		}

		_, err = conn.ExecContext(ctx, `
			INSERT INTO assets(
				id, blob_sha256, kind, slot, view_id,
				title, note, rights, sensitivity, qa_status,
				source_label, revision, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
			asset.ID,
			asset.BlobSHA256,
			string(asset.Kind),
			nullIfEmpty(string(asset.Slot)),
			nullIfEmpty(string(asset.ViewID)),
			asset.Title,
			asset.Note,
			string(asset.Rights),
			string(asset.Sensitivity),
			string(asset.QAStatus),
			nullIfEmpty(asset.SourceLabel),
			formatTime(asset.CreatedAt),
			formatTime(asset.UpdatedAt),
		)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to insert vault asset", err)
		}

		var rowID int64
		if err := conn.QueryRowContext(ctx, `SELECT rowid FROM assets WHERE id = ?`, asset.ID).Scan(&rowID); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to query inserted asset rowid", err)
		}

		for _, tag := range asset.Tags {
			if _, err := conn.ExecContext(ctx,
				`INSERT OR IGNORE INTO asset_tags(asset_id, ns, value) VALUES (?, ?, ?)`,
				asset.ID, tag.NS, tag.Value,
			); err != nil {
				return domain.WrapError(domain.ErrInternal, "failed to insert asset tags", err)
			}
		}

		tagsText := formatTagsForFTS(asset.Tags)
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO asset_fts(rowid, title, note, tags) VALUES (?, ?, ?, ?)`,
			rowID, asset.Title, asset.Note, tagsText,
		); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to index asset in FTS5", err)
		}

		created, err = loadAssetByID(ctx, conn, asset.ID)
		return err
	})
	if err != nil {
		return domain.Asset{}, err
	}
	return created, nil
}

// FindActiveAssetByBlobSHA returns the earliest non-deleted asset referencing
// sha256Hex, supporting idempotent deduplicated asset ingestion.
func (s *Store) FindActiveAssetByBlobSHA(ctx context.Context, sha256Hex string) (domain.Asset, bool, error) {
	if !cas.IsValidSHA256(sha256Hex) {
		return domain.Asset{}, false, domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	var id string
	err := s.db.QueryRowContext(ctx,
		`SELECT id FROM assets WHERE blob_sha256 = ? AND deleted_at IS NULL ORDER BY created_at ASC, id ASC LIMIT 1`,
		sha256Hex,
	).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Asset{}, false, nil
	}
	if err != nil {
		return domain.Asset{}, false, domain.WrapError(domain.ErrInternal, "failed to look up active asset by sha256", err)
	}
	asset, err := loadAssetByID(ctx, s.db, id)
	if err != nil {
		return domain.Asset{}, false, err
	}
	return asset, true, nil
}

// GetAsset loads a single active (non-deleted) asset with its BlobMeta and Tags.
func (s *Store) GetAsset(ctx context.Context, id string) (domain.Asset, error) {
	if strings.TrimSpace(id) == "" {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "asset id is required")
	}
	return loadAssetByID(ctx, s.db, id)
}

// GetBlob loads stored blob metadata and analysis results by SHA-256 digest.
func (s *Store) GetBlob(ctx context.Context, sha256Hex string) (domain.BlobMeta, error) {
	if !cas.IsValidSHA256(sha256Hex) {
		return domain.BlobMeta{}, domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	row := s.db.QueryRowContext(ctx, `
		SELECT sha256, size, mime, media_kind, duration_ms, width, height,
		       has_alpha, alpha_coverage, edge_fringe_ratio, fake_alpha_suspect,
		       palette, phash, analysis_version, created_at
		FROM blobs WHERE sha256 = ?`, sha256Hex)
	b, err := scanBlobMeta(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.BlobMeta{}, domain.NewError(domain.ErrNotFound, "blob not found")
	}
	if err != nil {
		return domain.BlobMeta{}, domain.WrapError(domain.ErrInternal, "failed to load blob metadata", err)
	}
	return b, nil
}

// UpdateBlobAnalysis persists pure-Go media analysis metrics onto blobs.
func (s *Store) UpdateBlobAnalysis(ctx context.Context, blob domain.BlobMeta) error {
	if !cas.IsValidSHA256(blob.SHA256) {
		return domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	var paletteJSON sql.NullString
	if len(blob.Palette) > 0 {
		raw, err := json.Marshal(blob.Palette)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to encode palette", err)
		}
		paletteJSON = sql.NullString{String: string(raw), Valid: true}
	}

	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `
			UPDATE blobs SET
				width = COALESCE(?, width),
				height = COALESCE(?, height),
				has_alpha = ?,
				alpha_coverage = ?,
				edge_fringe_ratio = ?,
				fake_alpha_suspect = ?,
				palette = ?,
				phash = COALESCE(?, phash),
				analysis_version = ?
			WHERE sha256 = ?`,
			nullInt(blob.Width),
			nullInt(blob.Height),
			nullBoolPtr(blob.HasAlpha),
			nullFloatPtr(blob.AlphaCoverage),
			nullFloatPtr(blob.EdgeFringeRatio),
			nullBoolPtr(blob.FakeAlphaSuspect),
			paletteJSON,
			nullUint64Ptr(blob.PHash),
			blob.AnalysisVersion,
			blob.SHA256,
		)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to update blob analysis", err)
		}
		affected, _ := res.RowsAffected()
		if affected == 0 {
			return domain.NewError(domain.ErrNotFound, "blob not found")
		}
		return nil
	})
}

// UpdateAsset applies a partial metadata patch with strict optimistic locking
// on assets.revision (returning 412 REVISION_CONFLICT with current weak ETag).
// Updates to asset_fts ALWAYS rewrite all three columns (title, note, tags) to
// obey modernc.org/sqlite FTS5 contentless_delete=1 rules.
func (s *Store) UpdateAsset(ctx context.Context, id string, expectedRev int64, patch kernel.UpdateAssetPatch) (domain.Asset, error) {
	if strings.TrimSpace(id) == "" {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "asset id is required")
	}
	if expectedRev <= 0 {
		return domain.Asset{}, domain.NewError(domain.ErrPreconditionRequired, "If-Match revision precondition is required")
	}

	var updated domain.Asset
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var (
			rowID     int64
			curRev    int64
			curTitle  string
			curNote   string
			curKind   string
			curSlot   sql.NullString
			curViewID sql.NullString
			curRights string
			curSens   string
			curQA     string
		)
		err := conn.QueryRowContext(ctx, `
			SELECT rowid, revision, title, note, kind, slot, view_id, rights, sensitivity, qa_status
			FROM assets WHERE id = ? AND deleted_at IS NULL`, id).Scan(
			&rowID, &curRev, &curTitle, &curNote, &curKind,
			&curSlot, &curViewID, &curRights, &curSens, &curQA,
		)
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "asset not found")
		}
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to load asset for update", err)
		}
		if curRev != expectedRev {
			return domain.NewError(domain.ErrRevisionConflict, "asset revision conflict").WithDetails(map[string]any{
				"current":          fmt.Sprintf(`W/"%d"`, curRev),
				"current_revision": curRev,
			})
		}

		nextTitle := curTitle
		if patch.Title != nil {
			nextTitle = *patch.Title
		}
		nextNote := curNote
		if patch.Note != nil {
			nextNote = *patch.Note
		}
		nextKind := domain.AssetKind(curKind)
		if patch.Kind != nil {
			if !patch.Kind.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset kind")
			}
			nextKind = *patch.Kind
		}
		nextSlot := domain.AssetSlot(curSlot.String)
		if patch.Slot != nil {
			if !patch.Slot.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset slot")
			}
			nextSlot = *patch.Slot
		}
		nextViewID := domain.AssetViewID(curViewID.String)
		if patch.ViewID != nil {
			if !patch.ViewID.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset view_id")
			}
			nextViewID = *patch.ViewID
		}
		nextRights := domain.AssetRights(curRights)
		if patch.Rights != nil {
			if !patch.Rights.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset rights")
			}
			nextRights = *patch.Rights
		}
		nextSens := domain.AssetSensitivity(curSens)
		if patch.Sensitivity != nil {
			if !patch.Sensitivity.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset sensitivity")
			}
			nextSens = *patch.Sensitivity
		}
		nextQA := domain.QAStatus(curQA)
		if patch.QAStatus != nil {
			if !patch.QAStatus.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset qa_status")
			}
			nextQA = *patch.QAStatus
		}

		var nextTags []domain.AssetTag
		if patch.ReplaceTags {
			var err error
			nextTags, err = validateAndDedupeTags(patch.Tags)
			if err != nil {
				return err
			}
		}

		now := formatTime(time.Now().UTC())
		res, err := conn.ExecContext(ctx, `
			UPDATE assets SET
				title = ?, note = ?, kind = ?, slot = ?, view_id = ?,
				rights = ?, sensitivity = ?, qa_status = ?,
				revision = revision + 1, updated_at = ?
			WHERE id = ? AND revision = ? AND deleted_at IS NULL`,
			nextTitle,
			nextNote,
			string(nextKind),
			nullIfEmpty(string(nextSlot)),
			nullIfEmpty(string(nextViewID)),
			string(nextRights),
			string(nextSens),
			string(nextQA),
			now,
			id,
			expectedRev,
		)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to update asset", err)
		}
		if affected, _ := res.RowsAffected(); affected == 0 {
			return domain.NewError(domain.ErrRevisionConflict, "asset revision conflict")
		}

		if patch.ReplaceTags {
			if _, err := conn.ExecContext(ctx, `DELETE FROM asset_tags WHERE asset_id = ?`, id); err != nil {
				return domain.WrapError(domain.ErrInternal, "failed to replace asset tags", err)
			}
			for _, tag := range nextTags {
				if _, err := conn.ExecContext(ctx,
					`INSERT OR IGNORE INTO asset_tags(asset_id, ns, value) VALUES (?, ?, ?)`,
					id, tag.NS, tag.Value,
				); err != nil {
					return domain.WrapError(domain.ErrInternal, "failed to insert asset tags", err)
				}
			}
		} else {
			nextTags, err = loadAssetTags(ctx, conn, id)
			if err != nil {
				return err
			}
		}

		// CRITICAL (modernc.org/sqlite FTS5 contentless_delete=1):
		// NEVER execute a partial-column UPDATE on asset_fts. Always update ALL columns.
		tagsText := formatTagsForFTS(nextTags)
		if _, err := conn.ExecContext(ctx,
			`UPDATE asset_fts SET title = ?, note = ?, tags = ? WHERE rowid = ?`,
			nextTitle, nextNote, tagsText, rowID,
		); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to update asset FTS5 index", err)
		}

		updated, err = loadAssetByID(ctx, conn, id)
		return err
	})
	if err != nil {
		return domain.Asset{}, err
	}
	return updated, nil
}

// DeleteAsset soft-deletes an asset (setting deleted_at) after verifying
// expectedRev and removes its row from asset_fts immediately.
func (s *Store) DeleteAsset(ctx context.Context, id string, expectedRev int64) error {
	if strings.TrimSpace(id) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "asset id is required")
	}
	if expectedRev <= 0 {
		return domain.NewError(domain.ErrPreconditionRequired, "If-Match revision precondition is required")
	}

	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var (
			rowID  int64
			curRev int64
		)
		err := conn.QueryRowContext(ctx,
			`SELECT rowid, revision FROM assets WHERE id = ? AND deleted_at IS NULL`, id,
		).Scan(&rowID, &curRev)
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "asset not found")
		}
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to load asset for deletion", err)
		}
		if curRev != expectedRev {
			return domain.NewError(domain.ErrRevisionConflict, "asset revision conflict").WithDetails(map[string]any{
				"current":          fmt.Sprintf(`W/"%d"`, curRev),
				"current_revision": curRev,
			})
		}

		now := formatTime(time.Now().UTC())
		if _, err := conn.ExecContext(ctx, `
			UPDATE assets SET deleted_at = ?, updated_at = ?, revision = revision + 1
			WHERE id = ? AND revision = ? AND deleted_at IS NULL`,
			now, now, id, expectedRev,
		); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to soft-delete asset", err)
		}
		if _, err := conn.ExecContext(ctx, `DELETE FROM asset_fts WHERE rowid = ?`, rowID); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to remove deleted asset from FTS5 index", err)
		}
		return nil
	})
}

// ListAssets searches and filters active Vault assets.
// Queries whose tokens are all >=3 Unicode runes use FTS5 trigram MATCH (fast
// CJK & ASCII substring search); queries containing any token <3 runes fall
// back to escaped LIKE across title, note, and asset_tags.
func (s *Store) ListAssets(ctx context.Context, q kernel.ListAssetsQuery) (kernel.AssetPage, error) {
	if q.Kind != "" && !q.Kind.Valid() {
		return kernel.AssetPage{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset kind filter")
	}
	if q.Slot != "" && !q.Slot.Valid() {
		return kernel.AssetPage{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset slot filter")
	}
	if q.QAStatus != "" && !q.QAStatus.Valid() {
		return kernel.AssetPage{}, domain.NewError(domain.ErrInvalidArgument, "invalid qa_status filter")
	}

	limit := q.Limit
	if limit <= 0 {
		limit = defaultListLimit
	}
	if limit > maxListLimit {
		limit = maxListLimit
	}

	offset := 0
	if strings.TrimSpace(q.Cursor) != "" {
		parsed, err := strconv.Atoi(strings.TrimSpace(q.Cursor))
		if err != nil || parsed < 0 {
			return kernel.AssetPage{}, domain.NewError(domain.ErrInvalidArgument, "invalid pagination cursor")
		}
		offset = parsed
	}

	joins := []string{`JOIN blobs b ON b.sha256 = a.blob_sha256`}
	where := []string{`a.deleted_at IS NULL`}
	args := make([]any, 0, 8)

	if q.Kind != "" {
		where = append(where, `a.kind = ?`)
		args = append(args, string(q.Kind))
	}
	if q.Slot != "" {
		where = append(where, `a.slot = ?`)
		args = append(args, string(q.Slot))
	}
	if q.QAStatus != "" {
		where = append(where, `a.qa_status = ?`)
		args = append(args, string(q.QAStatus))
	}
	if !q.IncludeRestricted {
		where = append(where, `a.sensitivity != 'restricted'`)
	}
	if !q.IncludeUserPrivate {
		where = append(where, `a.rights != 'user-private'`)
	}
	if q.TagNS != "" && q.TagValue != "" {
		where = append(where, `EXISTS (SELECT 1 FROM asset_tags t WHERE t.asset_id = a.id AND t.ns = ? AND t.value = ?)`)
		args = append(args, q.TagNS, q.TagValue)
	} else if q.TagNS != "" {
		where = append(where, `EXISTS (SELECT 1 FROM asset_tags t WHERE t.asset_id = a.id AND t.ns = ?)`)
		args = append(args, q.TagNS)
	} else if q.TagValue != "" {
		where = append(where, `EXISTS (SELECT 1 FROM asset_tags t WHERE t.asset_id = a.id AND t.value = ?)`)
		args = append(args, q.TagValue)
	}

	if queryText := strings.TrimSpace(q.Query); queryText != "" {
		tokens := strings.Fields(queryText)
		useFTS := len(tokens) > 0
		for _, tok := range tokens {
			if utf8.RuneCountInString(tok) < 3 {
				useFTS = false
				break
			}
		}
		if useFTS {
			joins = append(joins, `JOIN asset_fts ON asset_fts.rowid = a.rowid`)
			quoted := make([]string, len(tokens))
			for i, tok := range tokens {
				quoted[i] = `"` + strings.ReplaceAll(tok, `"`, `""`) + `"`
			}
			where = append(where, `asset_fts MATCH ?`)
			args = append(args, strings.Join(quoted, " "))
		} else {
			for _, tok := range tokens {
				pat := "%" + escapeLIKE(tok) + "%"
				where = append(where, `(a.title LIKE ? ESCAPE '\' OR a.note LIKE ? ESCAPE '\' OR EXISTS (SELECT 1 FROM asset_tags t WHERE t.asset_id = a.id AND (t.ns LIKE ? ESCAPE '\' OR t.value LIKE ? ESCAPE '\' OR (t.ns || ':' || t.value) LIKE ? ESCAPE '\')))`)
				args = append(args, pat, pat, pat, pat, pat)
			}
		}
	}

	fromClause := `FROM assets a ` + strings.Join(joins, " ") + ` WHERE ` + strings.Join(where, " AND ")

	var total int
	countSQL := `SELECT COUNT(*) ` + fromClause
	if err := s.db.QueryRowContext(ctx, countSQL, args...).Scan(&total); err != nil {
		return kernel.AssetPage{}, domain.WrapError(domain.ErrInternal, "failed to count vault assets", err)
	}

	selectSQL := `
		SELECT a.id, a.blob_sha256, a.kind, a.slot, a.view_id,
		       a.title, a.note, a.rights, a.sensitivity, a.qa_status,
		       a.source_label, a.revision, a.created_at, a.updated_at, a.deleted_at,
		       b.sha256, b.size, b.mime, b.media_kind, b.duration_ms, b.width, b.height,
		       b.has_alpha, b.alpha_coverage, b.edge_fringe_ratio, b.fake_alpha_suspect,
		       b.palette, b.phash, b.analysis_version, b.created_at
		` + fromClause + `
		ORDER BY a.created_at DESC, a.id DESC
		LIMIT ? OFFSET ?`

	pageArgs := append(append([]any(nil), args...), limit, offset)
	rows, err := s.db.QueryContext(ctx, selectSQL, pageArgs...)
	if err != nil {
		return kernel.AssetPage{}, domain.WrapError(domain.ErrInternal, "failed to query vault assets", err)
	}
	defer rows.Close()

	items := make([]domain.Asset, 0, min(limit, total))
	for rows.Next() {
		a, err := scanAssetWithBlob(rows)
		if err != nil {
			return kernel.AssetPage{}, domain.WrapError(domain.ErrInternal, "failed to scan vault asset", err)
		}
		items = append(items, a)
	}
	if err := rows.Err(); err != nil {
		return kernel.AssetPage{}, domain.WrapError(domain.ErrInternal, "failed iterating vault assets", err)
	}

	for i := range items {
		tags, err := loadAssetTags(ctx, s.db, items[i].ID)
		if err != nil {
			return kernel.AssetPage{}, err
		}
		items[i].Tags = tags
	}

	nextCursor := ""
	if offset+len(items) < total {
		nextCursor = strconv.Itoa(offset + len(items))
	}
	return kernel.AssetPage{
		Items:      items,
		Total:      total,
		NextCursor: nextCursor,
	}, nil
}

func loadAssetByID(ctx context.Context, q dbExecQuerier, id string) (domain.Asset, error) {
	row := q.QueryRowContext(ctx, `
		SELECT a.id, a.blob_sha256, a.kind, a.slot, a.view_id,
		       a.title, a.note, a.rights, a.sensitivity, a.qa_status,
		       a.source_label, a.revision, a.created_at, a.updated_at, a.deleted_at,
		       b.sha256, b.size, b.mime, b.media_kind, b.duration_ms, b.width, b.height,
		       b.has_alpha, b.alpha_coverage, b.edge_fringe_ratio, b.fake_alpha_suspect,
		       b.palette, b.phash, b.analysis_version, b.created_at
		FROM assets a
		JOIN blobs b ON b.sha256 = a.blob_sha256
		WHERE a.id = ? AND a.deleted_at IS NULL`, id)
	asset, err := scanAssetWithBlob(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Asset{}, domain.NewError(domain.ErrNotFound, "asset not found")
	}
	if err != nil {
		return domain.Asset{}, domain.WrapError(domain.ErrInternal, "failed to load asset", err)
	}
	tags, err := loadAssetTags(ctx, q, asset.ID)
	if err != nil {
		return domain.Asset{}, err
	}
	asset.Tags = tags
	return asset, nil
}

func loadAssetTags(ctx context.Context, q dbExecQuerier, assetID string) ([]domain.AssetTag, error) {
	rows, err := q.QueryContext(ctx,
		`SELECT ns, value FROM asset_tags WHERE asset_id = ? ORDER BY ns ASC, value ASC`,
		assetID,
	)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to load asset tags", err)
	}
	defer rows.Close()

	var tags []domain.AssetTag
	for rows.Next() {
		var t domain.AssetTag
		if err := rows.Scan(&t.NS, &t.Value); err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan asset tag", err)
		}
		tags = append(tags, t)
	}
	if err := rows.Err(); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed iterating asset tags", err)
	}
	return tags, nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanBlobMeta(sc rowScanner) (domain.BlobMeta, error) {
	var (
		b         domain.BlobMeta
		width     sql.NullInt64
		height    sql.NullInt64
		hasAlpha  sql.NullInt64
		alphaCov  sql.NullFloat64
		fringe    sql.NullFloat64
		fakeAlpha sql.NullInt64
		palette   sql.NullString
		phash     sql.NullInt64
		createdAt string
	)
	if err := sc.Scan(
		&b.SHA256, &b.Size, &b.MIME, &b.MediaKind, &b.DurationMS, &width, &height,
		&hasAlpha, &alphaCov, &fringe, &fakeAlpha,
		&palette, &phash, &b.AnalysisVersion, &createdAt,
	); err != nil {
		return domain.BlobMeta{}, err
	}
	populateBlobNullableFields(&b, width, height, hasAlpha, alphaCov, fringe, fakeAlpha, palette, phash, createdAt)
	return b, nil
}

func scanAssetWithBlob(sc rowScanner) (domain.Asset, error) {
	var (
		a         domain.Asset
		b         domain.BlobMeta
		kind      string
		slot      sql.NullString
		viewID    sql.NullString
		rights    string
		sens      string
		qa        string
		srcLabel  sql.NullString
		createdAt string
		updatedAt string
		deletedAt sql.NullString

		width     sql.NullInt64
		height    sql.NullInt64
		hasAlpha  sql.NullInt64
		alphaCov  sql.NullFloat64
		fringe    sql.NullFloat64
		fakeAlpha sql.NullInt64
		palette   sql.NullString
		phash     sql.NullInt64
		bCreated  string
	)
	if err := sc.Scan(
		&a.ID, &a.BlobSHA256, &kind, &slot, &viewID,
		&a.Title, &a.Note, &rights, &sens, &qa,
		&srcLabel, &a.Revision, &createdAt, &updatedAt, &deletedAt,
		&b.SHA256, &b.Size, &b.MIME, &b.MediaKind, &b.DurationMS, &width, &height,
		&hasAlpha, &alphaCov, &fringe, &fakeAlpha,
		&palette, &phash, &b.AnalysisVersion, &bCreated,
	); err != nil {
		return domain.Asset{}, err
	}

	a.Kind = domain.AssetKind(kind)
	if slot.Valid {
		a.Slot = domain.AssetSlot(slot.String)
	}
	if viewID.Valid {
		a.ViewID = domain.AssetViewID(viewID.String)
	}
	a.Rights = domain.AssetRights(rights)
	a.Sensitivity = domain.AssetSensitivity(sens)
	a.QAStatus = domain.QAStatus(qa)
	if srcLabel.Valid {
		a.SourceLabel = SanitizeSourceLabel(srcLabel.String)
	}
	a.CreatedAt = parseTime(createdAt)
	a.UpdatedAt = parseTime(updatedAt)
	if deletedAt.Valid && deletedAt.String != "" {
		t := parseTime(deletedAt.String)
		a.DeletedAt = &t
	}

	populateBlobNullableFields(&b, width, height, hasAlpha, alphaCov, fringe, fakeAlpha, palette, phash, bCreated)
	a.Blob = &b
	return a, nil
}

func populateBlobNullableFields(
	b *domain.BlobMeta,
	width, height, hasAlpha sql.NullInt64,
	alphaCov, fringe sql.NullFloat64,
	fakeAlpha sql.NullInt64,
	palette sql.NullString,
	phash sql.NullInt64,
	createdAt string,
) {
	if width.Valid {
		b.Width = int(width.Int64)
	}
	if height.Valid {
		b.Height = int(height.Int64)
	}
	if hasAlpha.Valid {
		v := hasAlpha.Int64 != 0
		b.HasAlpha = &v
	}
	if alphaCov.Valid {
		v := alphaCov.Float64
		b.AlphaCoverage = &v
	}
	if fringe.Valid {
		v := fringe.Float64
		b.EdgeFringeRatio = &v
	}
	if fakeAlpha.Valid {
		v := fakeAlpha.Int64 != 0
		b.FakeAlphaSuspect = &v
	}
	if palette.Valid && palette.String != "" {
		var colors []string
		if err := json.Unmarshal([]byte(palette.String), &colors); err == nil {
			b.Palette = colors
		}
	}
	if phash.Valid {
		v := uint64(phash.Int64)
		b.PHash = &v
	}
	b.CreatedAt = parseTime(createdAt)
}

func validateAndDedupeTags(tags []domain.AssetTag) ([]domain.AssetTag, error) {
	if len(tags) == 0 {
		return nil, nil
	}
	seen := make(map[string]struct{}, len(tags))
	out := make([]domain.AssetTag, 0, len(tags))
	for _, raw := range tags {
		t, err := ValidateTag(raw)
		if err != nil {
			return nil, err
		}
		key := t.NS + ":" + t.Value
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, t)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].NS != out[j].NS {
			return out[i].NS < out[j].NS
		}
		return out[i].Value < out[j].Value
	})
	return out, nil
}

func formatTagsForFTS(tags []domain.AssetTag) string {
	if len(tags) == 0 {
		return ""
	}
	parts := make([]string, 0, len(tags)*2)
	for _, t := range tags {
		parts = append(parts, t.NS+":"+t.Value, t.Value)
	}
	return strings.Join(parts, " ")
}

func escapeLIKE(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}
