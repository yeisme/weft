package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"mime/multipart"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/preview"
	"github.com/yeisme/weft/pkg/apitypes"
)

type clientMaker struct{}

func (clientMaker) Make(context.Context, preview.Source) (preview.Result, error) {
	return preview.Result{Client: true, Facts: domain.BlobFacts{Pages: 2}}, nil
}

type testOpener struct{ path string }

func (o *testOpener) Open(path string) error { o.path = path; return nil }
func TestPreviewAPI(t *testing.T) {
	t.Setenv("DISPLAY", "test")
	ctx := context.Background()
	svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir(), Maker: clientMaker{}})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	opener := &testOpener{}
	s := Server{vaultSvc: svc, opener: opener}
	add := func(name, data string) domain.Asset {
		a, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: name, Reader: strings.NewReader(data)})
		if err != nil {
			t.Fatal(err)
		}
		if err = svc.WaitIdle(ctx); err != nil {
			t.Fatal(err)
		}
		a, err = svc.GetAsset(ctx, a.ID)
		if err != nil {
			t.Fatal(err)
		}
		return a
	}
	a := add("letter.docx", "MZ\x00")
	r := httptest.NewRequest("GET", "/", nil)
	r.SetPathValue("id", a.ID)
	w := httptest.NewRecorder()
	s.handleAssetContent(w, r)
	if w.Header().Get("Content-Type") != "application/octet-stream" || !strings.Contains(w.Header().Get("Content-Disposition"), "letter.docx") || w.Header().Get("Content-Security-Policy") != "sandbox; default-src 'none'" {
		t.Fatal(w.Header())
	}
	w = httptest.NewRecorder()
	r.URL.RawQuery = "variant=thumb256"
	s.handleAssetContent(w, r)
	if w.Code != 404 || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal(w.Code)
	}
	w = httptest.NewRecorder()
	s.pendingPreviews(w, r)
	if !strings.Contains(w.Body.String(), a.ID) {
		t.Fatal(w.Body.String())
	}
	w = httptest.NewRecorder()
	r.RemoteAddr = "127.0.0.1:441"
	s.openAsset(w, r, a)
	if w.Code != 403 {
		t.Fatal(w.Code)
	}
	film := add("movie.mp4", "\x00\x00\x00\x10ftypisom0000")
	font := add("font.woff2", "wOF2\x00")
	a = add("poster.psd", "8BPS\x00")
	w = httptest.NewRecorder()
	r.URL.RawQuery = "for=video,woff2&limit=2"
	s.pendingPreviews(w, r)
	if got := w.Body.String(); !strings.Contains(got, film.ID) || !strings.Contains(got, font.ID) || strings.Contains(got, a.ID) {
		t.Fatal(got)
	}
	for _, h := range []string{"Forwarded", "X-Forwarded-For", "X-Real-IP"} {
		w = httptest.NewRecorder()
		r.Header.Set(h, "127.0.0.1")
		s.openAsset(w, r, a)
		if w.Code != 403 || opener.path != "" {
			t.Fatal(h, w.Code)
		}
		r.Header.Del(h)
	}
	w = httptest.NewRecorder()
	s.openAsset(w, r, a)
	if w.Code != 200 || filepath.Base(opener.path) != "poster.psd" {
		t.Fatal(w.Body.String())
	}
	info, err := os.Stat(opener.path)
	if err != nil || info.Mode().Perm()&0222 != 0 {
		t.Fatal(info, err)
	}
	for _, want := range []int{200, 409} {
		var data bytes.Buffer
		m := multipart.NewWriter(&data)
		p, _ := m.CreateFormFile("image", "paint.png")
		if err = png.Encode(p, image.NewNRGBA(image.Rect(0, 0, 24, 32))); err != nil {
			t.Fatal(err)
		}
		m.WriteField("facts", `{"width":35,"pages":3,"glyphs":57,"camera":"bad"}`)
		m.Close()
		r = httptest.NewRequest("PUT", "/", &data)
		r.Header.Set("Content-Type", m.FormDataContentType())
		r.SetPathValue("id", a.ID)
		w = httptest.NewRecorder()
		s.putPreview(w, r)
		if w.Code != want {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	a, err = svc.GetAsset(ctx, a.ID)
	if err != nil || a.Blob.Facts.Pages != 2 || a.Blob.Facts.Camera != "" || a.Blob.Facts.Glyphs != 57 || s.assetDTO(a).Blob.PreviewWidth != 24 || s.assetDTO(a).Blob.PreviewHeight != 32 || a.Blob.Width != 35 || !strings.Contains(s.assetDTO(a).DisplayURL, "variant=display&v=") {
		t.Fatal(a.Blob, err)
	}
}

func TestFormatSampleUploads(t *testing.T) {
	dir := os.Getenv("WEFT_TEST_SAMPLES")
	if dir == "" {
		t.Skip()
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, off := range []bool{false, true} {
		ctx := context.Background()
		cfg := ingest.Config{VaultDir: t.TempDir()}
		if off {
			cfg.Maker = preview.New(preview.Options{NoTools: true, TempDir: filepath.Join(cfg.VaultDir, "tmp")})
		}
		svc, err := ingest.NewService(ctx, cfg)
		if err != nil {
			t.Fatal(err)
		}
		srv := &Server{vaultSvc: svc}
		ids := map[string]string{}
		for _, e := range entries {
			var body bytes.Buffer
			form := multipart.NewWriter(&body)
			part, err := form.CreateFormFile("file", e.Name())
			if err != nil {
				t.Fatal(err)
			}
			f, err := os.Open(filepath.Join(dir, e.Name()))
			if err != nil {
				t.Fatal(err)
			}
			_, err = io.Copy(part, f)
			f.Close()
			if err != nil {
				t.Fatal(err)
			}
			form.Close()
			req := httptest.NewRequest("POST", "/api/v1/vault/assets:ingest", &body)
			req.Header.Set("Content-Type", form.FormDataContentType())
			w := httptest.NewRecorder()
			srv.handleIngestAsset(w, req)
			var res apitypes.IngestAssetResponse
			if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &res) != nil || res.Asset.ID == "" {
				t.Errorf("%s: %s", e.Name(), w.Body)
				continue
			}
			ids[e.Name()] = res.Asset.ID
		}
		if err := svc.WaitIdle(ctx); err != nil {
			t.Fatal(err)
		}
		pictures := 0
		for name, id := range ids {
			a, err := svc.GetAsset(ctx, id)
			if err != nil {
				t.Fatal(err)
			}
			b := a.Blob
			plain := strings.HasPrefix(b.MIME, "text/") || b.MIME == "application/json" || b.MediaKind == "audio"
			if b.Format == "" || b.Preview == "pending" || b.Preview == "none" && (b.PreviewNote == "") != plain {
				t.Errorf("%s %+v", name, b)
			}
			if b.Preview == "ready" {
				if b.PreviewWidth <= 0 || b.PreviewHeight <= 0 {
					t.Errorf("%s has a picture without dimensions", name)
				}
				pictures++
			}
			for _, variant := range []string{"thumb256", "preview1024"} {
				r, meta, err := svc.OpenContent(ctx, id, variant)
				if err != nil {
					if b.Preview == "ready" {
						t.Error(name, err)
					}
					continue
				}
				r.Close()
				if !strings.HasPrefix(meta.MIME, "image/") || meta.Variant == "original" && b.Format != "svg" {
					t.Errorf("%s %+v", name, meta)
				}
			}
		}
		t.Logf("tools off=%t, uploaded %d, pictures %d", off, len(ids), pictures)
		svc.Close()
	}
}

func TestFilmDisplayURL(t *testing.T) {
	for _, id := range []string{"mp4", "mov", "avi"} {
		dto := toAssetDTO(domain.Asset{ID: "film", Blob: &domain.BlobMeta{Format: id, MediaKind: "video", Preview: domain.PreviewReady}})
		want := dto.ContentURL
		if id == "avi" {
			want = ""
		}
		if dto.DisplayURL != want || dto.PreviewURL == "" {
			t.Error(id, dto)
		}
	}
}
