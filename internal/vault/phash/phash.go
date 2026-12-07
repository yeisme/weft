package phash

import (
	"context"
	"database/sql"
	"image"
	"image/color"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"math"
	"math/bits"
	"sort"
	"strings"

	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
)

const (
	DefaultMaxDistance = 8
	dctSize            = 32
	lowFreq            = 8
)

var (
	dctCos   [dctSize][dctSize]float64
	dctScale [dctSize]float64
)

func init() {
	for u := 0; u < dctSize; u++ {
		if u == 0 {
			dctScale[u] = math.Sqrt(1.0 / float64(dctSize))
		} else {
			dctScale[u] = math.Sqrt(2.0 / float64(dctSize))
		}
		for x := 0; x < dctSize; x++ {
			dctCos[u][x] = math.Cos(math.Pi * float64(2*x+1) * float64(u) / float64(2*dctSize))
		}
	}
}

type NearDuplicate struct {
	AssetID    string            `json:"asset_id"`
	BlobSHA256 string            `json:"blob_sha256"`
	Title      string            `json:"title"`
	Stage      domain.AssetStage `json:"stage,omitempty"`
	PHash      uint64            `json:"phash"`
	Distance   int               `json:"distance"`
}

func ComputeDCT64(img image.Image) uint64 {
	if img == nil || img.Bounds().Dx() <= 0 || img.Bounds().Dy() <= 0 {
		return 0
	}
	b := img.Bounds()
	var gray [dctSize][dctSize]float64
	if b.Dx() >= dctSize && b.Dy() >= dctSize {
		sw, sh := b.Dx(), b.Dy()
		for dy := 0; dy < dctSize; dy++ {
			y0, y1 := b.Min.Y+(dy*sh)/dctSize, max(b.Min.Y+(dy*sh)/dctSize+1, b.Min.Y+((dy+1)*sh)/dctSize)
			for dx := 0; dx < dctSize; dx++ {
				x0, x1 := b.Min.X+(dx*sw)/dctSize, max(b.Min.X+(dx*sw)/dctSize+1, b.Min.X+((dx+1)*sw)/dctSize)
				var sum, cnt float64
				for y := y0; y < y1; y++ {
					for x := x0; x < x1; x++ {
						c := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
						sum += (0.299*float64(c.R) + 0.587*float64(c.G) + 0.114*float64(c.B)) * (float64(c.A) / 255.0)
						cnt++
					}
				}
				if cnt > 0 {
					gray[dy][dx] = sum / cnt
				}
			}
		}
	} else {
		small := image.NewNRGBA(image.Rect(0, 0, dctSize, dctSize))
		xdraw.BiLinear.Scale(small, small.Bounds(), img, b, xdraw.Src, nil)
		for y := 0; y < dctSize; y++ {
			for x := 0; x < dctSize; x++ {
				c := color.NRGBAModel.Convert(small.At(x, y)).(color.NRGBA)
				gray[y][x] = (0.299*float64(c.R) + 0.587*float64(c.G) + 0.114*float64(c.B)) * (float64(c.A) / 255.0)
			}
		}
	}
	var rowDCT [dctSize][lowFreq]float64
	for y := 0; y < dctSize; y++ {
		for u := 0; u < lowFreq; u++ {
			var sum float64
			for x := 0; x < dctSize; x++ {
				sum += gray[y][x] * dctCos[u][x]
			}
			rowDCT[y][u] = dctScale[u] * sum
		}
	}
	var low [lowFreq][lowFreq]float64
	ac := make([]float64, 0, lowFreq*lowFreq-1)
	for v := 0; v < lowFreq; v++ {
		for u := 0; u < lowFreq; u++ {
			var sum float64
			for y := 0; y < dctSize; y++ {
				sum += rowDCT[y][u] * dctCos[v][y]
			}
			low[v][u] = dctScale[v] * sum
			if v != 0 || u != 0 {
				ac = append(ac, low[v][u])
			}
		}
	}
	sort.Float64s(ac)
	median := ac[len(ac)/2]
	var hash uint64
	for v := 0; v < lowFreq; v++ {
		for u := 0; u < lowFreq; u++ {
			if (v != 0 || u != 0) && low[v][u] > median {
				hash |= uint64(1) << uint(v*lowFreq+u)
			}
		}
	}
	return hash
}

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
