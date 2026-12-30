package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
)

const (
	defaultListLimit = 60
	maxListLimit     = 200
	assetSelectCols  = `a.id,a.blob_sha256,a.title,a.note,a.summary,a.excerpt,a.language,a.stage,a.rating,a.source_type,a.source_url,a.rights,a.sensitivity,a.qa_status,a.source_label,a.revision,a.created_at,a.updated_at,a.last_used_at,a.deleted_at,a.original_name,` + blobCols
	blobCols         = `b.sha256,b.size,b.mime,b.media_kind,b.duration_ms,b.width,b.height,b.has_alpha,b.alpha_coverage,b.edge_fringe_ratio,b.fake_alpha_suspect,b.palette,b.phash,b.analysis_version,b.created_at,coalesce(f.format,''),coalesce(f.family,''),coalesce(f.preview,''),coalesce(f.preview_w,0),coalesce(f.preview_h,0),coalesce(f.note,''),coalesce(f.text_rowid,0)>0,coalesce(f.facts_json,'')`
)

func OriginalName(name string) string {
	name = path.Base(strings.ReplaceAll(name, "\\", "/"))
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, name))
	for i, r := range name {
		if i+utf8.RuneLen(r) > 255 {
			name = name[:i]
			break
		}
	}
	if name == "." || name == ".." || name == "/" {
		return ""
	}
	return name
}

func (s *Store) CreateAsset(ctx context.Context, asset domain.Asset, blob domain.BlobMeta) (domain.Asset, error) {
	if !cas.IsValidSHA256(blob.SHA256) {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "valid 64-char sha256 digest is required")
	}
	if blob.MediaKind == "" {
		blob.MediaKind = cas.MediaKind(blob.MIME)
	}
	asset.OriginalName = OriginalName(asset.OriginalName)
	if blob.Size <= 0 || strings.TrimSpace(blob.MIME) == "" {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "blob size and mime are required")
	}
	if asset.ID == "" {
		asset.ID = NewAssetID()
	}
	asset.BlobSHA256 = blob.SHA256
	if asset.Stage == "" {
		asset.Stage = domain.StageSpark
	}
	if asset.SourceType == "" {
		asset.SourceType = domain.SourceLocal
	}
	if asset.Rights == "" {
		asset.Rights = domain.RightsUserPrivate
	}
	if asset.Sensitivity == "" {
		asset.Sensitivity = domain.SensitivityNormal
	}
	if asset.QAStatus == "" {
		asset.QAStatus = domain.QAPending
	}
	if !asset.Stage.Valid() || asset.Rating < 0 || asset.Rating > 5 || !asset.SourceType.Valid() || !asset.Rights.Valid() || !asset.Sensitivity.Valid() || !asset.QAStatus.Valid() {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset metadata enum or rating")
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
	var created domain.Asset
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if err := putBlob(ctx, conn, blob, now); err != nil {
			return err
		}
		var lastUsed sql.NullString
		if asset.LastUsedAt != nil && !asset.LastUsedAt.IsZero() {
			lastUsed = sql.NullString{String: formatTime(*asset.LastUsedAt), Valid: true}
		}
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO assets(id,blob_sha256,original_name,kind,title,note,summary,excerpt,language,stage,rating,source_type,source_url,rights,sensitivity,qa_status,source_label,revision,created_at,updated_at,last_used_at) VALUES(?,?,?,'reference',?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`,
			asset.ID, asset.BlobSHA256, asset.OriginalName, asset.Title, asset.Note, asset.Summary, asset.Excerpt, asset.Language,
			string(asset.Stage), asset.Rating, string(asset.SourceType), asset.SourceURL,
			string(asset.Rights), string(asset.Sensitivity), string(asset.QAStatus),
			nullIfEmpty(asset.SourceLabel), formatTime(asset.CreatedAt), formatTime(asset.UpdatedAt), lastUsed,
		); err != nil {
			return domain.WrapError(domain.ErrInternal, "insert asset", err)
		}
		var rowID int64
		if err := conn.QueryRowContext(ctx, `SELECT rowid FROM assets WHERE id = ?`, asset.ID).Scan(&rowID); err != nil {
			return err
		}
		for _, tag := range asset.Tags {
			if _, err := conn.ExecContext(ctx, `INSERT OR IGNORE INTO asset_tags(asset_id,ns,value) VALUES(?,?,?)`, asset.ID, tag.NS, tag.Value); err != nil {
				return err
			}
		}
		if _, err := conn.ExecContext(ctx, `INSERT INTO asset_fts(rowid,title,note,tags) VALUES(?,?,?,?)`,
			rowID, asset.Title, strings.TrimSpace(asset.Note+" "+asset.Summary+" "+asset.Excerpt), formatTagsForFTS(asset.Tags)); err != nil {
			return err
		}
		created, err = loadAssetByID(ctx, conn, asset.ID)
		return err
	})
	if err == nil && s.OnCreate != nil {
		s.OnCreate(created)
	}
	return created, err
}

// putBlob notes a file, unless it is known already.
func putBlob(ctx context.Context, conn *sql.Conn, blob domain.BlobMeta, now time.Time) error {
	var paletteJSON sql.NullString
	if len(blob.Palette) > 0 {
		raw, _ := json.Marshal(blob.Palette)
		paletteJSON = sql.NullString{String: string(raw), Valid: true}
	}
	if _, err := conn.ExecContext(ctx,
		`INSERT OR IGNORE INTO blobs(sha256,size,mime,media_kind,duration_ms,width,height,has_alpha,alpha_coverage,edge_fringe_ratio,fake_alpha_suspect,palette,phash,analysis_version,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		blob.SHA256, blob.Size, blob.MIME, blob.MediaKind, blob.DurationMS,
		nullInt(blob.Width), nullInt(blob.Height), nullBoolPtr(blob.HasAlpha), nullFloatPtr(blob.AlphaCoverage),
		nullFloatPtr(blob.EdgeFringeRatio), nullBoolPtr(blob.FakeAlphaSuspect), paletteJSON, nullUint64Ptr(blob.PHash), blob.AnalysisVersion, formatTime(blob.CreatedAt),
	); err != nil {
		return domain.WrapError(domain.ErrInternal, "insert blob", err)
	}
	if blob.Format == "" {
		return nil
	}
	_, err := conn.ExecContext(ctx, `INSERT OR IGNORE INTO blob_facts(blob_sha256,format,family,updated_at) VALUES(?,?,?,?)`, blob.SHA256, blob.Format, blob.Family, formatTime(now))
	return err
}

// PutAssetFile gives an asset another file. Its tags, folders, note and everything that points to it stay.
func (s *Store) PutAssetFile(ctx context.Context, id string, blob domain.BlobMeta) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if err := putBlob(ctx, conn, blob, blob.CreatedAt); err != nil {
			return err
		}
		res, err := conn.ExecContext(ctx, `UPDATE assets SET blob_sha256=? WHERE id=? AND deleted_at IS NULL`, blob.SHA256, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "asset not found")
		}
		return nil
	})
}

func (s *Store) FindActiveAssetByBlobSHA(ctx context.Context, sha string) (domain.Asset, bool, error) {
	if !cas.IsValidSHA256(sha) {
		return domain.Asset{}, false, domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	var id string
	err := s.db.QueryRowContext(ctx, `SELECT id FROM assets WHERE blob_sha256=? AND deleted_at IS NULL ORDER BY created_at ASC,id ASC LIMIT 1`, sha).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Asset{}, false, nil
	}
	if err != nil {
		return domain.Asset{}, false, err
	}
	a, err := loadAssetByID(ctx, s.db, id)
	return a, err == nil, err
}

func (s *Store) GetAsset(ctx context.Context, id string) (domain.Asset, error) {
	if strings.TrimSpace(id) == "" {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "asset id is required")
	}
	return loadAssetByID(ctx, s.approvalReader(), id)
}

// GetTrashedAsset reads an asset that lies in the trash. One in use is not found here.
func (s *Store) GetTrashedAsset(ctx context.Context, id string) (domain.Asset, error) {
	if strings.TrimSpace(id) == "" {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "asset id is required")
	}
	return loadTrashedAssetByID(ctx, s.db, id)
}

func (s *Store) GetBlob(ctx context.Context, sha string) (domain.BlobMeta, error) {
	if !cas.IsValidSHA256(sha) {
		return domain.BlobMeta{}, domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	b, err := scanBlobMeta(s.db.QueryRowContext(ctx, `SELECT `+blobCols+` FROM blobs b LEFT JOIN blob_facts f ON f.blob_sha256=b.sha256 WHERE b.sha256=?`, sha))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.BlobMeta{}, domain.NewError(domain.ErrNotFound, "blob not found")
	}
	return b, err
}

func (s *Store) UpdateBlobAnalysis(ctx context.Context, blob domain.BlobMeta) error {
	if !cas.IsValidSHA256(blob.SHA256) {
		return domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	var paletteJSON sql.NullString
	if len(blob.Palette) > 0 {
		raw, _ := json.Marshal(blob.Palette)
		paletteJSON = sql.NullString{String: string(raw), Valid: true}
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx,
			`UPDATE blobs SET width=COALESCE(?,width),height=COALESCE(?,height),has_alpha=?,alpha_coverage=?,edge_fringe_ratio=?,fake_alpha_suspect=?,palette=?,phash=COALESCE(?,phash),analysis_version=? WHERE sha256=?`,
			nullInt(blob.Width), nullInt(blob.Height), nullBoolPtr(blob.HasAlpha), nullFloatPtr(blob.AlphaCoverage),
			nullFloatPtr(blob.EdgeFringeRatio), nullBoolPtr(blob.FakeAlphaSuspect), paletteJSON, nullUint64Ptr(blob.PHash), blob.AnalysisVersion, blob.SHA256,
		)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "blob not found")
		}
		return nil
	})
}

func (s *Store) UpdateAsset(ctx context.Context, id string, expectedRev int64, patch kernel.UpdateAssetPatch) (domain.Asset, error) {
	if strings.TrimSpace(id) == "" {
		return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "asset id is required")
	}
	var updated domain.Asset
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var rowID, curRev int64
		var title, note, summary, excerpt, lang, stage, srcURL, rights, sens, qa string
		var rating int
		var lastUsed sql.NullString
		err := conn.QueryRowContext(ctx,
			`SELECT rowid,revision,title,note,summary,excerpt,language,stage,rating,source_url,rights,sensitivity,qa_status,last_used_at FROM assets WHERE id=? AND deleted_at IS NULL`, id).
			Scan(&rowID, &curRev, &title, &note, &summary, &excerpt, &lang, &stage, &rating, &srcURL, &rights, &sens, &qa, &lastUsed)
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "asset not found")
		}
		if err != nil {
			return err
		}
		if expectedRev > 0 && curRev != expectedRev {
			return domain.NewError(domain.ErrRevisionConflict, "asset revision conflict").WithDetails(map[string]any{"current": fmt.Sprintf(`W/"%d"`, curRev), "current_revision": curRev})
		}
		if patch.Title != nil {
			title = *patch.Title
		}
		if patch.Note != nil {
			note = *patch.Note
		}
		if patch.Summary != nil {
			summary = *patch.Summary
		}
		if patch.Excerpt != nil {
			excerpt = *patch.Excerpt
		}
		if patch.Language != nil {
			lang = *patch.Language
		}
		if patch.SourceURL != nil {
			srcURL = *patch.SourceURL
		}
		if patch.Stage != nil {
			if !patch.Stage.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset stage")
			}
			stage = string(*patch.Stage)
		}
		if patch.Rating != nil {
			if *patch.Rating < 0 || *patch.Rating > 5 {
				return domain.NewError(domain.ErrInvalidArgument, "rating must be 0..5")
			}
			rating = *patch.Rating
		}
		if patch.Rights != nil {
			if !patch.Rights.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset rights")
			}
			rights = string(*patch.Rights)
		}
		if patch.Sensitivity != nil {
			if !patch.Sensitivity.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset sensitivity")
			}
			sens = string(*patch.Sensitivity)
		}
		if patch.QAStatus != nil {
			if !patch.QAStatus.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid asset qa_status")
			}
			qa = string(*patch.QAStatus)
		}
		var nextTags []domain.AssetTag
		if patch.ReplaceTags {
			if nextTags, err = validateAndDedupeTags(patch.Tags); err != nil {
				return err
			}
		}
		now := formatTime(time.Now().UTC())
		if patch.TouchUsed {
			lastUsed = sql.NullString{String: now, Valid: true}
		}
		res, err := conn.ExecContext(ctx,
			`UPDATE assets SET title=?,note=?,summary=?,excerpt=?,language=?,stage=?,rating=?,source_url=?,rights=?,sensitivity=?,qa_status=?,last_used_at=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND deleted_at IS NULL`,
			title, note, summary, excerpt, lang, stage, rating, srcURL, rights, sens, qa, lastUsed, now, id, curRev)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrRevisionConflict, "asset revision conflict")
		}
		if patch.ReplaceTags {
			if _, err := conn.ExecContext(ctx, `DELETE FROM asset_tags WHERE asset_id=?`, id); err != nil {
				return err
			}
			for _, tag := range nextTags {
				if _, err := conn.ExecContext(ctx, `INSERT OR IGNORE INTO asset_tags(asset_id,ns,value) VALUES(?,?,?)`, id, tag.NS, tag.Value); err != nil {
					return err
				}
			}
		} else if nextTags, err = loadAssetTags(ctx, conn, id); err != nil {
			return err
		}
		if _, err := conn.ExecContext(ctx, `UPDATE asset_fts SET title=?,note=?,tags=? WHERE rowid=?`,
			title, strings.TrimSpace(note+" "+summary+" "+excerpt), formatTagsForFTS(nextTags), rowID); err != nil {
			return err
		}
		updated, err = loadAssetByID(ctx, conn, id)
		return err
	})
	return updated, err
}

func (s *Store) DeleteAsset(ctx context.Context, id string, expectedRev int64) error {
	if strings.TrimSpace(id) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "asset id is required")
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var rowID, curRev int64
		err := conn.QueryRowContext(ctx, `SELECT rowid,revision FROM assets WHERE id=? AND deleted_at IS NULL`, id).Scan(&rowID, &curRev)
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "asset not found")
		}
		if err != nil {
			return err
		}
		if expectedRev > 0 && curRev != expectedRev {
			return domain.NewError(domain.ErrRevisionConflict, "asset revision conflict").WithDetails(map[string]any{"current": fmt.Sprintf(`W/"%d"`, curRev), "current_revision": curRev})
		}
		now := formatTime(time.Now().UTC())
		if _, err := conn.ExecContext(ctx, `UPDATE assets SET deleted_at=?,trash_root='',updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND deleted_at IS NULL`, now, now, id, curRev); err != nil {
			return err
		}
		_, err = conn.ExecContext(ctx, `DELETE FROM asset_fts WHERE rowid=?`, rowID)
		return err
	})
}

func (s *Store) ListAssets(ctx context.Context, q kernel.ListAssetsQuery) (kernel.AssetPage, error) {
	if (q.Stage != "" && !q.Stage.Valid()) || (q.SourceType != "" && !q.SourceType.Valid()) || (q.QAStatus != "" && !q.QAStatus.Valid()) {
		return kernel.AssetPage{}, domain.NewError(domain.ErrInvalidArgument, "invalid list filter")
	}
	limit, offset := q.Limit, 0
	if limit <= 0 {
		limit = defaultListLimit
	}
	limit = min(limit, maxListLimit)
	if c := strings.TrimSpace(q.Cursor); c != "" {
		n, err := strconv.Atoi(c)
		if err != nil || n < 0 {
			return kernel.AssetPage{}, domain.NewError(domain.ErrInvalidArgument, "invalid pagination cursor")
		}
		offset = n
	}
	joins, where, args := []string{`JOIN blobs b ON b.sha256=a.blob_sha256 LEFT JOIN blob_facts f ON f.blob_sha256=b.sha256`}, []string{`a.deleted_at IS NULL`}, make([]any, 0, 8)
	if q.Stage != "" {
		where, args = append(where, `a.stage=?`), append(args, string(q.Stage))
	}
	if q.SourceType != "" {
		where, args = append(where, `a.source_type=?`), append(args, string(q.SourceType))
	}
	if q.QAStatus != "" {
		where, args = append(where, `a.qa_status=?`), append(args, string(q.QAStatus))
	}
	if !q.IncludeRestricted {
		where = append(where, `a.sensitivity!='restricted'`)
	}
	if !q.IncludeUserPrivate {
		where = append(where, `a.rights!='user-private'`)
	}
	if q.TagNS != "" && q.TagValue != "" {
		where, args = append(where, `EXISTS(SELECT 1 FROM asset_tags t WHERE t.asset_id=a.id AND t.ns=? AND t.value=?)`), append(args, q.TagNS, q.TagValue)
	} else if q.TagNS != "" {
		where, args = append(where, `EXISTS(SELECT 1 FROM asset_tags t WHERE t.asset_id=a.id AND t.ns=?)`), append(args, q.TagNS)
	} else if q.TagValue != "" {
		where, args = append(where, `EXISTS(SELECT 1 FROM asset_tags t WHERE t.asset_id=a.id AND t.value=?)`), append(args, q.TagValue)
	}
	if qt := strings.TrimSpace(q.Query); qt != "" {
		toks := strings.Fields(qt)
		useFTS := len(toks) > 0
		for _, tok := range toks {
			if utf8.RuneCountInString(tok) < 3 {
				useFTS = false
				break
			}
		}
		if useFTS {
			joins = append(joins, `JOIN asset_fts ON asset_fts.rowid=a.rowid`)
			quoted := make([]string, len(toks))
			for i, tok := range toks {
				quoted[i] = `"` + strings.ReplaceAll(tok, `"`, `""`) + `"`
			}
			where, args = append(where, `asset_fts MATCH ?`), append(args, strings.Join(quoted, " "))
		} else {
			for _, tok := range toks {
				pat := "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(tok) + "%"
				where = append(where, `(a.title LIKE ? ESCAPE '\' OR a.note LIKE ? ESCAPE '\' OR a.summary LIKE ? ESCAPE '\' OR EXISTS(SELECT 1 FROM asset_tags t WHERE t.asset_id=a.id AND (t.value LIKE ? ESCAPE '\' OR (t.ns||':'||t.value) LIKE ? ESCAPE '\')))`)
				args = append(args, pat, pat, pat, pat, pat)
			}
		}
	}
	from := `FROM assets a ` + strings.Join(joins, " ") + ` WHERE ` + strings.Join(where, " AND ")
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) `+from, args...).Scan(&total); err != nil {
		return kernel.AssetPage{}, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+assetSelectCols+` `+from+` ORDER BY a.created_at DESC,a.id DESC LIMIT ? OFFSET ?`, append(append([]any(nil), args...), limit, offset)...)
	if err != nil {
		return kernel.AssetPage{}, err
	}
	defer rows.Close()
	items, ids := make([]domain.Asset, 0, min(limit, total)), make([]string, 0, min(limit, total))
	for rows.Next() {
		a, err := scanAssetWithBlob(rows)
		if err != nil {
			return kernel.AssetPage{}, err
		}
		items, ids = append(items, a), append(ids, a.ID)
	}
	tagMap, err := loadAssetsTagsBatch(ctx, s.db, ids)
	if err != nil {
		return kernel.AssetPage{}, err
	}
	for i := range items {
		items[i].Tags = tagMap[items[i].ID]
	}
	next := ""
	if offset+len(items) < total {
		next = strconv.Itoa(offset + len(items))
	}
	return kernel.AssetPage{Items: items, Total: total, NextCursor: next}, rows.Err()
}

type HydrateSnapshot struct {
	Assets      []domain.Asset
	Collections []domain.Collection
	Projects    []domain.CreatorProject
}

func (s *Store) HydrateAllForIndex(ctx context.Context) (HydrateSnapshot, error) {
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return HydrateSnapshot{}, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, `SELECT `+assetSelectCols+` FROM assets a JOIN blobs b ON b.sha256=a.blob_sha256 LEFT JOIN blob_facts f ON f.blob_sha256=b.sha256 WHERE a.deleted_at IS NULL ORDER BY a.created_at DESC,a.id DESC`)
	if err != nil {
		return HydrateSnapshot{}, err
	}
	assets, byID := make([]domain.Asset, 0, 256), make(map[string]int, 256)
	for rows.Next() {
		a, err := scanAssetWithBlob(rows)
		if err != nil {
			rows.Close()
			return HydrateSnapshot{}, err
		}
		byID[a.ID] = len(assets)
		assets = append(assets, a)
	}
	rows.Close()
	tRows, err := tx.QueryContext(ctx, `SELECT asset_id,ns,value FROM asset_tags ORDER BY asset_id,ns,value`)
	if err != nil {
		return HydrateSnapshot{}, err
	}
	for tRows.Next() {
		var aid, ns, val string
		if tRows.Scan(&aid, &ns, &val) == nil {
			if idx, ok := byID[aid]; ok {
				assets[idx].Tags = append(assets[idx].Tags, domain.AssetTag{NS: ns, Value: val})
			}
		}
	}
	tRows.Close()
	cols, err := listCollectionsTx(ctx, tx, "")
	if err != nil {
		return HydrateSnapshot{}, err
	}
	for _, c := range cols {
		for _, it := range c.Items {
			if idx, ok := byID[it.AssetID]; ok {
				assets[idx].CollectionIDs = append(assets[idx].CollectionIDs, c.ID)
			}
		}
	}
	// The same order as loadAssetByID gives: by folder ID, so the index and a direct read agree.
	for i := range assets {
		sort.Strings(assets[i].CollectionIDs)
	}
	projects, err := listProjectsTx(ctx, tx, "")
	if err != nil {
		return HydrateSnapshot{}, err
	}
	for _, p := range projects {
		for _, pa := range p.Assets {
			if idx, ok := byID[pa.AssetID]; ok {
				assets[idx].ProjectIDs = append(assets[idx].ProjectIDs, p.ID)
			}
		}
	}
	return HydrateSnapshot{Assets: assets, Collections: cols, Projects: projects}, nil
}

func loadAssetByID(ctx context.Context, q dbExecQuerier, id string) (domain.Asset, error) {
	return loadAsset(ctx, q, id, true)
}

// loadTrashedAssetByID reads an asset that lies in the trash, for the trash list and for addresses with trashed=1.
func loadTrashedAssetByID(ctx context.Context, q dbExecQuerier, id string) (domain.Asset, error) {
	return loadAsset(ctx, q, id, false)
}

// loadAsset reads one asset. In use means deleted_at is empty and only folders in use are named among its folders.
func loadAsset(ctx context.Context, q dbExecQuerier, id string, inUse bool) (domain.Asset, error) {
	where := `a.id=?`
	if inUse {
		where += ` AND a.deleted_at IS NULL`
	} else {
		where += ` AND a.deleted_at IS NOT NULL`
	}
	a, err := scanAssetWithBlob(q.QueryRowContext(ctx, `SELECT `+assetSelectCols+` FROM assets a JOIN blobs b ON b.sha256=a.blob_sha256 LEFT JOIN blob_facts f ON f.blob_sha256=b.sha256 WHERE `+where, id))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Asset{}, domain.NewError(domain.ErrNotFound, "asset not found")
	}
	if err != nil {
		return domain.Asset{}, err
	}
	if a.Tags, err = loadAssetTags(ctx, q, a.ID); err != nil {
		return domain.Asset{}, err
	}
	// In use: a folder in the trash keeps its members, but they are not filed in it until it comes back. In the
	// trash: every folder it was in is named, so the list can say where it goes back to.
	foldersInUse := ` AND c.deleted_at=''`
	if !inUse {
		foldersInUse = ``
	}
	a.CollectionIDs, _ = loadStringCol(ctx, q, `SELECT ci.collection_id FROM collection_items ci JOIN collections c ON c.id=ci.collection_id WHERE ci.asset_id=?`+foldersInUse+` ORDER BY ci.collection_id`, a.ID)
	a.ProjectIDs, _ = loadStringCol(ctx, q, `SELECT project_id FROM project_assets WHERE asset_id=? ORDER BY project_id`, a.ID)
	return a, nil
}

func loadStringCol(ctx context.Context, q dbExecQuerier, query string, args ...any) ([]string, error) {
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var s string
		if rows.Scan(&s) == nil {
			out = append(out, s)
		}
	}
	return out, rows.Err()
}

func loadAssetTags(ctx context.Context, q dbExecQuerier, assetID string) ([]domain.AssetTag, error) {
	rows, err := q.QueryContext(ctx, `SELECT ns,value FROM asset_tags WHERE asset_id=? ORDER BY ns ASC,value ASC`, assetID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var tags []domain.AssetTag
	for rows.Next() {
		var t domain.AssetTag
		if err := rows.Scan(&t.NS, &t.Value); err != nil {
			return nil, err
		}
		tags = append(tags, t)
	}
	return tags, rows.Err()
}

func loadAssetsTagsBatch(ctx context.Context, q dbExecQuerier, assetIDs []string) (map[string][]domain.AssetTag, error) {
	out := make(map[string][]domain.AssetTag, len(assetIDs))
	for start := 0; start < len(assetIDs); start += 400 {
		chunk := assetIDs[start:min(start+400, len(assetIDs))]
		ph, args := strings.TrimSuffix(strings.Repeat("?,", len(chunk)), ","), make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		rows, err := q.QueryContext(ctx, `SELECT asset_id,ns,value FROM asset_tags WHERE asset_id IN (`+ph+`) ORDER BY asset_id,ns,value`, args...)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var aid string
			var t domain.AssetTag
			if err := rows.Scan(&aid, &t.NS, &t.Value); err != nil {
				rows.Close()
				return nil, err
			}
			out[aid] = append(out[aid], t)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
	}
	return out, nil
}

type rowScanner interface{ Scan(dest ...any) error }

func scanBlobMeta(sc rowScanner) (domain.BlobMeta, error) {
	var b domain.BlobMeta
	var facts string
	var w, h, ha, fa, ph sql.NullInt64
	var ac, fr sql.NullFloat64
	var pal sql.NullString
	var cr string
	if err := sc.Scan(&b.SHA256, &b.Size, &b.MIME, &b.MediaKind, &b.DurationMS, &w, &h, &ha, &ac, &fr, &fa, &pal, &ph, &b.AnalysisVersion, &cr, &b.Format, &b.Family, &b.Preview, &b.PreviewWidth, &b.PreviewHeight, &b.PreviewNote, &b.HasText, &facts); err != nil {
		return domain.BlobMeta{}, err
	}
	if facts != "" && facts != "{}" {
		_ = json.Unmarshal([]byte(facts), &b.Facts)
	}
	populateBlobNullableFields(&b, w, h, ha, ac, fr, fa, pal, ph, cr)
	return b, nil
}

func scanAssetWithBlob(sc rowScanner) (domain.Asset, error) {
	var a domain.Asset
	var b domain.BlobMeta
	var facts string
	var stage, srcType, rights, sens, qa, cr, up, bCr string
	var srcLabel, lastUsed, delAt, pal sql.NullString
	var w, h, ha, fa, ph sql.NullInt64
	var ac, fr sql.NullFloat64
	if err := sc.Scan(
		&a.ID, &a.BlobSHA256, &a.Title, &a.Note, &a.Summary, &a.Excerpt, &a.Language,
		&stage, &a.Rating, &srcType, &a.SourceURL, &rights, &sens, &qa, &srcLabel, &a.Revision, &cr, &up, &lastUsed, &delAt, &a.OriginalName,
		&b.SHA256, &b.Size, &b.MIME, &b.MediaKind, &b.DurationMS, &w, &h, &ha, &ac, &fr, &fa, &pal, &ph, &b.AnalysisVersion, &bCr, &b.Format, &b.Family, &b.Preview, &b.PreviewWidth, &b.PreviewHeight, &b.PreviewNote, &b.HasText, &facts,
	); err != nil {
		return domain.Asset{}, err
	}
	a.Stage, a.SourceType = domain.AssetStage(stage), domain.SourceType(srcType)
	if !a.Stage.Valid() {
		a.Stage = domain.StageSpark
	}
	if !a.SourceType.Valid() {
		a.SourceType = domain.SourceLocal
	}
	a.Rights, a.Sensitivity, a.QAStatus = domain.AssetRights(rights), domain.AssetSensitivity(sens), domain.QAStatus(qa)
	if srcLabel.Valid {
		a.SourceLabel = SanitizeSourceLabel(srcLabel.String)
	}
	a.CreatedAt, a.UpdatedAt = parseTime(cr), parseTime(up)
	if lastUsed.Valid && lastUsed.String != "" {
		t := parseTime(lastUsed.String)
		a.LastUsedAt = &t
	}
	if delAt.Valid && delAt.String != "" {
		t := parseTime(delAt.String)
		a.DeletedAt = &t
	}
	if facts != "" && facts != "{}" {
		_ = json.Unmarshal([]byte(facts), &b.Facts)
	}
	populateBlobNullableFields(&b, w, h, ha, ac, fr, fa, pal, ph, bCr)
	a.Blob = &b
	return a, nil
}

func populateBlobNullableFields(b *domain.BlobMeta, w, h, ha sql.NullInt64, ac, fr sql.NullFloat64, fa sql.NullInt64, pal sql.NullString, ph sql.NullInt64, cr string) {
	if w.Valid {
		b.Width = int(w.Int64)
	}
	if h.Valid {
		b.Height = int(h.Int64)
	}
	if ha.Valid {
		v := ha.Int64 != 0
		b.HasAlpha = &v
	}
	if ac.Valid {
		v := ac.Float64
		b.AlphaCoverage = &v
	}
	if fr.Valid {
		v := fr.Float64
		b.EdgeFringeRatio = &v
	}
	if fa.Valid {
		v := fa.Int64 != 0
		b.FakeAlphaSuspect = &v
	}
	if pal.Valid && pal.String != "" {
		_ = json.Unmarshal([]byte(pal.String), &b.Palette)
	}
	if ph.Valid {
		v := uint64(ph.Int64)
		b.PHash = &v
	}
	b.CreatedAt = parseTime(cr)
}

func validateAndDedupeTags(tags []domain.AssetTag) ([]domain.AssetTag, error) {
	if len(tags) == 0 {
		return nil, nil
	}
	seen, out := make(map[string]struct{}, len(tags)), make([]domain.AssetTag, 0, len(tags))
	for _, raw := range tags {
		norm, err := ValidateTag(raw)
		if err != nil {
			return nil, err
		}
		k := norm.NS + ":" + norm.Value
		if _, dup := seen[k]; !dup {
			seen[k] = struct{}{}
			out = append(out, norm)
		}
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
		parts = append(parts, t.Key(), t.Value)
	}
	return strings.Join(parts, " ")
}
