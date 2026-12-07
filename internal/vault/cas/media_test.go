package cas_test

import (
	"bytes"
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
	if _, e := s.PutMedia(bytes.NewReader([]byte{0, 1, 0, 3}), "bait.html"); e == nil {
		t.Fatal("binary accepted as HTML")
	}
}
