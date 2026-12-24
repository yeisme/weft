package phash

import (
	"context"
	"database/sql"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"math/bits"
	"sort"
	"strings"

	_ "golang.org/x/image/webp"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/phash/dct"
	"github.com/yeisme/weft/internal/vault/store"
)

const (
	DefaultMaxDistance = 8
)

type NearDuplicate struct {
	AssetID    string            `json:"asset_id"`
	BlobSHA256 string            `json:"blob_sha256"`
	Title      string            `json:"title"`
	Stage      domain.AssetStage `json:"stage,omitempty"`
	PHash      uint64            `json:"phash"`
	Distance   int               `json:"distance"`
}

func ComputeDCT64(img image.Image) uint64 { return dct.ComputeDCT64(img) }

func ComputeDCT64FromReader(r io.Reader) (uint64, error) {
	if r == nil {
		return 0, domain.NewError(domain.ErrInvalidArgument, "image reader is required")
	}
	img, _, err := image.Decode(r)
	if err != nil {
		return 0, domain.WrapError(domain.ErrUnsupportedMedia, "failed to decode image for perceptual hash", err)
	}
	return ComputeDCT64(img), nil
}

func HammingDistance(a, b uint64) int { return bits.OnesCount64(a ^ b) }

func PersistBlobPHash(ctx context.Context, s *store.Store, sha string, hash uint64) error {
	if s == nil || s.DB() == nil {
		return domain.NewError(domain.ErrDaemonRequired, "vault store is not initialized")
	}
	if s.ReadOnly() {
		return domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required to persist phash")
	}
	if !cas.IsValidSHA256(sha) {
		return domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	conn, err := s.DB().Conn(ctx)
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to acquire vault DB connection", err)
	}
	defer conn.Close()
	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return domain.WrapError(domain.ErrRepoBusy, "failed to start phash write transaction", err)
	}
	committed := false
	defer func() {
		if !committed {
			_, _ = conn.ExecContext(context.Background(), "ROLLBACK")
		}
	}()
	res, err := conn.ExecContext(ctx, `UPDATE blobs SET phash = ? WHERE sha256 = ?`, int64(hash), sha)
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to update blob phash", err)
	}
	if affected, _ := res.RowsAffected(); affected == 0 {
		return domain.NewError(domain.ErrNotFound, "blob not found")
	}
	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to commit phash write transaction", err)
	}
	committed = true
	return nil
}

func ComputeAndPersist(ctx context.Context, casStore *cas.Store, sqlStore *store.Store, sha string) (uint64, error) {
	if casStore == nil || sqlStore == nil {
		return 0, domain.NewError(domain.ErrInvalidArgument, "cas store and vault metadata store are required")
	}
	f, err := casStore.OpenObject(sha)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	cfg, _, err := image.DecodeConfig(f)
	if err != nil {
		return 0, domain.WrapError(domain.ErrUnsupportedMedia, "invalid image header", err)
	}
	maxPixels := casStore.MaxPixels()
	if maxPixels <= 0 {
		maxPixels = cas.DefaultMaxImagePixels
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width) > maxPixels/int64(cfg.Height) {
		return 0, domain.NewError(domain.ErrPayloadTooLarge, "image dimensions exceed maximum pixel limit")
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return 0, domain.WrapError(domain.ErrInternal, "failed to rewind blob for phash", err)
	}
	hash, err := ComputeDCT64FromReader(f)
	if err != nil {
		return 0, err
	}
	if err := PersistBlobPHash(ctx, sqlStore, sha, hash); err != nil {
		return 0, err
	}
	return hash, nil
}

func FindNearDuplicates(ctx context.Context, s *store.Store, target uint64, maxDist int, excludeAssetID string) ([]NearDuplicate, error) {
	if s == nil || s.DB() == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "vault store is not initialized")
	}
	if maxDist < 0 {
		maxDist = DefaultMaxDistance
	}
	excludeID := strings.TrimSpace(excludeAssetID)
	rows, err := s.DB().QueryContext(ctx, `SELECT a.id, a.blob_sha256, a.title, a.stage, b.phash FROM assets a JOIN blobs b ON b.sha256 = a.blob_sha256 WHERE a.deleted_at IS NULL AND b.phash IS NOT NULL`)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to query blobs for near duplicates", err)
	}
	defer rows.Close()
	matches := []NearDuplicate{}
	for rows.Next() {
		var (
			id, sha, title string
			stageNull      sql.NullString
			rawHash        int64
		)
		if err := rows.Scan(&id, &sha, &title, &stageNull, &rawHash); err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan near-duplicate candidate", err)
		}
		if excludeID != "" && id == excludeID {
			continue
		}
		if h, dist := uint64(rawHash), bits.OnesCount64(uint64(rawHash)^target); dist <= maxDist {
			matches = append(matches, NearDuplicate{AssetID: id, BlobSHA256: sha, Title: title, Stage: domain.AssetStage(stageNull.String), PHash: h, Distance: dist})
		}
	}
	if err := rows.Err(); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed iterating near-duplicate candidates", err)
	}
	sort.Slice(matches, func(i, j int) bool {
		if matches[i].Distance != matches[j].Distance {
			return matches[i].Distance < matches[j].Distance
		}
		return matches[i].AssetID < matches[j].AssetID
	})
	return matches, nil
}
