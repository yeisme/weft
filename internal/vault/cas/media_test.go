package cas_test

import (
	"bytes"
	"image"
	"image/png"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/vault/cas"
)

func TestM7MediaClassification(t *testing.T) {
	s, e := cas.New(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	tests := []struct{ file, data, mime, kind string }{
		{"board.html", "<!doctype html><button>Next</button>", "text/html", "interactive"},
		{"plan.md", "# Shot list\n", "text/markdown", "document"}, {"notes.txt", "Notes", "text/plain", "document"}, {"vars.json", "{\"lighting\":\"rain\"}", "application/json", "document"},
		{"scene.svg", "<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml", "image"},
		{"scene.pdf", "%PDF-1.7\n", "application/pdf", "document"}, {"cue.mp3", "ID3\x04\x00", "audio/mpeg", "audio"}, {"cue.ogg", "OggS\x00", "audio/ogg", "audio"},
		{"cue.wav", "RIFF\x00\x00\x00\x00WAVEfmt ", "audio/wav", "audio"},
		{"clip.mp4", "\x00\x00\x00\x18ftypisom", "video/mp4", "video"}, {"cue.m4a", "\x00\x00\x00\x18ftypM4A ", "audio/mp4", "audio"},
		{"clip.webm", "\x1a\x45\xdf\xa3webmV", "video/webm", "video"}, {"cue.weba", "\x1a\x45\xdf\xa3webmA", "audio/webm", "audio"}}
	for _, tt := range tests {
		t.Run(tt.file, func(t *testing.T) {
			v, e := s.PutMedia(bytes.NewBufferString(tt.data), tt.file)
			if e != nil || v.MIME != tt.mime || v.MediaKind != tt.kind {
				t.Fatalf("%+v %v", v, e)
			}
			if _, e := s.Put(bytes.NewBufferString(tt.data)); e == nil {
				t.Fatal("legacy Put accepted non-raster media")
			}
		})
	}
	if b, e := s.PutMedia(bytes.NewReader([]byte{0, 1, 0, 3}), "bait.html"); e != nil || b.Format != "other" || b.MIME != "application/octet-stream" {
		t.Fatal("binary accepted as HTML")
	}
}

func TestPutMediaEnforcesBytesButLeavesPixelsForPreview(t *testing.T) {
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewNRGBA(image.Rect(0, 0, 32, 32))); err != nil {
		t.Fatal(err)
	}
	s, err := cas.NewWithLimits(t.TempDir(), int64(buf.Len()), 1)
	if err != nil {
		t.Fatal(err)
	}
	data := buf.Bytes()
	if _, err := s.Put(bytes.NewReader(data)); err == nil {
		t.Fatal("strict upload accepted too many pixels")
	}
	b, err := s.PutMedia(bytes.NewReader(data), "photo.jpg")
	if err != nil || b.Format != "png" || b.Width != 32 || b.Height != 32 {
		t.Fatal(b, err)
	}
	for _, input := range [][]byte{nil, append(data, 0)} {
		if _, err := s.PutMedia(bytes.NewReader(input), "test"); err == nil {
			t.Fatal("invalid size", len(input))
		}
	}
}

func TestPictureExtensionReplacement(t *testing.T) {
	s, err := cas.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	sha := strings.Repeat("a", 64)
	dir, _ := s.DerivedDir(sha)
	for _, v := range []string{"thumb256", "preview1024", "display"} {
		for _, ext := range []string{"png", "jpg", "png"} {
			if err := s.WriteDerivedAtomic(sha, v+"."+ext, []byte(ext)); err != nil {
				t.Fatal(err)
			}
			matches, _ := filepath.Glob(filepath.Join(dir, v+".*"))
			if len(matches) != 1 || !strings.HasSuffix(matches[0], "."+ext) {
				t.Fatal(matches)
			}
		}
	}
}
