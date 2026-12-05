// Package phash implements pure-Go (CGO_ENABLED=0) 64-bit DCT perceptual
// hashing, SQLite blobs.phash persistence, Hamming-distance near-duplicate
// lookup, and an allowlisted, symlink-jailed Watch Folder ingester.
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
	// DefaultMaxDistance is the default Hamming distance threshold for
	// near-duplicate image lookup (bits.OnesCount64(a^b) <= 8).
	DefaultMaxDistance = 8

	dctSize = 32
	lowFreq = 8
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

// NearDuplicate describes an active Vault asset whose 64-bit DCT pHash is
// within maxDist Hamming distance of a query hash.
type NearDuplicate struct {
	AssetID    string           `json:"asset_id"`
	BlobSHA256 string           `json:"blob_sha256"`
	Title      string           `json:"title"`
	Slot       domain.AssetSlot `json:"slot,omitempty"`
	PHash      uint64           `json:"phash"`
	Distance   int              `json:"distance"`
}

// ComputeDCT64 computes a pure-Go 64-bit DCT perceptual hash over img:
//  1. Resamples img to 32x32 grayscale luminance (premultiplying alpha over black
//     so hidden RGB values in transparent regions never corrupt the hash).
//  2. Computes the separable 2D Type-II DCT of the 32x32 matrix.
//  3. Extracts the top-left 8x8 low-frequency block and thresholds the 63 AC
//     coefficients against their median (leaving DC bit 0 unset for invariance
//     to uniform brightness shifts).
func ComputeDCT64(img image.Image) uint64 {
	if img == nil {
		return 0
	}
	b := img.Bounds()
	if b.Dx() <= 0 || b.Dy() <= 0 {
		return 0
	}

	var gray [dctSize][dctSize]float64
	if b.Dx() >= dctSize && b.Dy() >= dctSize {
		// Area-averaged box downsampling acts as a ringing-free low-pass filter
		// that resists JPEG compression artifacts and resolution scaling.
		sw, sh := b.Dx(), b.Dy()
		for dy := 0; dy < dctSize; dy++ {
			y0 := b.Min.Y + (dy*sh)/dctSize
			y1 := b.Min.Y + ((dy+1)*sh)/dctSize
			if y1 <= y0 {
				y1 = y0 + 1
			}
			for dx := 0; dx < dctSize; dx++ {
				x0 := b.Min.X + (dx*sw)/dctSize
				x1 := b.Min.X + ((dx+1)*sw)/dctSize
				if x1 <= x0 {
					x1 = x0 + 1
				}
				var sum float64
				var cnt float64
				for y := y0; y < y1; y++ {
					for x := x0; x < x1; x++ {
						c := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
						alpha := float64(c.A) / 255.0
						sum += (0.299*float64(c.R) + 0.587*float64(c.G) + 0.114*float64(c.B)) * alpha
						cnt++
					}
				}
				if cnt > 0 {
					gray[dy][dx] = sum / cnt
				}
			}
		}
	} else {
		// Upsample tiny images cleanly via pure-Go BiLinear.
		small := image.NewNRGBA(image.Rect(0, 0, dctSize, dctSize))
		xdraw.BiLinear.Scale(small, small.Bounds(), img, b, xdraw.Src, nil)
		for y := 0; y < dctSize; y++ {
			for x := 0; x < dctSize; x++ {
				c := color.NRGBAModel.Convert(small.At(x, y)).(color.NRGBA)
				alpha := float64(c.A) / 255.0
				gray[y][x] = (0.299*float64(c.R) + 0.587*float64(c.G) + 0.114*float64(c.B)) * alpha
			}
		}
	}

	// Separable 2D DCT: first transform rows (32 -> 8 needed columns), then columns (32 -> 8 rows).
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
			val := dctScale[v] * sum
			low[v][u] = val
			if v != 0 || u != 0 {
				ac = append(ac, val)
			}
		}
	}

	sort.Float64s(ac)
	// Median of 63 AC coefficients (index 31).
	median := ac[len(ac)/2]

	var hash uint64
	for v := 0; v < lowFreq; v++ {
		for u := 0; u < lowFreq; u++ {
			if v == 0 && u == 0 {
				continue
			}
			if low[v][u] > median {
				bit := uint(v*lowFreq + u)
				hash |= uint64(1) << bit
			}
		}
	}
	return hash
}

// ComputeDCT64FromReader decodes an image stream (PNG, JPEG, GIF, WebP) and
// computes its 64-bit DCT perceptual hash.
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

// HammingDistance returns the Hamming distance between two 64-bit perceptual hashes.
func HammingDistance(a, b uint64) int {
	return bits.OnesCount64(a ^ b)
}

// PersistBlobPHash persists a 64-bit DCT perceptual hash in blobs.phash for
// sha256Hex using a BEGIN IMMEDIATE write transaction.
func PersistBlobPHash(ctx context.Context, s *store.Store, sha256Hex string, hash uint64) error {
	if s == nil || s.DB() == nil {
		return domain.NewError(domain.ErrDaemonRequired, "vault store is not initialized")
	}
	if s.ReadOnly() {
		return domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required to persist phash")
	}
	if !cas.IsValidSHA256(sha256Hex) {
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

	res, err := conn.ExecContext(ctx, `UPDATE blobs SET phash = ? WHERE sha256 = ?`, int64(hash), sha256Hex)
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

// ComputeAndPersist decodes a CAS blob (enforcing the 120 MP pixel cap before
// full decode), computes ComputeDCT64, and persists it in blobs.phash.
func ComputeAndPersist(ctx context.Context, casStore *cas.Store, sqlStore *store.Store, sha256Hex string) (uint64, error) {
	if casStore == nil || sqlStore == nil {
		return 0, domain.NewError(domain.ErrInvalidArgument, "cas store and vault metadata store are required")
	}
	f, err := casStore.OpenObject(sha256Hex)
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
	if err := PersistBlobPHash(ctx, sqlStore, sha256Hex, hash); err != nil {
		return 0, err
	}
	return hash, nil
}

// FindNearDuplicates scans active Vault assets whose blobs.phash is populated
// and returns those within maxDist Hamming distance of target using
// bits.OnesCount64(a^b) <= maxDist. Passing maxDist < 0 defaults to
// DefaultMaxDistance (8).
func FindNearDuplicates(ctx context.Context, s *store.Store, target uint64, maxDist int, excludeAssetID string) ([]NearDuplicate, error) {
	if s == nil || s.DB() == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "vault store is not initialized")
	}
	if maxDist < 0 {
		maxDist = DefaultMaxDistance
	}
	excludeID := strings.TrimSpace(excludeAssetID)

	rows, err := s.DB().QueryContext(ctx, `
		SELECT a.id, a.blob_sha256, a.title, a.slot, b.phash
		FROM assets a
		JOIN blobs b ON b.sha256 = a.blob_sha256
		WHERE a.deleted_at IS NULL AND b.phash IS NOT NULL`)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to query blobs for near duplicates", err)
	}
	defer rows.Close()

	matches := make([]NearDuplicate, 0)
	for rows.Next() {
		var (
			id       string
			sha      string
			title    string
			slotNull sql.NullString
			rawHash  int64
		)
		if scanErr := rows.Scan(&id, &sha, &title, &slotNull, &rawHash); scanErr != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan near-duplicate candidate", scanErr)
		}
		if excludeID != "" && id == excludeID {
			continue
		}
		h := uint64(rawHash)
		dist := bits.OnesCount64(h ^ target)
		if dist <= maxDist {
			matches = append(matches, NearDuplicate{
				AssetID:    id,
				BlobSHA256: sha,
				Title:      title,
				Slot:       domain.AssetSlot(slotNull.String),
				PHash:      h,
				Distance:   dist,
			})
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
