package preview

import (
	"bytes"
	"context"
	"encoding/json"
	"image/png"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/vault/format"
)

// testSamplePicture keeps what was drawn in the folder WEFT_TEST_OUT, to be looked at.
func testSamplePicture(t *testing.T, name string, out Result) {
	t.Helper()
	dir := os.Getenv("WEFT_TEST_OUT")
	if dir == "" {
		return
	}
	var b bytes.Buffer
	if e := png.Encode(&b, out.Image); e != nil {
		t.Error(name, e)
	}
	files := map[string][]byte{"png": b.Bytes()}
	for file, data := range out.Files {
		files[file] = data
	}
	for file, data := range files {
		if e := os.WriteFile(filepath.Join(dir, name+"."+file), data, 0o644); e != nil {
			t.Error(name, e)
		}
	}
}

func TestDocumentSamples(t *testing.T) {
	root := os.Getenv("WEFT_TEST_SAMPLES")
	if root == "" {
		t.Skip("set WEFT_TEST_SAMPLES")
	}
	entries, e := os.ReadDir(root)
	if e != nil {
		t.Fatal(e)
	}
	m := New(Options{})
	for _, entry := range entries {
		name := entry.Name()
		f, _ := format.ForName(name)
		if entry.IsDir() || documentPlans[f.ID] == nil {
			continue
		}
		stat, e := entry.Info()
		if e != nil {
			t.Fatal(e)
		}
		out, e := m.Make(context.Background(), Source{Path: filepath.Join(root, name), Name: name, Size: stat.Size(), Format: f})
		if e != nil {
			t.Error(e)
			continue
		}
		w, h := 0, 0
		if out.Image != nil {
			w, h = out.Image.Bounds().Dx(), out.Image.Bounds().Dy()
			testSamplePicture(t, name, out)
		}
		facts, _ := json.Marshal(out.Facts)
		t.Logf("%s | %s | %s | %dx%d | %s | %d | %s", name, f.ID, out.By, w, h, facts, len(out.Text), out.Note)
	}
}
