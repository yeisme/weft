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
	AnalysisVersion = 1
	boxTargetMaxDim = 2048
	thumbMaxDim     = 256
	previewMaxDim   = 1024
	jpegQuality     = 82
	paletteSize     = 5
)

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

func (r Result) BlobAnalysis() domain.BlobMeta {
	return domain.BlobMeta{SHA256: r.SHA256, Width: r.Width, Height: r.Height, HasAlpha: &r.HasAlpha, AlphaCoverage: &r.AlphaCoverage,
		EdgeFringeRatio: &r.EdgeFringeRatio, FakeAlphaSuspect: &r.FakeAlphaSuspect, Palette: r.Palette, AnalysisVersion: r.AnalysisVersion}
}

func AnalyzeImage(img image.Image) Result {
	nrgba := toNRGBA(img)
	b, alpha, palette := nrgba.Bounds(), AnalyzeAlphaNRGBA(nrgba), ExtractPalette(nrgba, paletteSize)
	ext := "jpg"
	if alpha.HasAlpha {
		ext = "png"
	}
	return Result{
		AnalysisVersion: AnalysisVersion, Width: b.Dx(), Height: b.Dy(), HasAlpha: alpha.HasAlpha,
		AlphaCoverage: alpha.AlphaCoverage, EdgeFringeRatio: alpha.EdgeFringeRatio, FakeAlphaSuspect: alpha.FakeAlphaSuspect,
		Palette: palette, ThumbExt: ext, PreviewExt: ext,
	}
}

func AnalyzeAndPersist(casStore *cas.Store, blob cas.BlobInfo) (Result, error) {
	if casStore == nil {
		return Result{}, domain.NewError(domain.ErrInvalidArgument, "cas store is required")
	}
	f, err := casStore.OpenObject(blob.SHA256)
	if err != nil {
		return Result{}, err
	}
	defer f.Close()
	cfg, format, err := image.DecodeConfig(f)
	if err != nil {
		return Result{}, domain.WrapError(domain.ErrUnsupportedMedia, "failed to decode image configuration", err)
	}
	if maxPixels := casStore.MaxPixels(); cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width) > maxPixels/int64(cfg.Height) {
		return Result{}, domain.NewError(domain.ErrPayloadTooLarge, "image dimensions exceed maximum pixel limit")
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return Result{}, domain.WrapError(domain.ErrInternal, "failed to rewind blob for analysis", err)
	}
	img, _, err := image.Decode(f)
	if err != nil {
		return Result{}, domain.WrapError(domain.ErrUnsupportedMedia, "failed to decode image payload", err)
	}
	if blob.MIME == "" {
		blob.MIME = "image/" + format
	}
	return PersistImage(casStore, blob, img)
}

// PersistImage also accepts a decoded, upright photo from the EXIF reader.
func PersistImage(casStore *cas.Store, blob cas.BlobInfo, img image.Image) (Result, error) {
	nrgba := toNRGBA(img)
	res := AnalyzeImage(nrgba)
	res.SHA256, res.MIME = blob.SHA256, blob.MIME
	thumbBytes, previewBytes, ext, err := GenerateVariants(nrgba, res.HasAlpha)
	if err != nil {
		return Result{}, err
	}
	res.ThumbExt, res.PreviewExt = ext, ext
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

func GenerateVariants(img image.Image, hasAlpha bool) (thumb256, preview1024 []byte, ext string, err error) {
	working := toNRGBA(img)
	for working.Bounds().Dx() > boxTargetMaxDim || working.Bounds().Dy() > boxTargetMaxDim {
		working = boxDownsample2x(working)
	}
	previewImg := scaleCatmullRomFit(working, previewMaxDim)
	thumbImg := scaleCatmullRomFit(previewImg, thumbMaxDim)
	encFn := func(im image.Image) ([]byte, error) {
		var buf bytes.Buffer
		if hasAlpha {
			if err := (&png.Encoder{CompressionLevel: png.DefaultCompression}).Encode(&buf, im); err != nil {
				return nil, domain.WrapError(domain.ErrInternal, "failed to encode PNG variant", err)
			}
			return buf.Bytes(), nil
		}
		if err := jpeg.Encode(&buf, im, &jpeg.Options{Quality: jpegQuality}); err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to encode JPEG variant", err)
		}
		return buf.Bytes(), nil
	}
	ext = "jpg"
	if hasAlpha {
		ext = "png"
	}
	if thumb256, err = encFn(thumbImg); err != nil {
		return nil, nil, "", err
	}
	if preview1024, err = encFn(previewImg); err != nil {
		return nil, nil, "", err
	}
	return thumb256, preview1024, ext, nil
}

func boxDownsample2x(src *image.NRGBA) *image.NRGBA {
	sb := src.Bounds()
	dw, dh := max(1, sb.Dx()/2), max(1, sb.Dy()/2)
	dst := image.NewNRGBA(image.Rect(0, 0, dw, dh))
	for dy := 0; dy < dh; dy++ {
		sy0 := sb.Min.Y + dy*2
		sy1 := min(sb.Max.Y-1, sy0+1)
		for dx := 0; dx < dw; dx++ {
			sx0 := sb.Min.X + dx*2
			sx1 := min(sb.Max.X-1, sx0+1)
			var sumR, sumG, sumB, sumA uint32
			for _, c := range [4][2]int{{sx0, sy0}, {sx1, sy0}, {sx0, sy1}, {sx1, sy1}} {
				off := src.PixOffset(c[0], c[1])
				a := uint32(src.Pix[off+3])
				sumR += uint32(src.Pix[off]) * a
				sumG += uint32(src.Pix[off+1]) * a
				sumB += uint32(src.Pix[off+2]) * a
				sumA += a
			}
			doff := dst.PixOffset(dx, dy)
			if sumA > 0 {
				dst.Pix[doff], dst.Pix[doff+1], dst.Pix[doff+2], dst.Pix[doff+3] = uint8((sumR+sumA/2)/sumA), uint8((sumG+sumA/2)/sumA), uint8((sumB+sumA/2)/sumA), uint8((sumA+2)/4)
			}
		}
	}
	return dst
}

func scaleCatmullRomFit(src *image.NRGBA, maxDim int) *image.NRGBA {
	sb := src.Bounds()
	dw, dh := fitDimensions(sb.Dx(), sb.Dy(), maxDim)
	if dw == sb.Dx() && dh == sb.Dy() && sb.Min == (image.Point{}) {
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
		return maxDim, max(1, (h*maxDim+w/2)/w)
	}
	return max(1, (w*maxDim+h/2)/h), maxDim
}

func toNRGBA(img image.Image) *image.NRGBA {
	if nrgba, ok := img.(*image.NRGBA); ok && nrgba.Bounds().Min == (image.Point{}) {
		return nrgba
	}
	b := img.Bounds()
	dst := image.NewNRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			dst.SetNRGBA(x-b.Min.X, y-b.Min.Y, color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA))
		}
	}
	return dst
}
