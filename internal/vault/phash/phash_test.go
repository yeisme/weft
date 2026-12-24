package phash

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
)

func makePatternImage(w, h int, kind string) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			fx := float64(x) / float64(w)
			fy := float64(y) / float64(h)
			var v float64
			switch kind {
			case "portrait_gradient":
				// Rich asymmetric studio portrait composition (backdrop, head, shoulders, key/rim lighting).
				v = 35 + 40*fx + 20*fy
				// Off-center window light band.
				if fx > 0.68 && fy < 0.72 {
					v += 75 * (1 - math.Abs(fy-0.35))
				}
				// Head ellipse.
				dx, dy := (fx-0.46)/0.18, (fy-0.36)/0.22
				if dx*dx+dy*dy < 1.0 {
					v = 175 - 55*dx + 25*math.Sin(fx*17)*math.Cos(fy*13)
				}
				// Asymmetric hair mass.
				hx, hy := (fx-0.42)/0.21, (fy-0.24)/0.14
				if hx*hx+hy*hy < 1.0 && fy < 0.34 {
					v = 45 + 15*fx
				}
				// Shoulders & dark collar.
				if fy > 0.58 && fx > 0.18 && fx < 0.76 {
					v = 65 + 45*math.Sin((fx-0.18)*5)
				}
				// Accent prop in bottom-left.
				if fx > 0.08 && fx < 0.24 && fy > 0.65 && fy < 0.90 {
					v = 215
				}
			case "portrait_gradient_bright":
				// Same scene with uniform brightness shift (+16).
				v = 35 + 40*fx + 20*fy
				if fx > 0.68 && fy < 0.72 {
					v += 75 * (1 - math.Abs(fy-0.35))
				}
				dx, dy := (fx-0.46)/0.18, (fy-0.36)/0.22
				if dx*dx+dy*dy < 1.0 {
					v = 175 - 55*dx + 25*math.Sin(fx*17)*math.Cos(fy*13)
				}
				hx, hy := (fx-0.42)/0.21, (fy-0.24)/0.14
				if hx*hx+hy*hy < 1.0 && fy < 0.34 {
					v = 45 + 15*fx
				}
				if fy > 0.58 && fx > 0.18 && fx < 0.76 {
					v = 65 + 45*math.Sin((fx-0.18)*5)
				}
				if fx > 0.08 && fx < 0.24 && fy > 0.65 && fy < 0.90 {
					v = 215
				}
				v += 16
			case "diagonal_stripes":
				if int((fx+fy)*10)%2 == 0 {
					v = 240
				} else {
					v = 20
				}
			case "quadrants":
				if (fx < 0.5) != (fy < 0.5) {
					v = 230
				} else {
					v = 25
				}
			default:
				v = 128
			}
			if v < 0 {
				v = 0
			}
			if v > 255 {
				v = 255
			}
			u := uint8(v)
			img.SetNRGBA(x, y, color.NRGBA{R: u, G: u, B: u, A: 255})
		}
	}
	return img
}

func encodePNG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

func encodeJPEG(t *testing.T, img image.Image, q int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: q}); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	return buf.Bytes()
}

func TestComputeDCT64AndNearDuplicateSearch(t *testing.T) {
	orig := makePatternImage(256, 256, "portrait_gradient")
	resized := makePatternImage(128, 128, "portrait_gradient")
	brighter := makePatternImage(256, 256, "portrait_gradient_bright")
	stripes := makePatternImage(256, 256, "diagonal_stripes")
	quads := makePatternImage(256, 256, "quadrants")

	// Decode JPEG re-encoded version of orig.
	jpgBytes := encodeJPEG(t, orig, 82)
	jpgImg, _, err := image.Decode(bytes.NewReader(jpgBytes))
	if err != nil {
		t.Fatalf("decode jpeg: %v", err)
	}

	hOrig := ComputeDCT64(orig)
	hResized := ComputeDCT64(resized)
	hBright := ComputeDCT64(brighter)
	hJPEG := ComputeDCT64(jpgImg)
	hStripes := ComputeDCT64(stripes)
	hQuads := ComputeDCT64(quads)

	if hOrig == 0 {
		t.Fatal("expected non-zero perceptual hash for structured image")
	}
	if d := HammingDistance(hOrig, hJPEG); d > 4 {
		t.Errorf("expected JPEG re-encode distance <= 4, got %d", d)
	}
	if d := HammingDistance(hOrig, hResized); d > 4 {
		t.Errorf("expected resized image distance <= 4, got %d", d)
	}
	if d := HammingDistance(hOrig, hBright); d > DefaultMaxDistance {
		t.Errorf("expected brightness-shifted image distance <= %d, got %d", DefaultMaxDistance, d)
	}
	if d := HammingDistance(hOrig, hStripes); d <= DefaultMaxDistance {
		t.Errorf("expected unrelated stripes image distance > %d, got %d", DefaultMaxDistance, d)
	}
	if d := HammingDistance(hOrig, hQuads); d <= DefaultMaxDistance {
		t.Errorf("expected unrelated quadrants image distance > %d, got %d", DefaultMaxDistance, d)
	}

	// Persist in Vault SQLite and verify FindNearDuplicates.
	ctx := context.Background()
	svc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: filepath.Join(t.TempDir(), "vault"),
		Workers:  1,
	})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	defer svc.Close()

	aOrig, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader: bytes.NewReader(encodePNG(t, orig)),
		Title:  "Portrait PNG",
	})
	if err != nil {
		t.Fatalf("ingest orig: %v", err)
	}
	aJPEG, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader: bytes.NewReader(jpgBytes),
		Title:  "Portrait JPEG",
	})
	if err != nil {
		t.Fatalf("ingest jpeg: %v", err)
	}
	aStripes, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader: bytes.NewReader(encodePNG(t, stripes)),
		Title:  "Diagonal Stripes",
	})
	if err != nil {
		t.Fatalf("ingest stripes: %v", err)
	}

	if _, err := ComputeAndPersist(ctx, svc.CAS(), svc.Store(), aOrig.BlobSHA256); err != nil {
		t.Fatalf("ComputeAndPersist orig: %v", err)
	}
	if _, err := ComputeAndPersist(ctx, svc.CAS(), svc.Store(), aJPEG.BlobSHA256); err != nil {
		t.Fatalf("ComputeAndPersist jpeg: %v", err)
	}
	if _, err := ComputeAndPersist(ctx, svc.CAS(), svc.Store(), aStripes.BlobSHA256); err != nil {
		t.Fatalf("ComputeAndPersist stripes: %v", err)
	}

	// Verify blobs.phash was persisted and reloads via GetBlob.
	reloadedBlob, err := svc.Store().GetBlob(ctx, aOrig.BlobSHA256)
	if err != nil {
		t.Fatalf("GetBlob: %v", err)
	}
	if reloadedBlob.PHash == nil || *reloadedBlob.PHash != hOrig {
		t.Fatalf("expected persisted phash %d, got %v", hOrig, reloadedBlob.PHash)
	}

	dups, err := FindNearDuplicates(ctx, svc.Store(), hOrig, DefaultMaxDistance, aOrig.ID)
	if err != nil {
		t.Fatalf("FindNearDuplicates: %v", err)
	}
	if len(dups) != 1 || dups[0].AssetID != aJPEG.ID {
		t.Fatalf("expected only JPEG near-duplicate (%s), got %+v", aJPEG.ID, dups)
	}
}

func TestIsSensitivePathDenylist(t *testing.T) {
	sensitive := []string{
		"/Users/alice/.ssh/id_rsa",
		"/Users/alice/.ssh/id_ed25519",
		"/work/.env",
		"/work/.env.local",
		"/work/certs/server.pem",
		"/work/certs/private.key",
		"/Users/alice/.gnupg/secring.gpg",
		"/Users/alice/.aws/credentials",
		"/Users/alice/.kube/config",
		"/Users/alice/Library/Keychains/login.keychain-db",
		"sub/id_rsa",
		"sub/id_ed25519",
	}
	for _, p := range sensitive {
		if !IsSensitivePath(p) {
			t.Errorf("expected IsSensitivePath(%q) == true", p)
		}
	}

	safe := []string{
		"/work/renders/hero_01.png",
		"/work/studio/env_shell.webp",
		"/work/assets/keyframe_04.jpg",
	}
	for _, p := range safe {
		if IsSensitivePath(p) {
			t.Errorf("expected IsSensitivePath(%q) == false", p)
		}
	}
}

func TestWatchFolderAllowlistSymlinkEscapeAndCASDedupe(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()
	allowedDir := filepath.Join(tmp, "dropzone")
	outsideDir := filepath.Join(tmp, "outside")
	if err := os.MkdirAll(filepath.Join(allowedDir, ".ssh"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(outsideDir, 0o755); err != nil {
		t.Fatal(err)
	}

	validPNG := encodePNG(t, makePatternImage(64, 64, "portrait_gradient"))
	outsidePNG := encodePNG(t, makePatternImage(64, 64, "diagonal_stripes"))

	// 1. Valid media file + exact byte duplicate inside allowedDir.
	if err := os.WriteFile(filepath.Join(allowedDir, "shot_a.png"), validPNG, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(allowedDir, "shot_a_copy.png"), validPNG, 0o600); err != nil {
		t.Fatal(err)
	}
	// 2. Non-media extension (skipped).
	if err := os.WriteFile(filepath.Join(allowedDir, "notes.txt"), []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}
	// 3. Sensitive files (.env, .ssh/fake.png, secret.pem).
	if err := os.WriteFile(filepath.Join(allowedDir, ".env"), []byte("API_KEY=sk-123"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(allowedDir, "secret.pem"), []byte("-----BEGIN PRIVATE KEY-----"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(allowedDir, ".ssh", "inside_ssh.png"), outsidePNG, 0o600); err != nil {
		t.Fatal(err)
	}
	// 4. Symlink escaping outside allowlisted root!
	outsideFile := filepath.Join(outsideDir, "escaped.png")
	if err := os.WriteFile(outsideFile, outsidePNG, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outsideFile, filepath.Join(allowedDir, "escape_link.png")); err != nil {
		t.Fatal(err)
	}

	svc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: filepath.Join(tmp, "vault"),
		Workers:  1,
	})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	defer svc.Close()

	wf, err := NewWatchFolder(svc, WatchConfig{
		AllowedDirs:  []string{allowedDir},
		ComputePHash: true,
		DefaultStage: domain.StageSpark,
	})
	if err != nil {
		t.Fatalf("NewWatchFolder: %v", err)
	}

	rep, err := wf.ScanOnce(ctx)
	if err != nil {
		t.Fatalf("ScanOnce: %v", err)
	}
	if rep.Ingested != 2 || rep.Deduplicated != 1 {
		t.Fatalf("expected 2 ingested + 1 CAS deduplicated, got %+v", rep)
	}
	if rep.Rejected < 3 {
		t.Fatalf("expected >=3 rejected entries (.env, secret.pem, .ssh/, escape_link.png), got %+v", rep)
	}

	// Check both files and the image hash.
	page, err := svc.ListAssets(ctx, kernel.ListAssetsQuery{
		IncludeRestricted:  true,
		IncludeUserPrivate: true,
	})
	if err != nil {
		t.Fatalf("ListAssets: %v", err)
	}
	if page.Total != 2 {
		t.Fatalf("expected exactly 2 assets in vault, got %d", page.Total)
	}
	asset := page.Items[0]
	if asset.OriginalName == "notes.txt" {
		asset = page.Items[1]
	} else if page.Items[1].OriginalName != "notes.txt" {
		t.Fatal("missing text file")
	}
	if asset.SourceLabel != "watch_folder" {
		t.Fatalf("expected sanitized source_label 'watch_folder', got %q", asset.SourceLabel)
	}
	if asset.Blob == nil || asset.Blob.PHash == nil || *asset.Blob.PHash == 0 {
		t.Fatalf("expected watch folder to persist non-zero phash, got %+v", asset.Blob)
	}
}
