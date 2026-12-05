package cas_test

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
)

func makeTestPNG(t *testing.T, w, h int, c color.NRGBA) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetNRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}

// buildSyntheticPNGBomb crafts a tiny (~67 bytes) valid PNG header declaring
// arbitrary width x height so image.DecodeConfig rejects >120 MP without ever
// allocating pixel buffers.
func buildSyntheticPNGBomb(width, height uint32) []byte {
	var buf bytes.Buffer
	// PNG signature
	buf.Write([]byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'})

	// IHDR chunk (13 bytes payload)
	var ihdr [13]byte
	binary.BigEndian.PutUint32(ihdr[0:4], width)
	binary.BigEndian.PutUint32(ihdr[4:8], height)
	ihdr[8] = 8 // bit depth
	ihdr[9] = 6 // RGBA
	writePNGChunk(&buf, "IHDR", ihdr[:])
	writePNGChunk(&buf, "IEND", nil)
	return buf.Bytes()
}

func writePNGChunk(w *bytes.Buffer, typ string, data []byte) {
	var lenBuf [4]byte
	binary.BigEndian.PutUint32(lenBuf[:], uint32(len(data)))
	w.Write(lenBuf[:])
	w.WriteString(typ)
	w.Write(data)
	crc := crc32.NewIEEE()
	_, _ = crc.Write([]byte(typ))
	_, _ = crc.Write(data)
	var crcBuf [4]byte
	binary.BigEndian.PutUint32(crcBuf[:], crc.Sum32())
	w.Write(crcBuf[:])
}

func TestIngestIdempotentSameSHA(t *testing.T) {
	store, err := cas.New(t.TempDir())
	if err != nil {
		t.Fatalf("cas.New: %v", err)
	}

	payload := makeTestPNG(t, 32, 24, color.NRGBA{R: 120, G: 200, B: 80, A: 255})
	wantSum := sha256.Sum256(payload)
	wantHex := hex.EncodeToString(wantSum[:])

	first, err := store.Put(bytes.NewReader(payload))
	if err != nil {
		t.Fatalf("first Put: %v", err)
	}
	if first.DedupeHit {
		t.Fatalf("first Put DedupeHit = true, want false")
	}
	if first.SHA256 != wantHex {
		t.Fatalf("first SHA256 = %q, want %q", first.SHA256, wantHex)
	}
	if first.Size != int64(len(payload)) || first.MIME != "image/png" || first.Width != 32 || first.Height != 24 {
		t.Fatalf("unexpected first BlobInfo: %+v", first)
	}

	objPath, err := store.ObjectPath(wantHex)
	if err != nil {
		t.Fatalf("ObjectPath: %v", err)
	}
	// Verify layout: objects/sha256/<ab>/<cd>/<64hex> (no extension, 0444).
	expectedSuffix := filepath.Join("objects", "sha256", wantHex[0:2], wantHex[2:4], wantHex)
	if !bytes.HasSuffix([]byte(objPath), []byte(expectedSuffix)) {
		t.Fatalf("ObjectPath = %q, want suffix %q", objPath, expectedSuffix)
	}
	fi, err := os.Stat(objPath)
	if err != nil {
		t.Fatalf("Stat object: %v", err)
	}
	if fi.Mode().Perm() != 0o444 {
		t.Fatalf("object perm = %o, want 0444", fi.Mode().Perm())
	}

	// Second put of exact same bytes must dedup cleanly and preserve the single blob.
	second, err := store.Put(bytes.NewReader(payload))
	if err != nil {
		t.Fatalf("second Put: %v", err)
	}
	if !second.DedupeHit {
		t.Fatalf("second Put DedupeHit = false, want true")
	}
	if second.SHA256 != first.SHA256 || second.Size != first.Size {
		t.Fatalf("second Put mismatch: %+v vs %+v", second, first)
	}

	// Verify tmp/ is clean (no leaked staging files).
	tmpEntries, err := os.ReadDir(filepath.Join(store.Root(), "tmp"))
	if err != nil {
		t.Fatalf("ReadDir tmp: %v", err)
	}
	if len(tmpEntries) != 0 {
		t.Fatalf("expected empty tmp/, got %d entries", len(tmpEntries))
	}

	// Verify content read back matches byte-for-byte.
	f, err := store.OpenObject(wantHex)
	if err != nil {
		t.Fatalf("OpenObject: %v", err)
	}
	defer f.Close()
	gotBytes, err := io.ReadAll(f)
	if err != nil {
		t.Fatalf("ReadAll: %v", err)
	}
	if !bytes.Equal(gotBytes, payload) {
		t.Fatal("stored blob bytes do not match input payload")
	}
}

func TestConcurrentIngestSingleBlob(t *testing.T) {
	store, err := cas.New(t.TempDir())
	if err != nil {
		t.Fatalf("cas.New: %v", err)
	}

	payload := makeTestPNG(t, 48, 48, color.NRGBA{R: 40, G: 90, B: 210, A: 180})
	const workers = 16

	var (
		wg      sync.WaitGroup
		mu      sync.Mutex
		results = make([]cas.BlobInfo, 0, workers)
		errs    []error
	)

	start := make(chan struct{})
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			info, putErr := store.Put(bytes.NewReader(payload))
			mu.Lock()
			if putErr != nil {
				errs = append(errs, putErr)
			} else {
				results = append(results, info)
			}
			mu.Unlock()
		}()
	}
	close(start)
	wg.Wait()

	if len(errs) > 0 {
		t.Fatalf("concurrent Put errors: %v", errs)
	}
	if len(results) != workers {
		t.Fatalf("got %d results, want %d", len(results), workers)
	}

	sha := results[0].SHA256
	freshCount := 0
	for _, r := range results {
		if r.SHA256 != sha {
			t.Fatalf("divergent SHA256: %q vs %q", r.SHA256, sha)
		}
		if !r.DedupeHit {
			freshCount++
		}
	}
	if freshCount != 1 {
		t.Fatalf("expected exactly 1 non-dedupe winner across concurrent puts, got %d", freshCount)
	}

	// Count actual files under objects/sha256: must be strictly 1 immutable blob.
	fileCount := 0
	err = filepath.WalkDir(filepath.Join(store.Root(), "objects", "sha256"), func(p string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !d.IsDir() {
			fileCount++
			info, statErr := d.Info()
			if statErr != nil {
				return statErr
			}
			if info.Mode().Perm() != 0o444 {
				t.Errorf("blob perm = %o, want 0444", info.Mode().Perm())
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("WalkDir objects: %v", err)
	}
	if fileCount != 1 {
		t.Fatalf("expected exactly 1 blob file on disk, found %d", fileCount)
	}
}

func TestDecompressionBombRejected(t *testing.T) {
	store, err := cas.New(t.TempDir())
	if err != nil {
		t.Fatalf("cas.New: %v", err)
	}

	// 1. 15000 x 15000 = 225 MP PNG bomb (> 120 MP cap) must fail BEFORE full decode.
	bomb := buildSyntheticPNGBomb(15000, 15000)
	_, err = store.Put(bytes.NewReader(bomb))
	if err == nil {
		t.Fatal("expected decompression bomb to be rejected")
	}
	apiErr, ok := domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrPayloadTooLarge {
		t.Fatalf("bomb error = %v, want PAYLOAD_TOO_LARGE", err)
	}

	// 2. Unsupported MIME (plain text / SVG / HTML) must fail with UNSUPPORTED_MEDIA.
	_, err = store.Put(bytes.NewReader([]byte(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`)))
	if err == nil {
		t.Fatal("expected SVG to be rejected as unsupported media")
	}
	apiErr, ok = domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrUnsupportedMedia {
		t.Fatalf("unsupported MIME error = %v, want UNSUPPORTED_MEDIA", err)
	}

	// 3. Oversized payload cap (configured small limit for fast unit verification) -> PAYLOAD_TOO_LARGE.
	smallStore, err := cas.NewWithLimits(t.TempDir(), 64, cas.DefaultMaxImagePixels)
	if err != nil {
		t.Fatalf("cas.NewWithLimits: %v", err)
	}
	pngData := makeTestPNG(t, 64, 64, color.NRGBA{R: 1, G: 2, B: 3, A: 255})
	_, err = smallStore.Put(bytes.NewReader(pngData))
	if err == nil {
		t.Fatal("expected oversized payload to be rejected")
	}
	apiErr, ok = domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrPayloadTooLarge {
		t.Fatalf("oversized error = %v, want PAYLOAD_TOO_LARGE", err)
	}

	// Verify nothing was persisted to objects/ and tmp/ is clean.
	objCount := 0
	_ = filepath.WalkDir(filepath.Join(store.Root(), "objects", "sha256"), func(_ string, d os.DirEntry, _ error) error {
		if d != nil && !d.IsDir() {
			objCount++
		}
		return nil
	})
	if objCount != 0 {
		t.Fatalf("rejected blobs should leave 0 files in objects/, found %d", objCount)
	}
	tmpEntries, _ := os.ReadDir(filepath.Join(store.Root(), "tmp"))
	if len(tmpEntries) != 0 {
		t.Fatalf("rejected blobs should leave 0 files in tmp/, found %d", len(tmpEntries))
	}
}

func TestSupportedImageFormatsPNGJPEGGIFWebP(t *testing.T) {
	store, err := cas.New(t.TempDir())
	if err != nil {
		t.Fatalf("cas.New: %v", err)
	}

	// JPEG
	img := image.NewNRGBA(image.Rect(0, 0, 16, 12))
	for y := 0; y < 12; y++ {
		for x := 0; x < 16; x++ {
			img.SetNRGBA(x, y, color.NRGBA{R: 180, G: 90, B: 40, A: 255})
		}
	}
	var jpgBuf bytes.Buffer
	if err := jpeg.Encode(&jpgBuf, img, &jpeg.Options{Quality: 85}); err != nil {
		t.Fatalf("jpeg.Encode: %v", err)
	}
	jpgInfo, err := store.Put(bytes.NewReader(jpgBuf.Bytes()))
	if err != nil || jpgInfo.MIME != "image/jpeg" || jpgInfo.Width != 16 || jpgInfo.Height != 12 {
		t.Fatalf("JPEG Put = (%+v, %v)", jpgInfo, err)
	}

	// GIF
	var gifBuf bytes.Buffer
	if err := gif.Encode(&gifBuf, img, nil); err != nil {
		t.Fatalf("gif.Encode: %v", err)
	}
	gifInfo, err := store.Put(bytes.NewReader(gifBuf.Bytes()))
	if err != nil || gifInfo.MIME != "image/gif" || gifInfo.Width != 16 || gifInfo.Height != 12 {
		t.Fatalf("GIF Put = (%+v, %v)", gifInfo, err)
	}

	// Minimal valid 1x1 lossless WebP (VP8L) verified via pure-Go golang.org/x/image/webp.
	webp1x1 := []byte{
		0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00,
		0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
		0x0d, 0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00,
		0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe,
		0x07, 0x00,
	}
	webpInfo, err := store.Put(bytes.NewReader(webp1x1))
	if err != nil || webpInfo.MIME != "image/webp" || webpInfo.Width != 1 || webpInfo.Height != 1 {
		t.Fatalf("WebP Put = (%+v, %v)", webpInfo, err)
	}
}
