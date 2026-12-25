package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// DefaultBlobGCRetention is the 30-day grace period before unreferenced blobs
// are swept from SQLite and CAS storage.
const DefaultBlobGCRetention = 30 * 24 * time.Hour

// contentKeptElsewhere is true for content that something other than an asset still shows: a screen of a prototype, an
// earlier revision of one, or the snippet of a pattern card. They keep their HTML in the same files as the assets, by
// the same hash, so an asset with the same content must not take the file along. %s stands for the hash.
const contentKeptElsewhere = `(EXISTS(SELECT 1 FROM prototype_screens k WHERE k.html_blob_sha256=%[1]s)
  OR EXISTS(SELECT 1 FROM prototype_revisions k WHERE k.html_blob_sha256=%[1]s)
  OR EXISTS(SELECT 1 FROM pattern_cards k WHERE k.snippet_html_blob_sha256=%[1]s))`

// SweepUnreferencedBlobs performs mark-and-sweep GC for blobs with zero active
// asset references whose last soft-delete (or creation, if orphaned) occurred
// at least retention ago (defaults to 30 days). Blobs still pinned by immutable
// render_evidence lineage records, or shown by a prototype or a pattern card, are never deleted.
// After committing SQLite deletions, deleteBlob is invoked for each swept SHA.
func (s *Store) SweepUnreferencedBlobs(
	ctx context.Context,
	now time.Time,
	retention time.Duration,
	deleteBlob func(sha256 string) error,
) ([]string, error) {
	if now.IsZero() {
		now = time.Now().UTC()
	}
	if retention <= 0 {
		retention = DefaultBlobGCRetention
	}
	cutoff := formatTime(now.UTC().Add(-retention))

	var swept []string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		// Candidate blobs:
		// 1. No active (non-deleted) asset references this blob.
		// 2. No render_evidence record references any asset backed by this blob.
		// 3. Either every soft-deleted asset for this blob was deleted <= cutoff,
		//    or no assets reference it and the blob itself was created <= cutoff.
		rows, err := conn.QueryContext(ctx, `
			SELECT b.sha256
			FROM blobs b
			WHERE NOT EXISTS (
				SELECT 1 FROM assets a
				WHERE a.blob_sha256 = b.sha256 AND a.deleted_at IS NULL
			)
			AND NOT `+fmt.Sprintf(contentKeptElsewhere, "b.sha256")+`
			AND NOT EXISTS (
				SELECT 1 FROM assets a
				JOIN render_evidence e ON e.output_asset_id = a.id
				WHERE a.blob_sha256 = b.sha256
			)
			AND (
				(EXISTS (SELECT 1 FROM assets a WHERE a.blob_sha256 = b.sha256)
				 AND NOT EXISTS (SELECT 1 FROM assets a WHERE a.blob_sha256 = b.sha256 AND a.deleted_at > ?))
				OR
				(NOT EXISTS (SELECT 1 FROM assets a WHERE a.blob_sha256 = b.sha256)
				 AND b.created_at <= ?)
			)
			ORDER BY b.sha256 ASC`, cutoff, cutoff)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to scan GC candidate blobs", err)
		}

		var candidates []string
		for rows.Next() {
			var sha string
			if err := rows.Scan(&sha); err != nil {
				_ = rows.Close()
				return domain.WrapError(domain.ErrInternal, "failed to scan GC candidate sha", err)
			}
			candidates = append(candidates, sha)
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return domain.WrapError(domain.ErrInternal, "failed iterating GC candidate blobs", err)
		}
		_ = rows.Close()

		for _, sha := range candidates {
			// Remove expired soft-deleted asset references (links/collection_items cascade/cleanup).
			if _, err := conn.ExecContext(ctx, `
				DELETE FROM collection_items
				WHERE asset_id IN (SELECT id FROM assets WHERE blob_sha256 = ? AND deleted_at IS NOT NULL)`, sha); err != nil {
				return domain.WrapError(domain.ErrInternal, "failed to clean expired collection items during GC", err)
			}
			if _, err := conn.ExecContext(ctx, `
				DELETE FROM template_asset_links
				WHERE asset_id IN (SELECT id FROM assets WHERE blob_sha256 = ? AND deleted_at IS NOT NULL)`, sha); err != nil {
				return domain.WrapError(domain.ErrInternal, "failed to clean expired template links during GC", err)
			}
			if _, err := conn.ExecContext(ctx, `
				DELETE FROM assets WHERE blob_sha256 = ? AND deleted_at IS NOT NULL`, sha); err != nil {
				return domain.WrapError(domain.ErrInternal, "failed to purge expired soft-deleted assets during GC", err)
			}
			if _, err := conn.ExecContext(ctx, `DELETE FROM blob_text WHERE rowid=(SELECT text_rowid FROM blob_facts WHERE blob_sha256=?)`, sha); err != nil {
				return err
			}
			if _, err := conn.ExecContext(ctx, `DELETE FROM blobs WHERE sha256 = ?`, sha); err != nil {
				return domain.WrapError(domain.ErrInternal, "failed to purge unreferenced blob row", err)
			}
			swept = append(swept, sha)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	if deleteBlob != nil {
		for _, sha := range swept {
			if err := deleteBlob(sha); err != nil {
				return swept, err
			}
		}
	}
	return swept, nil
}
