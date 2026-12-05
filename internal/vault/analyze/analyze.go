// Package analyze implements Weft's pure-Go (CGO_ENABLED=0) media analysis
// pipeline for the Asset Vault: 2x box downsampling + CatmullRom thumbnail and
// preview generation, RGBA alpha coverage & fringe metrics, fake-transparency
// checkerboard detection, slot-specific QA rules, and 64x64 median-cut 5-color
// palette extraction.
package analyze

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"io"

	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
)

const (
	// AnalysisVersion tracks the schema/algorithm version persisted in
	// blobs.analysis_version and derived/<ab>/<sha256>/analysis.v1.json.
	AnalysisVersion = 1

	boxTargetMaxDim = 2048
	thumbMaxDim     = 256
	previewMaxDim   = 1024
	jpegQuality     = 82
	paletteSize     = 5
)

// Result contains the full deterministic pure-Go analysis output for a blob.
type Result struct {
	AnalysisVersion  int      `json:"analysis_version"`
	SHA256           string   `json:"sha256,omitempty"`
	MIME             string   `json:"mime,omitempty"`
	Width            int      `json:"width"`
	Height           int      `json:"height"`
	HasAlpha         bool     `json:"has_alpha"`
	AlphaCoverage    float64  `json:"alpha_coverage"`
	EdgeFringeRatio  float64  `json:"edge_fringe_ratio"`
	FakeAlphaSuspect bool     `json:"fake_alpha_suspect"`
	Palette          []string `json:"palette"`
	ThumbExt         string   `json:"thumb_ext,omitempty"`
	PreviewExt       string   `json:"preview_ext,omitempty"`
}

// AnalyzeImage computes alpha QA, fake-transparency detection, and the 5-color
// median-cut palette directly from an in-memory image.
func AnalyzeImage(img image.Image) Result {
	nrgba := toNRGBA(img)
	b := nrgba.Bounds()
	alpha := AnalyzeAlphaNRGBA(nrgba)
	palette := ExtractPalette(nrgba, paletteSize)
	ext := "jpg"
	if alpha.HasAlpha {
		ext = "png"
	}
	return Result{
		AnalysisVersion:  AnalysisVersion,
		Width:            b.Dx(),
		Height:           b.Dy(),
		HasAlpha:         alpha.HasAlpha,
		AlphaCoverage:    alpha.AlphaCoverage,
		EdgeFringeRatio:  alpha.EdgeFringeRatio,
		FakeAlphaSuspect: alpha.FakeAlphaSuspect,
		Palette:          palette,
		ThumbExt:         ext,
		PreviewExt:       ext,
	}
}

// AnalyzeAndPersist decodes a blob from casStore (enforcing the 120 MP guard
// before full decode), runs the full pure-Go analysis pipeline, generates
// thumb256 and preview1024 variants (PNG if alpha is present, JPEG q82 if
// opaque), and atomically persists derived artifacts + analysis.v1.json.
func AnalyzeAndPersist(casStore *cas.Store, blob cas.BlobInfo) (Result, error) {
	if casStore == nil {
		return Result{}, domain.NewError(domain.ErrInvalidArgument, "cas store is required")
	}
	f, err := casStore.OpenObject(blob.SHA256)
	if err != nil {
		return Result{}, err
	}
	defer f.Close()

	// Guard image dimensions before full decode even if invoked directly.
	cfg, format, err := image.DecodeConfig(f)
	if err != nil {
		return Result{}, domain.WrapError(domain.ErrUnsupportedMedia, "failed to decode image configuration", err)
	}
	maxPixels := casStore.MaxPixels()
	if cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width) > maxPixels/int64(cfg.Height) {
		return Result{}, domain.NewError(domain.ErrPayloadTooLarge, "image dimensions exceed maximum pixel limit")
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return Result{}, domain.WrapError(domain.ErrInternal, "failed to rewind blob for analysis", err)
	}

	img, _, err := image.Decode(f)
	if err != nil {
		return Result{}, domain.WrapError(domain.ErrUnsupportedMedia, "failed to decode image payload", err)
	}

	nrgba := toNRGBA(img)
	res := AnalyzeImage(nrgba)
	res.SHA256 = blob.SHA256
	if blob.MIME != "" {
		res.MIME = blob.MIME
	} else {
		res.MIME = "image/" + format
	}

	thumbBytes, previewBytes, ext, err := GenerateVariants(nrgba, res.HasAlpha)
	if err != nil {
		return Result{}, err
	}
	res.ThumbExt = ext
	res.PreviewExt = ext

	if err := casStore.WriteDerivedAtomic(blob.SHA256, fmt.Sprintf("thumb256.%s", ext), thumbBytes); err != nil {
		return Result{}, err
	}
	if err := casStore.WriteDerivedAtomic(blob.SHA256, fmt.Sprintf("preview1024.%s", ext), previewBytes); err != nil {
		return Result{}, err
	}

	metaBytes, err := json.MarshalIndent(res, "", "  ")
	if err != nil {
		return Result{}, domain.WrapError(domain.ErrInternal, "failed to encode analysis metadata", err)
	}
	if err := casStore.WriteDerivedAtomic(blob.SHA256, "analysis.v1.json", metaBytes); err != nil {
		return Result{}, err
	}

	return res, nil
}

// GenerateVariants performs 2x box downsampling down to <=2048px followed by
// golang.org/x/image/draw.CatmullRom scaling to produce thumb256 and
// preview1024 encoded as PNG (when hasAlpha) or JPEG quality 82 (when opaque).
func GenerateVariants(img image.Image, hasAlpha bool) (thumb256 []byte, preview1024 []byte, ext string, err error) {
	working := toNRGBA(img)
	for working.Bounds().Dx() > boxTargetMaxDim || working.Bounds().Dy() > boxTargetMaxDim {
		working = boxDownsample2x(working)
	}

	previewImg := scaleCatmullRomFit(working, previewMaxDim)
	thumbImg := scaleCatmullRomFit(previewImg, thumbMaxDim)

	if hasAlpha {
		ext = "png"
		thumb256, err = encodePNG(thumbImg)
		if err != nil {
			return nil, nil, "", err
		}
		preview1024, err = encodePNG(previewImg)
		if err != nil {
			return nil, nil, "", err
		}
		return thumb256, preview1024, ext, nil
	}

	ext = "jpg"
	thumb256, err = encodeJPEG(thumbImg, jpegQuality)
	if err != nil {
		return nil, nil, "", err
	}
	preview1024, err = encodeJPEG(previewImg, jpegQuality)
	if err != nil {
		return nil, nil, "", err
	}
	return thumb256, preview1024, ext, nil
}

// boxDownsample2x halves src dimensions using an alpha-weighted 2x2 box filter
// so transparent background RGB values never bleed dark halos into edges.
func boxDownsample2x(src *image.NRGBA) *image.NRGBA {
	sb := src.Bounds()
	sw, sh := sb.Dx(), sb.Dy()
	dw := max(1, sw/2)
	dh := max(1, sh/2)
	dst := image.NewNRGBA(image.Rect(0, 0, dw, dh))

	for dy := 0; dy < dh; dy++ {
		sy0 := sb.Min.Y + dy*2
		sy1 := min(sb.Max.Y-1, sy0+1)
		for dx := 0; dx < dw; dx++ {
			sx0 := sb.Min.X + dx*2
			sx1 := min(sb.Max.X-1, sx0+1)

			var sumR, sumG, sumB, sumA uint32
			coords := [4][2]int{{sx0, sy0}, {sx1, sy0}, {sx0, sy1}, {sx1, sy1}}
			for _, c := range coords {
				off := src.PixOffset(c[0], c[1])
				a := uint32(src.Pix[off+3])
				sumR += uint32(src.Pix[off]) * a
				sumG += uint32(src.Pix[off+1]) * a
				sumB += uint32(src.Pix[off+2]) * a
				sumA += a
			}

			doff := dst.PixOffset(dx, dy)
			if sumA == 0 {
				dst.Pix[doff] = 0
				dst.Pix[doff+1] = 0
				dst.Pix[doff+2] = 0
				dst.Pix[doff+3] = 0
			} else {
				dst.Pix[doff] = uint8((sumR + sumA/2) / sumA)
				dst.Pix[doff+1] = uint8((sumG + sumA/2) / sumA)
				dst.Pix[doff+2] = uint8((sumB + sumA/2) / sumA)
				dst.Pix[doff+3] = uint8((sumA + 2) / 4)
			}
		}
	}
	return dst
}

func scaleCatmullRomFit(src *image.NRGBA, maxDim int) *image.NRGBA {
	sb := src.Bounds()
	sw, sh := sb.Dx(), sb.Dy()
	dw, dh := fitDimensions(sw, sh, maxDim)
	if dw == sw && dh == sh && sb.Min.X == 0 && sb.Min.Y == 0 {
		return src
	}
	dst := image.NewNRGBA(image.Rect(0, 0, dw, dh))
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, sb, xdraw.Over, nil)
	return dst
}

func fitDimensions(w, h, maxDim int) (int, int) {
	if w <= 0 || h <= 0 {
		return 1, 1
	}
	if w <= maxDim && h <= maxDim {
		return w, h
	}
	if w >= h {
		dw := maxDim
		dh := max(1, (h*maxDim+w/2)/w)
		return dw, dh
	}
	dh := maxDim
	dw := max(1, (w*maxDim+h/2)/h)
	return dw, dh
}

func encodePNG(img image.Image) ([]byte, error) {
	var buf bytes.Buffer
	enc := png.Encoder{CompressionLevel: png.DefaultCompression}
	if err := enc.Encode(&buf, img); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to encode PNG variant", err)
	}
	return buf.Bytes(), nil
}

func encodeJPEG(img image.Image, quality int) ([]byte, error) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: quality}); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to encode JPEG variant", err)
	}
	return buf.Bytes(), nil
}

func toNRGBA(img image.Image) *image.NRGBA {
	if nrgba, ok := img.(*image.NRGBA); ok && nrgba.Bounds().Min == (image.Point{}) {
		return nrgba
	}
	b := img.Bounds()
	dst := image.NewNRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			c := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
			dst.SetNRGBA(x-b.Min.X, y-b.Min.Y, c)
		}
	}
	return dst
}
