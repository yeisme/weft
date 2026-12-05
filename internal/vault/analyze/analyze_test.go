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

	"github.com/yeisme/weft/internal/domain"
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
	// 100x100 image:
	// - top 40 rows: fully transparent (A=0) -> 40%
	// - middle 10 rows: semi-transparent anti-aliased fringe (A=128) -> 10%
	// - bottom 50 rows: fully opaque (A=255) -> 50%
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
	if !res.HasAlpha {
		t.Fatal("HasAlpha = false, want true")
	}
	if math.Abs(res.AlphaCoverage-0.60) > 0.001 {
		t.Fatalf("AlphaCoverage = %.4f, want 0.60", res.AlphaCoverage)
	}
	if math.Abs(res.EdgeFringeRatio-0.10) > 0.001 {
		t.Fatalf("EdgeFringeRatio = %.4f, want 0.10", res.EdgeFringeRatio)
	}
	if res.FakeAlphaSuspect {
		t.Fatal("FakeAlphaSuspect = true on real alpha image, want false")
	}

	// All 6 character slots must PASS with real alpha & no fake checkerboard.
	charSlots := []domain.AssetSlot{
		domain.SlotHeadCore,
		domain.SlotBodyCore,
		domain.SlotSurfaceCoat,
		domain.SlotWearable,
		domain.SlotAccessory,
		domain.SlotExtensionPart,
	}
	for _, slot := range charSlots {
		qa := analyze.EvaluateSlotQA(slot, res)
		if !qa.Pass {
			t.Fatalf("slot %s failed QA unexpectedly: %+v", slot, qa.Issues)
		}
	}

	// An opaque image MUST fail character slot QA with MISSING_ALPHA.
	opaque := image.NewNRGBA(image.Rect(0, 0, 64, 64))
	for y := 0; y < 64; y++ {
		for x := 0; x < 64; x++ {
			opaque.SetNRGBA(x, y, color.NRGBA{R: 120, G: 140, B: 160, A: 255})
		}
	}
	opaqueRes := analyze.AnalyzeImage(opaque)
	if opaqueRes.HasAlpha {
		t.Fatal("opaque image reported HasAlpha = true")
	}
	if qa := analyze.EvaluateSlotQA(domain.SlotHeadCore, opaqueRes); qa.Pass {
		t.Fatal("expected opaque image to fail head_core QA")
	}
}

func TestFakeTransparencyCheckerboard(t *testing.T) {
	light := color.NRGBA{R: 255, G: 255, B: 255, A: 255}
	grey := color.NRGBA{R: 204, G: 204, B: 204, A: 255}

	// 1. Classic 8px, 16px, and 32px opaque checkerboards must all be flagged.
	for _, cell := range []int{8, 16, 24, 32} {
		cb := makeCheckerboard(128, 128, cell, light, grey)
		res := analyze.AnalyzeImage(cb)
		if res.HasAlpha {
			t.Fatalf("cell=%d: opaque checkerboard reported HasAlpha=true", cell)
		}
		if !res.FakeAlphaSuspect {
			t.Fatalf("cell=%d: expected FakeAlphaSuspect=true, got false", cell)
		}
		qa := analyze.EvaluateSlotQA(domain.SlotHeadCore, res)
		if qa.Pass {
			t.Fatalf("cell=%d: expected head_core QA to reject fake checkerboard", cell)
		}
	}

	// 2. Foreground subject centered over a 16px checkerboard (classic AI cutout failure).
	fgOnChecker := makeCheckerboard(256, 256, 16, light, grey)
	for y := 64; y < 192; y++ {
		for x := 64; x < 192; x++ {
			fgOnChecker.SetNRGBA(x, y, color.NRGBA{R: 190, G: 130, B: 100, A: 255})
		}
	}
	resFG := analyze.AnalyzeImage(fgOnChecker)
	if !resFG.FakeAlphaSuspect {
		t.Fatal("expected foreground-over-checkerboard to trigger FakeAlphaSuspect=true")
	}

	// 3. JPEG-compressed (q82) 16px checkerboard must still be detected.
	var jpgBuf bytes.Buffer
	if err := jpeg.Encode(&jpgBuf, fgOnChecker, &jpeg.Options{Quality: 82}); err != nil {
		t.Fatalf("jpeg.Encode: %v", err)
	}
	decodedJPG, err := jpeg.Decode(&jpgBuf)
	if err != nil {
		t.Fatalf("jpeg.Decode: %v", err)
	}
	resJPG := analyze.AnalyzeImage(decodedJPG)
	if !resJPG.FakeAlphaSuspect {
		t.Fatal("expected JPEG-compressed fake checkerboard to trigger FakeAlphaSuspect=true")
	}

	// 4. False-positive guards: gradient, solid fill, stripes, and 4px micro-texture must NOT trigger.
	gradient := image.NewNRGBA(image.Rect(0, 0, 128, 128))
	for y := 0; y < 128; y++ {
		for x := 0; x < 128; x++ {
			gradient.SetNRGBA(x, y, color.NRGBA{R: uint8(x * 2), G: uint8(y * 2), B: 120, A: 255})
		}
	}
	if analyze.AnalyzeImage(gradient).FakeAlphaSuspect {
		t.Fatal("smooth gradient falsely flagged as FakeAlphaSuspect")
	}

	stripes := image.NewNRGBA(image.Rect(0, 0, 128, 128))
	for y := 0; y < 128; y++ {
		for x := 0; x < 128; x++ {
			if (x/16)%2 == 0 {
				stripes.SetNRGBA(x, y, light)
			} else {
				stripes.SetNRGBA(x, y, grey)
			}
		}
	}
	if analyze.AnalyzeImage(stripes).FakeAlphaSuspect {
		t.Fatal("vertical stripes falsely flagged as FakeAlphaSuspect")
	}

	micro4 := makeCheckerboard(128, 128, 4, light, grey)
	if analyze.AnalyzeImage(micro4).FakeAlphaSuspect {
		t.Fatal("4px micro-pattern (outside 8-32px range) falsely flagged as FakeAlphaSuspect")
	}
}

func TestEnvironmentShellMustBeOpaque(t *testing.T) {
	// 1. Fully opaque environment canvas -> PASS.
	opaqueEnv := image.NewNRGBA(image.Rect(0, 0, 128, 96))
	for y := 0; y < 96; y++ {
		for x := 0; x < 128; x++ {
			opaqueEnv.SetNRGBA(x, y, color.NRGBA{
				R: uint8(40 + x/2),
				G: uint8(60 + y/2),
				B: 140,
				A: 255,
			})
		}
	}
	opaqueRes := analyze.AnalyzeImage(opaqueEnv)
	qaOpaque := analyze.EvaluateSlotQA(domain.SlotEnvironmentShell, opaqueRes)
	if !qaOpaque.Pass {
		t.Fatalf("opaque environment_shell failed QA: %+v", qaOpaque.Issues)
	}

	// 2. Environment with transparent corner -> FAIL with ENVIRONMENT_NOT_OPAQUE.
	transEnv := image.NewNRGBA(image.Rect(0, 0, 128, 96))
	for y := 0; y < 96; y++ {
		for x := 0; x < 128; x++ {
			if x < 16 && y < 16 {
				transEnv.SetNRGBA(x, y, color.NRGBA{R: 0, G: 0, B: 0, A: 0})
			} else {
				transEnv.SetNRGBA(x, y, color.NRGBA{R: 80, G: 110, B: 130, A: 255})
			}
		}
	}
	transRes := analyze.AnalyzeImage(transEnv)
	qaTrans := analyze.EvaluateSlotQA(domain.SlotEnvironmentShell, transRes)
	if qaTrans.Pass {
		t.Fatal("expected transparent environment_shell to FAIL QA")
	}
	foundNotOpaque := false
	for _, iss := range qaTrans.Issues {
		if iss.Code == "ENVIRONMENT_NOT_OPAQUE" {
			foundNotOpaque = true
		}
	}
	if !foundNotOpaque {
		t.Fatalf("expected ENVIRONMENT_NOT_OPAQUE issue, got %+v", qaTrans.Issues)
	}

	// 3. Environment with fake checkerboard background -> FAIL.
	cbEnv := makeCheckerboard(128, 128, 16,
		color.NRGBA{R: 255, G: 255, B: 255, A: 255},
		color.NRGBA{R: 204, G: 204, B: 204, A: 255},
	)
	if qa := analyze.EvaluateSlotQA(domain.SlotEnvironmentShell, analyze.AnalyzeImage(cbEnv)); qa.Pass {
		t.Fatal("expected fake-checkerboard environment_shell to FAIL QA")
	}
}

func TestAnalyzeAndPersistVariantsAndPalette(t *testing.T) {
	casStore, err := cas.New(t.TempDir())
	if err != nil {
		t.Fatalf("cas.New: %v", err)
	}

	// Build a 5-band colorful image >2048px wide to exercise 2x box downsample + CatmullRom + 5-color median-cut.
	// Use opaque image first -> derived variants must be JPEG.
	bands := []color.NRGBA{
		{R: 220, G: 30, B: 30, A: 255},
		{R: 30, G: 200, B: 40, A: 255},
		{R: 30, G: 60, B: 220, A: 255},
		{R: 230, G: 200, B: 30, A: 255},
		{R: 180, G: 40, B: 200, A: 255},
	}
	opaqueImg := image.NewNRGBA(image.Rect(0, 0, 2400, 600))
	for y := 0; y < 600; y++ {
		for x := 0; x < 2400; x++ {
			opaqueImg.SetNRGBA(x, y, bands[(x*5)/2400])
		}
	}
	var opaqueBuf bytes.Buffer
	if err := png.Encode(&opaqueBuf, opaqueImg); err != nil {
		t.Fatalf("png.Encode opaque: %v", err)
	}
	opaqueBlob, err := casStore.Put(bytes.NewReader(opaqueBuf.Bytes()))
	if err != nil {
		t.Fatalf("cas.Put opaque: %v", err)
	}

	resOpaque, err := analyze.AnalyzeAndPersist(casStore, opaqueBlob)
	if err != nil {
		t.Fatalf("AnalyzeAndPersist opaque: %v", err)
	}
	if resOpaque.HasAlpha || resOpaque.ThumbExt != "jpg" || resOpaque.PreviewExt != "jpg" {
		t.Fatalf("expected opaque jpg variants, got %+v", resOpaque)
	}
	if len(resOpaque.Palette) != 5 {
		t.Fatalf("expected 5 palette colors, got %v", resOpaque.Palette)
	}

	thumbFile, thumbMIME, _, err := casStore.OpenDerived(opaqueBlob.SHA256, "thumb256")
	if err != nil {
		t.Fatalf("OpenDerived thumb256: %v", err)
	}
	defer thumbFile.Close()
	if thumbMIME != "image/jpeg" {
		t.Fatalf("opaque thumb256 MIME = %q, want image/jpeg", thumbMIME)
	}
	tCfg, _, err := image.DecodeConfig(thumbFile)
	if err != nil {
		t.Fatalf("DecodeConfig thumb256: %v", err)
	}
	if tCfg.Width != 256 || tCfg.Height != 64 {
		t.Fatalf("thumb256 dims = %dx%d, want 256x64", tCfg.Width, tCfg.Height)
	}

	metaFile, _, _, err := casStore.OpenDerived(opaqueBlob.SHA256, "analysis.v1.json")
	if err != nil {
		t.Fatalf("OpenDerived analysis.v1.json: %v", err)
	}
	defer metaFile.Close()
	metaRaw, _ := io.ReadAll(metaFile)
	var decoded analyze.Result
	if err := json.Unmarshal(metaRaw, &decoded); err != nil {
		t.Fatalf("unmarshal analysis.v1.json: %v", err)
	}
	if decoded.AnalysisVersion != analyze.AnalysisVersion || decoded.SHA256 != opaqueBlob.SHA256 {
		t.Fatalf("unexpected analysis.v1.json: %+v", decoded)
	}

	// Now test an RGBA transparent image -> derived variants must be PNG!
	alphaImg := image.NewNRGBA(image.Rect(0, 0, 512, 512))
	for y := 128; y < 384; y++ {
		for x := 128; x < 384; x++ {
			alphaImg.SetNRGBA(x, y, color.NRGBA{R: 20, G: 180, B: 210, A: 255})
		}
	}
	var alphaBuf bytes.Buffer
	if err := png.Encode(&alphaBuf, alphaImg); err != nil {
		t.Fatalf("png.Encode alpha: %v", err)
	}
	alphaBlob, err := casStore.Put(bytes.NewReader(alphaBuf.Bytes()))
	if err != nil {
		t.Fatalf("cas.Put alpha: %v", err)
	}
	resAlpha, err := analyze.AnalyzeAndPersist(casStore, alphaBlob)
	if err != nil {
		t.Fatalf("AnalyzeAndPersist alpha: %v", err)
	}
	if !resAlpha.HasAlpha || resAlpha.ThumbExt != "png" || resAlpha.PreviewExt != "png" {
		t.Fatalf("expected alpha png variants, got %+v", resAlpha)
	}
	aThumb, aMIME, _, err := casStore.OpenDerived(alphaBlob.SHA256, "thumb256")
	if err != nil {
		t.Fatalf("OpenDerived alpha thumb256: %v", err)
	}
	defer aThumb.Close()
	if aMIME != "image/png" {
		t.Fatalf("alpha thumb256 MIME = %q, want image/png", aMIME)
	}
}
