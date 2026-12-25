package webpage_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"image/png"
	"math/rand/v2"
	"os"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/webpage"
)

func pngOf(w, h int, paint func(x, y int) color.Color) string {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	if paint == nil {
		draw.Draw(img, img.Bounds(), image.NewUniform(color.RGBA{20, 120, 200, 255}), image.Point{}, draw.Src)
	} else {
		for x := range w {
			for y := range h {
				img.Set(x, y, paint(x, y))
			}
		}
	}
	var b bytes.Buffer
	_ = png.Encode(&b, img)
	return b.String()
}

// noise does not compress, so its picture stays large.
func noise(w, h int) string {
	random := rand.New(rand.NewPCG(3, 4))
	return pngOf(w, h, func(int, int) color.Color {
		return color.RGBA{byte(random.IntN(256)), byte(random.IntN(256)), byte(random.IntN(256)), 255}
	})
}

// claims is a PNG that says it has this many pixels and holds none.
func claims(w, h int) string {
	header := make([]byte, 13)
	binary.BigEndian.PutUint32(header, uint32(w))
	binary.BigEndian.PutUint32(header[4:], uint32(h))
	header[8], header[9] = 8, 2
	chunk := append([]byte("IHDR"), header...)
	out := append([]byte("\x89PNG\r\n\x1a\n"), 0, 0, 0, 13)
	out = append(out, chunk...)
	return string(binary.BigEndian.AppendUint32(out, crc32.ChecksumIEEE(chunk)))
}

func TestCover(t *testing.T) {
	webp, err := os.ReadFile("testdata/cover.webp")
	if err != nil {
		t.Fatal(err)
	}
	var photo bytes.Buffer
	if err := jpeg.Encode(&photo, image.NewGray(image.Rect(0, 0, 900, 1800)), nil); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name, kind, body string
		status           int
		width, height    int // 0 for no picture
		tooLarge         bool
	}{
		{name: "as it is", body: pngOf(640, 400, nil), width: 640, height: 400},
		{name: "scaled down", body: pngOf(3200, 2000, nil), width: 1600, height: 1000},
		{name: "tall", body: photo.String(), width: 800, height: 1600},
		{name: "WebP, whatever the server calls it", kind: "text/plain", body: string(webp), width: 320, height: 200},
		{name: "more than 40 million pixels", body: claims(8000, 6000), tooLarge: true},
		{name: "a dot", body: pngOf(16, 16, nil)},
		{name: "a page instead", kind: "text/html", body: "<html>not found</html>"},
		{name: "not there", status: 404, body: pngOf(640, 400, nil)},
		{name: "more than 8 MiB", body: pngOf(640, 400, nil) + strings.Repeat("x", 9<<20)},
		{name: "cut off", body: pngOf(640, 400, nil)[:100]},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newWeb(t)
			status, kind := c.status, c.kind
			if status == 0 {
				status = 200
			}
			if kind == "" {
				kind = "image/png"
			}
			w.status("img.test/c", status, kind, c.body)
			img, err := w.reader().Cover(context.Background(), webpage.Page{CoverURL: "http://img.test/c"})
			if c.tooLarge {
				api, ok := domain.AsAPIError(err)
				if !ok || api.Code != domain.ErrPayloadTooLarge || img != nil {
					t.Fatalf("%v, %v", img, err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if c.width == 0 {
				if img != nil {
					t.Fatalf("a picture out of nothing: %v", img.Bounds())
				}
				return
			}
			if b := img.Bounds(); b.Dx() != c.width || b.Dy() != c.height {
				t.Fatalf("%v, want %dx%d", b, c.width, c.height)
			}
		})
	}
	if img, err := newWeb(t).reader().Cover(context.Background(), webpage.Page{}); img != nil || err != nil {
		t.Fatalf("a page without a cover: %v %v", img, err)
	}
}

func TestIcon(t *testing.T) {
	small := pngOf(32, 32, nil)
	large := noise(256, 256)
	entry := func(data string) string { // an .ico file holding one PNG
		head := []byte{0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 32, 0}
		head = binary.LittleEndian.AppendUint32(head, uint32(len(data)))
		return string(binary.LittleEndian.AppendUint32(head, 22)) + data
	}
	cases := []struct{ name, kind, body, prefix string }{
		{"a PNG", "image/png", small, "data:image/png;base64,"},
		{"called the wrong thing", "application/octet-stream", small, "data:image/png;base64,"},
		{"a vector", "image/svg+xml", `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>`, "data:image/svg+xml;base64,"},
		{"a large one, made small", "image/png", large, "data:image/png;base64,"},
		{"a small icon file", "image/x-icon", "\x00\x00\x01\x00\x01\x00" + strings.Repeat("\x01", 100), "data:image/x-icon;base64,"},
		{"a large icon file", "image/x-icon", entry(large), "data:image/png;base64,"},
		{"an error page", "text/html", "<html><body>Not here</body></html>", ""},
		{"an error page said to be a picture", "image/png", "<!doctype html><title>404</title>", ""},
		{"words", "text/plain", "no icon", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newWeb(t)
			w.serve("img.test/i", c.kind, c.body)
			got := w.reader().Icon(context.Background(), webpage.Page{IconURL: "http://img.test/i"})
			if c.prefix == "" {
				if got != "" {
					t.Fatalf("got %.60q", got)
				}
				return
			}
			if !strings.HasPrefix(got, c.prefix) || len(got) > 12<<10 {
				t.Fatalf("%d bytes, %.60q", len(got), got)
			}
			data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(got, c.prefix))
			if err != nil {
				t.Fatal(err)
			}
			if c.prefix == "data:image/png;base64," {
				if img, err := png.Decode(bytes.NewReader(data)); err != nil || img.Bounds().Dx() > 64 {
					t.Fatalf("not a small PNG: %v", err)
				}
			}
		})
	}
}
