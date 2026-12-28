package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// DefaultBlobGCRetention is the 30-day grace period before blobs that no asset uses
// are swept from SQLite and CAS storage.
const DefaultBlobGCRetention = 30 * 24 * time.Hour

// contentKeptElsewhere is true for content that something other than an asset still shows: a screen of a prototype, an
// earlier revision of one, or the snippet of a pattern card. They keep their HTML in the same files as the assets, by
// the same hash, so an asset with the same content must not take the file along. %s stands for the hash.
const contentKeptElsewhere = `(EXISTS(SELECT 1 FROM prototype_screens k WHERE k.html_blob_sha256=%[1]s)
  OR EXISTS(SELECT 1 FROM prototype_revisions k WHERE k.html_blob_sha256=%[1]s)
  OR EXISTS(SELECT 1 FROM pattern_cards k WHERE k.snippet_html_blob_sha256=%[1]s))`

// SweepUnreferencedBlobs performs mark-and-sweep GC for blobs that no asset uses and that
// were stored at least retention ago (defaults to 30 days). What lies in the trash uses its
// blob like everything else: only the person, or the period they chose, empties the trash.
// Blobs shown by a prototype or a pattern card are never deleted either.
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
		rows, err := conn.QueryContext(ctx, `
			SELECT b.sha256
			FROM blobs b
			WHERE NOT EXISTS (SELECT 1 FROM assets a WHERE a.blob_sha256 = b.sha256)
			AND NOT `+fmt.Sprintf(contentKeptElsewhere, "b.sha256")+`
			AND b.created_at <= ?
			ORDER BY b.sha256 ASC`, cutoff)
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
