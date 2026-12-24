package preview

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/vault/format"
)

func TestMediaSamples(t *testing.T) {
	dir := os.Getenv("WEFT_TEST_SAMPLES")
	if dir == "" {
		t.Skip("set WEFT_TEST_SAMPLES to a sample folder")
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	m := New(Options{})
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		path := filepath.Join(dir, name)
		info, err := entry.Info()
		if err != nil {
			t.Fatal(err)
		}
		file, err := os.Open(path)
		if err != nil {
			t.Fatal(err)
		}
		f := format.Detect(file, info.Size(), name)
		file.Close()
		switch f.Family {
		case format.Photo, format.Raw, format.Vector, format.Design, format.Audio, format.Video:
		default:
			continue
		}
		out, err := m.Make(context.Background(), Source{Path: path, Name: name, Format: f, Size: info.Size()})
		if err != nil {
			t.Errorf("%s: %v", name, err)
			continue
		}
		facts, err := json.Marshal(out.Facts)
		if err != nil {
			t.Fatal(err)
		}
		w, h := 0, 0
		if out.Image != nil {
			w, h = out.Image.Bounds().Dx(), out.Image.Bounds().Dy()
			if max(w, h) > DisplayMax {
				t.Errorf("%s too large", name)
			}
			testSamplePicture(t, name, out)
		}
		t.Logf("%s | %s | %s | %dx%d (%dx%d) | %d ms | %s | %s | client=%t play=%d", name, f.ID, out.By, out.Width, out.Height, w, h, out.DurationMS, facts, out.Note, out.Client, len(out.Files[FilePlay]))
	}
}
