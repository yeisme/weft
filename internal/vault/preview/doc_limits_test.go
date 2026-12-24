package preview

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/image/font/gofont/goregular"

	"github.com/yeisme/weft/internal/vault/format"
)

func TestDocumentDamaged(t *testing.T) {
	for id := range documentPlans {
		t.Run(id, func(t *testing.T) {
			d := []byte{0xff, 0xfe, 0x00}
			o := testDoc(t, id, d)
			if o.Image != nil || o.Note == "" || len(o.Files[FileTurntable]) != 0 {
				t.Fatal("unexpected image or missing note")
			}
		})
	}
}
func TestDocumentContainerLimits(t *testing.T) {
	deep := strings.Repeat("<p>", 200) + "not visible" + strings.Repeat("</p>", 200)
	for id, key := range map[string]string{"docx": "word/document.xml", "odt": "content.xml", "xlsx": "xl/worksheets/sheet1.xml", "ods": "content.xml", "pptx": "ppt/slides/slide1.xml", "odp": "content.xml", "epub": "book.opf", "key": "preview.jpg", "numbers": "preview.jpg", "zip": "huge"} {
		t.Run(id, func(t *testing.T) {
			path := writeZip(t, map[string][]byte{key: []byte(deep)})
			o := testDocPath(t, id, path)
			if strings.Contains(o.Text, "not visible") || o.Image != nil {
				t.Error(id, o.Text)
			}
		})
	}
	path := writeZip(t, map[string][]byte{"word/document.xml": make([]byte, 33<<20)})
	if o := testDocPath(t, "docx", path); o.Note != NoteTooLarge || o.Text != "" {
		t.Fatal(o.Note)
	}
	o := testDocZip(t, "ods", map[string]string{"content.xml": `<table><table-row number-rows-repeated="900000000"><table-cell number-columns-repeated="999999999"><p>bad</p></table-cell></table-row></table>`})
	if o.Text != "" || len(o.Facts.Grid) > 0 {
		t.Fatal("expanded invalid repetition")
	}
	var tarHeader [512]byte
	copy(tarHeader[124:], "77777777777")
	if o = testDoc(t, "tar", tarHeader[:]); o.Facts.Entries != 0 || o.Note != NoteDamaged {
		t.Error(o)
	}
}
func TestDocumentTextLimits(t *testing.T) {
	for _, id := range []string{"txt", "code", "md", "json"} {
		o := testDoc(t, id, bytes.Repeat([]byte("文"), MaxText/3+2))
		if len(o.Text) != MaxText/3*3 {
			t.Fatal(id, len(o.Text))
		}
	}
	for id, body := range map[string]string{"rtf": strings.Repeat("{", 200) + "hidden", "html": "<script>" + strings.Repeat("<p>hidden", 1000), "mhtml": "Content-Type: multipart/related; boundary=B\n\n--B\nContent-Type: text/html\n\n<style>hidden\n--B--", "csv": strings.Repeat(",", 20000), "tsv": strings.Repeat("\t", 20000)} {
		o := testDoc(t, id, []byte(body))
		if o.Text != "" {
			t.Errorf("%s exposed hidden content", id)
		}
	}
}
func TestDocumentGeometryLimits(t *testing.T) {
	for id, d := range map[string][]byte{
		"gltf": docTestGLTF(false, 1000000000), "glb": docTestGLTF(true, 1),
		"obj": []byte("v 0 0 0\nf 1 1 -9223372036854775808"),
		"ply": []byte("ply\nformat ascii 1.0\nelement vertex 2000000000\nproperty float x\nend_header\n"),
		"stl": bytes.Repeat([]byte{255}, 84), "blend": append([]byte("BLENDER-v300TEST"), bytes.Repeat([]byte{255}, 48)...),
	} {
		if o := testDoc(t, id, d); o.Image != nil || o.Facts.Triangles != 0 {
			t.Error(id, o.Facts)
		}
	}
	data := docTestGLTF(false, 0)
	i := bytes.Index(data, []byte("data:"))
	j := bytes.IndexByte(data[i:], '"')
	data = append(data[:i], append([]byte("neighbor.bin"), data[i+j:]...)...)
	o := testDoc(t, "gltf", data)
	if o.Note != NoteMissingParts || o.Image != nil {
		t.Fatal(o.Note)
	}
}
func TestDocumentFontLimits(t *testing.T) {
	for id, d := range map[string][]byte{"ttf": bytes.Clone(goregular.TTF), "otf": docTestCFF(t), "woff": docTestWOFF(), "ttc": docTestTTC()} {
		switch id {
		case "ttc":
			binary.BigEndian.PutUint32(d[8:], 0xffffffff)
		case "woff":
			binary.BigEndian.PutUint32(d[56:], 0xffffffff)
		default:
			binary.BigEndian.PutUint16(d[4:], 0xffff)
		}
		if o := testDoc(t, id, d); o.Image != nil || o.Note != NoteDamaged {
			t.Fatal(id, o.Note)
		}
	}
}

func TestDocumentBombsNeverReachATool(t *testing.T) {
	bomb := bytes.Repeat([]byte(" "), 33<<20)
	broken := filepath.Join(t.TempDir(), "object")
	if err := os.WriteFile(broken, append([]byte("PK\x03\x04"), make([]byte, 400)...), 0o444); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ id, path, note string }{
		{"docx", writeZip(t, map[string][]byte{"word/document.xml": bomb}), NoteTooLarge},
		{"xlsx", writeZip(t, map[string][]byte{"xl/workbook.xml": []byte("<workbook/>"), "xl/sharedStrings.xml": bomb}), NoteTooLarge},
		{"pptx", broken, NoteDamaged},
	} {
		m := New(Options{TempDir: t.TempDir(), Look: func(name string) (string, error) {
			t.Errorf("%s was handed to %s", c.id, name)
			return "", errNoTool
		}})
		f, _ := format.ByID(c.id)
		out, err := m.Make(t.Context(), Source{Path: c.path, Name: "a." + c.id, Format: f})
		if err != nil || out.Image != nil || out.Note != c.note {
			t.Errorf("%s: note %q, %v", c.id, out.Note, err)
		}
	}
}
