package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	sharecrypto "github.com/yeisme/weft/internal/share"
)

type ShareSeriesRecord struct {
	ID, SourceKind, SourceID, Title         string
	Visibility, Locale, TeaserJSON, SiteURL string
	LatestVersion                           int
	CreatedAt, UpdatedAt                    string
}
type ShareVersionRecord struct {
	SeriesID                  string
	Version                   int
	ExportedAt, ContentSHA256 string
	AssetCount                int
	Bytes                     int64
}
type ShareCodeRecord struct {
	ID, SeriesID                        string
	Code                                []byte
	CodeID, Label, CreatedAt, RevokedAt string
}

func (s *Store) CreateShareSeries(ctx context.Context, sourceKind, sourceID, title, visibility, locale string) (ShareSeriesRecord, error) {
	sourceKind, sourceID, visibility = strings.TrimSpace(sourceKind), strings.TrimSpace(sourceID), strings.TrimSpace(visibility)
	if sourceKind == "" || sourceID == "" || (visibility != "public" && visibility != "unlisted" && visibility != "sealed") {
		return ShareSeriesRecord{}, domain.NewError(domain.ErrInvalidArgument, "source and share visibility are required")
	}
	if strings.TrimSpace(locale) == "" {
		locale = "bilingual"
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	r := ShareSeriesRecord{ID: "shs_" + NewULID(), SourceKind: sourceKind, SourceID: sourceID, Title: title, Visibility: visibility, Locale: locale, TeaserJSON: "{}", CreatedAt: now, UpdatedAt: now}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var existing ShareSeriesRecord
		lookupErr := conn.QueryRowContext(ctx, `SELECT id,source_kind,source_id,title,visibility,locale,teaser_json,site_url,latest_version,created_at,updated_at FROM share_series WHERE source_kind=? AND source_id=? AND visibility=? ORDER BY created_at ASC LIMIT 1`, sourceKind, sourceID, visibility).Scan(&existing.ID, &existing.SourceKind, &existing.SourceID, &existing.Title, &existing.Visibility, &existing.Locale, &existing.TeaserJSON, &existing.SiteURL, &existing.LatestVersion, &existing.CreatedAt, &existing.UpdatedAt)
		if lookupErr == nil {
			r = existing
			return nil
		}
		if !errors.Is(lookupErr, sql.ErrNoRows) {
			return lookupErr
		}
		_, err := conn.ExecContext(ctx, `INSERT INTO share_series(id,source_kind,source_id,title,visibility,locale,teaser_json,site_url,latest_version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'',0,?,?)`, r.ID, r.SourceKind, r.SourceID, r.Title, r.Visibility, r.Locale, r.TeaserJSON, r.CreatedAt, r.UpdatedAt)
		return err
	})
	return r, err
}

func (s *Store) AddShareVersion(ctx context.Context, v ShareVersionRecord) error {
	if v.SeriesID == "" || v.Version < 1 || len(strings.TrimSpace(v.ContentSHA256)) == 0 {
		return domain.NewError(domain.ErrInvalidArgument, "share version fields are required")
	}
	if v.ExportedAt == "" {
		v.ExportedAt = time.Now().UTC().Format(time.RFC3339Nano)
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if _, err := conn.ExecContext(ctx, `INSERT INTO share_versions(series_id,version,exported_at,content_sha256,asset_count,bytes) VALUES(?,?,?,?,?,?)`, v.SeriesID, v.Version, v.ExportedAt, v.ContentSHA256, v.AssetCount, v.Bytes); err != nil {
			return err
		}
		_, err := conn.ExecContext(ctx, `UPDATE share_series SET latest_version=?,updated_at=? WHERE id=?`, v.Version, v.ExportedAt, v.SeriesID)
		return err
	})
	return err
}

func (s *Store) ListShareVersions(ctx context.Context, seriesID string) ([]ShareVersionRecord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT series_id,version,exported_at,content_sha256,asset_count,bytes FROM share_versions WHERE series_id=? ORDER BY version DESC`, strings.TrimSpace(seriesID))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ShareVersionRecord
	for rows.Next() {
		var v ShareVersionRecord
		if err := rows.Scan(&v.SeriesID, &v.Version, &v.ExportedAt, &v.ContentSHA256, &v.AssetCount, &v.Bytes); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *Store) ListShareSeries(ctx context.Context) ([]ShareSeriesRecord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id,source_kind,source_id,title,visibility,locale,teaser_json,site_url,latest_version,created_at,updated_at FROM share_series ORDER BY updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ShareSeriesRecord
	for rows.Next() {
		var r ShareSeriesRecord
		if err := rows.Scan(&r.ID, &r.SourceKind, &r.SourceID, &r.Title, &r.Visibility, &r.Locale, &r.TeaserJSON, &r.SiteURL, &r.LatestVersion, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) GetShareSeries(ctx context.Context, id string) (ShareSeriesRecord, error) {
	var r ShareSeriesRecord
	err := s.db.QueryRowContext(ctx, `SELECT id,source_kind,source_id,title,visibility,locale,teaser_json,site_url,latest_version,created_at,updated_at FROM share_series WHERE id=?`, strings.TrimSpace(id)).Scan(&r.ID, &r.SourceKind, &r.SourceID, &r.Title, &r.Visibility, &r.Locale, &r.TeaserJSON, &r.SiteURL, &r.LatestVersion, &r.CreatedAt, &r.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return ShareSeriesRecord{}, domain.NewError(domain.ErrNotFound, "share series not found")
	}
	return r, err
}

func (s *Store) ListShareCodes(ctx context.Context, seriesID string) ([]ShareCodeRecord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id,series_id,label,created_at,revoked_at FROM share_codes WHERE series_id=? ORDER BY created_at DESC`, strings.TrimSpace(seriesID))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ShareCodeRecord
	for rows.Next() {
		var r ShareCodeRecord
		if err := rows.Scan(&r.ID, &r.SeriesID, &r.Label, &r.CreatedAt, &r.RevokedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) ListShareCodesForExport(ctx context.Context, seriesID string) ([]ShareCodeRecord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id,series_id,code,label,created_at,revoked_at,code_id FROM share_codes WHERE series_id=? AND revoked_at='' ORDER BY created_at DESC`, strings.TrimSpace(seriesID))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ShareCodeRecord
	for rows.Next() {
		var r ShareCodeRecord
		if err := rows.Scan(&r.ID, &r.SeriesID, &r.Code, &r.Label, &r.CreatedAt, &r.RevokedAt, &r.CodeID); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// CreateShareCode returns the plaintext code once. ListShareCodes deliberately
// never reads the code column, so a later metadata query cannot reveal it.
func (s *Store) CreateShareCode(ctx context.Context, seriesID, label string) (ShareCodeRecord, error) {
	seriesID = strings.TrimSpace(seriesID)
	if seriesID == "" {
		return ShareCodeRecord{}, domain.NewError(domain.ErrInvalidArgument, "share series is required")
	}
	series, err := s.GetShareSeries(ctx, seriesID)
	if err != nil {
		return ShareCodeRecord{}, err
	}
	if series.Visibility != "sealed" {
		return ShareCodeRecord{}, domain.NewError(domain.ErrInvalidArgument, "access codes require a sealed share")
	}
	raw, err := sharecrypto.GenerateCode()
	if err != nil {
		return ShareCodeRecord{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	r := ShareCodeRecord{ID: "shc_" + NewULID(), SeriesID: seriesID, Code: raw, CodeID: sharecrypto.CodeID(raw), Label: strings.TrimSpace(label), CreatedAt: now}
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `INSERT INTO share_codes(id,series_id,code,code_id,label,created_at,revoked_at) VALUES(?,?,?,?,?,?, '')`, r.ID, r.SeriesID, r.Code, r.CodeID, r.Label, r.CreatedAt)
		return err
	})
	return r, err
}

func (s *Store) RevokeShareCode(ctx context.Context, seriesID, codeID string) error {
	seriesID, codeID = strings.TrimSpace(seriesID), strings.TrimSpace(codeID)
	if seriesID == "" || codeID == "" {
		return domain.NewError(domain.ErrInvalidArgument, "share series and code are required")
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	res, err := s.db.ExecContext(ctx, `UPDATE share_codes SET revoked_at=? WHERE series_id=? AND (id=? OR code_id=?) AND revoked_at=''`, now, seriesID, codeID, codeID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err == nil && n == 0 {
		return domain.NewError(domain.ErrNotFound, "share code not found or already revoked")
	}
	return err
}
