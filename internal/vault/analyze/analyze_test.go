package analyze_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"math"
	"testing"

	"github.com/yeisme/weft/internal/vault/analyze"
	"github.com/yeisme/weft/internal/vault/cas"
)

func makeCheckerboard(w, h, cell int, c0, c1 color.NRGBA) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if ((x/cell)+(y/cell))%2 == 0 {
				img.SetNRGBA(x, y, c0)
			} else {
				img.SetNRGBA(x, y, c1)
			}
		}
	}
	return img
}

func TestAlphaCoverage(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 100, 100))
	for y := 0; y < 100; y++ {
		for x := 0; x < 100; x++ {
			switch {
			case y < 40:
				img.SetNRGBA(x, y, color.NRGBA{R: 0, G: 0, B: 0, A: 0})
			case y < 50:
				img.SetNRGBA(x, y, color.NRGBA{R: 200, G: 100, B: 80, A: 128})
			default:
				img.SetNRGBA(x, y, color.NRGBA{R: 220, G: 160, B: 120, A: 255})
			}
		}
	}
	res := analyze.AnalyzeImage(img)
	if !res.HasAlpha || math.Abs(res.AlphaCoverage-0.60) > 0.001 || math.Abs(res.EdgeFringeRatio-0.10) > 0.001 || res.FakeAlphaSuspect {
		t.Fatalf("unexpected alpha metrics: %+v", res)
	}
	opaque := image.NewNRGBA(image.Rect(0, 0, 64, 64))
	for y := 0; y < 64; y++ {
		for x := 0; x < 64; x++ {
			opaque.SetNRGBA(x, y, color.NRGBA{R: 120, G: 140, B: 160, A: 255})
		}
	}
	if analyze.AnalyzeImage(opaque).HasAlpha {
		t.Fatal("opaque image reported HasAlpha = true")
	}
}

func TestFakeTransparencyCheckerboard(t *testing.T) {
	light := color.NRGBA{R: 255, G: 255, B: 255, A: 255}
	grey := color.NRGBA{R: 204, G: 204, B: 204, A: 255}
	for _, cell := range []int{8, 16, 24, 32} {
		res := analyze.AnalyzeImage(makeCheckerboard(128, 128, cell, light, grey))
		if res.HasAlpha || !res.FakeAlphaSuspect {
			t.Fatalf("cell=%d: got HasAlpha=%v FakeAlpha=%v", cell, res.HasAlpha, res.FakeAlphaSuspect)
		}
	}
	fg := makeCheckerboard(256, 256, 16, light, grey)
	for y := 64; y < 192; y++ {
		for x := 64; x < 192; x++ {
			fg.SetNRGBA(x, y, color.NRGBA{R: 190, G: 130, B: 100, A: 255})
		}
	}
	if !analyze.AnalyzeImage(fg).FakeAlphaSuspect {
		t.Fatal("expected foreground-over-checkerboard to trigger FakeAlphaSuspect")
	}
	var jpgBuf bytes.Buffer
	_ = jpeg.Encode(&jpgBuf, fg, &jpeg.Options{Quality: 82})
	decodedJPG, err := jpeg.Decode(&jpgBuf)
	if err != nil || !analyze.AnalyzeImage(decodedJPG).FakeAlphaSuspect {
		t.Fatalf("expected JPEG-compressed checkerboard detection, err=%v", err)
	}
	gradient := image.NewNRGBA(image.Rect(0, 0, 128, 128))
	for y := 0; y < 128; y++ {
		for x := 0; x < 128; x++ {
			gradient.SetNRGBA(x, y, color.NRGBA{R: uint8(x * 2), G: uint8(y * 2), B: 120, A: 255})
		}
	}
	if analyze.AnalyzeImage(gradient).FakeAlphaSuspect {
		t.Fatal("smooth gradient falsely flagged")
	}
}

func TestAnalyzeAndPersistVariantsAndPalette(t *testing.T) {
	casStore, err := cas.New(t.TempDir())
	if err != nil {
		t.Fatalf("cas.New: %v", err)
	}
	bands := []color.NRGBA{
		{R: 220, G: 30, B: 30, A: 255}, {R: 30, G: 200, B: 40, A: 255},
		{R: 30, G: 60, B: 220, A: 255}, {R: 230, G: 200, B: 30, A: 255}, {R: 180, G: 40, B: 200, A: 255},
	}
	opaqueImg := image.NewNRGBA(image.Rect(0, 0, 2400, 600))
	for y := 0; y < 600; y++ {
		for x := 0; x < 2400; x++ {
			opaqueImg.SetNRGBA(x, y, bands[(x*5)/2400])
		}
	}
	var opaqueBuf bytes.Buffer
	_ = png.Encode(&opaqueBuf, opaqueImg)
	opaqueBlob, err := casStore.Put(bytes.NewReader(opaqueBuf.Bytes()))
	if err != nil {
		t.Fatalf("cas.Put: %v", err)
	}
	resOpaque, err := analyze.AnalyzeAndPersist(casStore, opaqueBlob)
	if err != nil || resOpaque.HasAlpha || resOpaque.ThumbExt != "jpg" || len(resOpaque.Palette) != 5 {
		t.Fatalf("unexpected opaque analysis: %+v err=%v", resOpaque, err)
	}
	thumbFile, thumbMIME, _, err := casStore.OpenDerived(opaqueBlob.SHA256, "thumb256")
	if err != nil {
		t.Fatalf("OpenDerived thumb256: %v", err)
	}
	defer thumbFile.Close()
	tCfg, _, _ := image.DecodeConfig(thumbFile)
	if thumbMIME != "image/jpeg" || tCfg.Width != 256 || tCfg.Height != 64 {
		t.Fatalf("thumb256 mismatch: %s %dx%d", thumbMIME, tCfg.Width, tCfg.Height)
	}
	metaFile, _, _, err := casStore.OpenDerived(opaqueBlob.SHA256, "analysis.v1.json")
	if err != nil {
		t.Fatalf("OpenDerived analysis: %v", err)
	}
	defer metaFile.Close()
	metaRaw, _ := io.ReadAll(metaFile)
	var decoded analyze.Result
	if err := json.Unmarshal(metaRaw, &decoded); err != nil || decoded.SHA256 != opaqueBlob.SHA256 {
		t.Fatalf("analysis json mismatch: %+v err=%v", decoded, err)
	}
	alphaImg := image.NewNRGBA(image.Rect(0, 0, 512, 512))
	for y := 128; y < 384; y++ {
		for x := 128; x < 384; x++ {
			alphaImg.SetNRGBA(x, y, color.NRGBA{R: 20, G: 180, B: 210, A: 255})
		}
	}
	var alphaBuf bytes.Buffer
	_ = png.Encode(&alphaBuf, alphaImg)
	alphaBlob, _ := casStore.Put(bytes.NewReader(alphaBuf.Bytes()))
	resAlpha, err := analyze.AnalyzeAndPersist(casStore, alphaBlob)
	if err != nil || !resAlpha.HasAlpha || resAlpha.ThumbExt != "png" {
		t.Fatalf("unexpected alpha analysis: %+v err=%v", resAlpha, err)
	}
}
