package preview

import (
	"archive/tar"
	"bytes"
	"compress/zlib"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/vault/format"
	"golang.org/x/text/encoding/simplifiedchinese"
)

func testDocPath(t *testing.T, id, file string) Result {
	t.Helper()
	f, ok := format.ByID(id)
	if !ok {
		t.Fatal(id)
	}
	stat, e := os.Stat(file)
	if e != nil {
		t.Fatal(e)
	}
	out, e := New(Options{NoTools: true}).Make(context.Background(), Source{Path: file, Size: stat.Size(), Format: f})
	if e != nil {
		t.Fatal(e)
	}
	if len(out.Text) > MaxText || !utf8.ValidString(out.Text) {
		t.Fatal("invalid text")
	}
	return out
}
func testDoc(t *testing.T, id string, d []byte) Result {
	t.Helper()
	file := filepath.Join(t.TempDir(), "object")
	if e := os.WriteFile(file, d, 0600); e != nil {
		t.Fatal(e)
	}
	return testDocPath(t, id, file)
}
func testDocZip(t *testing.T, id string, entries map[string]string) Result {
	t.Helper()
	parts := map[string][]byte{}
	for name, s := range entries {
		parts[name] = []byte(s)
	}
	return testDocPath(t, id, writeZip(t, parts))
}
func docTestPNG(t *testing.T) string {
	var buf bytes.Buffer
	if e := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 17, 11))); e != nil {
		t.Fatal(e)
	}
	return buf.String()
}
func TestDocumentWords(t *testing.T) {
	for id, file := range map[string]string{"docx": "word/document.xml", "odt": "content.xml"} {
		d := `<document><h>Heading</h><list-item><p>中文 <span>hello</span><del><t>hidden</t></del><annotation>hidden</annotation></p></list-item><table-row><table-cell><p>x</p></table-cell><table-cell><p>y</p></table-cell></table-row></document>`
		if id == "docx" {
			d = `<w:document><w:p><w:t>Heading</w:t></w:p><w:p><w:r><w:t>中文 hello</w:t></w:r><w:del><w:t>hidden</w:t></w:del></w:p><w:tr><w:tc><w:p><w:t>x</w:t></w:p></w:tc><w:tc><w:p><w:t>y</w:t></w:p></w:tc></w:tr></w:document>`
		}
		meta := "meta.xml"
		if id == "docx" {
			meta = "docProps/core.xml"
		}
		out := testDocZip(t, id, map[string]string{file: d, meta: `<meta><dc:title>Book</dc:title><dc:creator>A</dc:creator></meta>`})
		if out.Text != "Heading\n中文 hello\nx\ty" || out.Facts.Words != 6 || out.Facts.Title != "Book" || out.Facts.Author != "A" || out.Note != NoteNeedsTool {
			t.Fatalf("%s %q %+v", id, out.Text, out.Facts)
		}
	}
	r := testDoc(t, "rtf", []byte(`{\rtf1\ansi\ansicpg1252{\fonttbl no}{\*\foo no}\u20013? caf\'e9\par \u-10179?\u-8704?}`))
	if r.Text != "中 café\n😀" {
		t.Fatal(r.Text)
	}
	for _, id := range []string{"md", "json", "code", "txt"} {
		for input, want := range map[string]string{"\xff\xfea\x00\r\x00\n\x00": "a\n", "\xfe\xff\x00a": "a", "\xef\xbb\xbfx\xff": "x�"} {
			out := testDoc(t, id, []byte(input))
			if out.Text != want || out.Note != NoteUnsupported || out.Image != nil {
				t.Fatal(id, out.Text)
			}
		}
	}
}
func TestDocumentEncodings(t *testing.T) {
	gbk := func(s string) string {
		b, e := simplifiedchinese.GBK.NewEncoder().String(s)
		if e != nil {
			t.Fatal(e)
		}
		return b
	}
	for _, c := range []struct{ id, in, want string }{
		{"txt", gbk("暖色海报，手写标题。\r\n第二行 Poster 12"), "暖色海报，手写标题。\n第二行 Poster 12"},
		{"csv", gbk("项目,数量\n海报印刷,9"), "项目\t数量\n海报印刷\t9"},
		{"html", gbk(`<meta charset="gb2312"><p>留白</p>`), "留白"},
		{"txt", "Un \xe9t\xe9 \xe0 la plage, d\xe9j\xe0 vu. Gr\xf6\xdfe", "Un été à la plage, déjà vu. Größe"},
		{"txt", strings.Repeat("海报", 20) + "\xff", strings.Repeat("海报", 20) + "�"},
		{"rtf", `{\rtf1\ansi\ansicpg936 \'c5\'af\'c9\'ab a\'ba\'a3}`, "暖色 a海"},
		{"rtf", `{\rtf1\ansi\ansicpg1252{\fonttbl{\f0\fcharset0 Arial;}{\f1\fcharset134 SimSun;}}\f1\'c5\'af\'c9\'ab\f0 caf\'e9}`, "暖色café"},
	} {
		if o := testDoc(t, c.id, []byte(c.in)); o.Text != c.want {
			t.Errorf("%s: %q, want %q", c.id, o.Text, c.want)
		}
	}
}
func TestDocumentPages(t *testing.T) {
	saved := testDoc(t, "mhtml", []byte("Subject: =?utf-8?Q?=E6=9A=96=E8=89=B2?=\r\nContent-Type: multipart/related; boundary=B\r\n\r\n--B\r\nContent-Type: text/html\r\n\r\n<p>x</p>\r\n--B--\r\n"))
	if saved.Facts.Title != "暖色" || saved.Text != "x" {
		t.Fatalf("%q %+v", saved.Text, saved.Facts)
	}
	page := `<title>A &amp; B</title><style>hide</style><script>x < 2</script><p>one <b>two</b></p><div>three</div>`
	for id, body := range map[string]string{"html": page, "mhtml": "Content-Type: multipart/related; boundary=B\r\n\r\n--B\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: base64\r\n\r\n" + base64.StdEncoding.EncodeToString([]byte(page)) + "\r\n--B--\r\n"} {
		o := testDoc(t, id, []byte(body))
		if o.Facts.Title != "A & B" || o.Text != "one two\nthree" || o.Note != NoteUnsupported {
			t.Fatalf("%s %q %+v", id, o.Text, o.Facts)
		}
	}
	for _, meta := range []string{`<meta name="cover" content="img"/>`, ""} {
		prop := ""
		if meta == "" {
			prop = `properties="cover-image"`
		}
		o := testDocZip(t, "epub", map[string]string{
			"META-INF/container.xml": `<rootfile full-path="OPS/a.opf"/>`,
			"OPS/a.opf":              `<package><title>T</title><creator>A</creator>` + meta + `<item id="img" href="cover.png" ` + prop + `/><item id="b" href="b"/><item id="a" href="a"/><itemref idref="a"/><itemref idref="b"/></package>`,
			"OPS/a":                  "<p>first</p>", "OPS/b": "<p>second</p>", "OPS/cover.png": docTestPNG(t)})
		if o.Text != "first\nsecond" || o.Facts.Title != "T" || o.Facts.Author != "A" || o.By != "embedded" {
			t.Error(o.Text, o.Facts, o.By)
		}
	}
}
func TestDocumentSlides(t *testing.T) {
	thumb := docTestPNG(t)
	for id, parts := range map[string]map[string]string{
		"pptx":    {"ppt/slides/slide10.xml": "<p><t>B</t></p>", "ppt/slides/slide2.xml": "<p><t>A</t></p>", "docProps/thumbnail.jpeg": thumb},
		"odp":     {"content.xml": "<body><draw:page><text:p>A</text:p><notes>hide</notes></draw:page><draw:page><text:p>B</text:p></draw:page></body>", "Thumbnails/thumbnail.png": thumb},
		"key":     {"preview.jpg": thumb, "Index/Slide-1.iwa": "", "Index/Slide-2.iwa": "", "Index/SlideStyle-3.iwa": ""},
		"numbers": {"preview.jpg": thumb},
	} {
		out := testDocZip(t, id, parts)
		if out.By != "embedded" || id != "numbers" && out.Facts.Slides != 2 || (id == "pptx" || id == "odp") && out.Text != "A\n\nB" {
			t.Error(id, out.By, out.Facts, out.Text)
		}
	}
}
func TestDocumentTables(t *testing.T) {
	for id, s := range map[string]string{"csv": "\ufeff\"a,b\";c\nd;e", "tsv": "\"a,b\"\tc\nd\te"} {
		o := testDoc(t, id, []byte(s))
		if o.Text != "a,b\tc\nd\te" || o.Note != NoteUnsupported || o.Facts.Grid[1][1] != "e" {
			t.Fatal(o.Text)
		}
	}
	x := testDocZip(t, "xlsx", map[string]string{
		"xl/workbook.xml":            `<book><sheet name="empty"/><sheet name="data" r:id="r2"/></book>`,
		"xl/_rels/workbook.xml.rels": `<Relationship Id="r2" Target="worksheets/data.xml"/>`,
		"xl/sharedStrings.xml":       `<si><r><t>hello</t></r><r><t>!</t></r></si>`,
		"xl/styles.xml":              `<cellXfs><xf numFmtId="0"/><xf numFmtId="4"/><xf numFmtId="9"/><xf numFmtId="14"/></cellXfs>`,
		"xl/worksheets/data.xml":     `<sheet><row r="1"><c t="s"><v>0</v></c><c t="inlineStr"><is><t>ok</t></is></c><c t="b"><v>1</v></c><c s="1"><v>1500</v></c><c s="2"><v>0.3</v></c><c s="3"><v>45292</v></c><c><f>2+2</f><v>4</v></c></row><row r="240"><c r="AZ240"><v>7</v></c></row><row r="999999999"><c><v>bad</v></c></row></sheet>`,
	})
	var data SheetData
	if e := json.Unmarshal(x.Files[FileSheet], &data); e != nil {
		t.Fatal(e)
	}
	if !strings.HasPrefix(x.Text, "hello!\tok\tTRUE\t1,500.00\t30%\t2024-01-01\t4\n") || x.Facts.Grid[0][0] != "hello!" || data.Sheets[1].Rows != 240 || data.Sheets[1].Cols != 52 || data.Sheets[1].Formulas["G1"] != "2+2" {
		t.Fatalf("%q %+v", x.Text, data)
	}
	o := testDocZip(t, "ods", map[string]string{"content.xml": `<table name="a"><table-row><table-cell number-columns-repeated="2"><p>A</p></table-cell><table-cell formula="of:=1+2" value="3"/></table-row></table>`})
	if o.Text != "A\tA\t3" || o.Facts.Sheets[0].Cols != 3 {
		t.Fatal(o.Text)
	}
}
func TestDocumentPDF(t *testing.T) {
	var z bytes.Buffer
	w := zlib.NewWriter(&z)
	fmt.Fprint(w, "2 0 <</Type/Pages /Count 9>>")
	w.Close()
	d := fmt.Sprintf("%%PDF-1.6\n1 0 obj <</Type/Catalog /Pages 2 0 R>>endobj\n3 0 obj <</Type/ObjStm /N 1 /First 4 /Filter/FlateDecode /Length %d>>stream\n%s\nendstream\nendobj\n4 0 obj <</Title <FEFF4E2D> /Author (A\\(B\\))>>endobj\ntrailer <</Root 1 0 R /Info 4 0 R", z.Len(), z.String())
	for _, encrypt := range []bool{true, false} {
		trailer := ">>"
		if encrypt {
			trailer = " /Encrypt 7 0 R>>"
		}
		o := testDoc(t, "pdf", []byte(d+trailer))
		if o.Facts.Pages != 9 || o.Text != "" || encrypt && (o.Note != NoteEncrypted || o.Client) || !encrypt && (!o.Client || o.Facts.Title != "中" || o.Facts.Author != "A(B)") {
			t.Fatal(o)
		}
	}
	o := testDoc(t, "pdf", []byte("1 0 obj <</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj <</Type/Pages/Kids [2 0 R 3 0 R]>>endobj 3 0 obj <</Type/Page>>endobj"))
	if o.Facts.Pages != 1 {
		t.Fatal(o.Facts)
	}
}
func TestDocumentArchives(t *testing.T) {
	var b bytes.Buffer
	w := tar.NewWriter(&b)
	for _, name := range []string{"a", "b"} {
		if e := w.WriteHeader(&tar.Header{Name: name}); e != nil {
			t.Fatal(e)
		}
	}
	w.Close()
	if testDoc(t, "tar", b.Bytes()).Facts.Entries != 2 || testDocZip(t, "zip", map[string]string{"a": "", "b": ""}).Facts.Entries != 2 {
		t.Fatal("entry count")
	}
	for _, id := range []string{"doc", "pages", "xls", "ppt", "usdz", "woff2", "fbx", "3ds"} {
		o := testDoc(t, id, nil)
		if o.Note != NoteNeedsTool || o.Client != (id == "woff2" || id == "fbx" || id == "3ds" || id == "usdz") {
			t.Fatal(id, o)
		}
	}
}

func TestDocumentToolArguments(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses sh")
	}
	dir := t.TempDir()
	png := filepath.Join(dir, "thumbnail")
	if err := os.WriteFile(png, []byte(docTestPNG(t)), 0600); err != nil {
		t.Fatal(err)
	}
	for id, by := range map[string]string{"doc": "quicklook", "pdf": "sips"} {
		tool, script := "qlmanage", `[ "$1 $2 $3 $4" = "-t -s 1600 -o" ] && [ "$5" -ef "." ] && cp "$6" "$6.png"`
		if id == "pdf" {
			tool, script = "sips", `[ "$1 $2 $3 $4 $5" = "-s format png --resampleHeightWidthMax 2560" ] && for last do in=$out; out=$opt; opt=$last; done && [ "$out" = "--out" ] && cp "$in" "$last"`
		}
		exe := filepath.Join(dir, tool)
		if err := os.WriteFile(exe, []byte("#!/bin/sh\n"+script+"\n"), 0700); err != nil {
			t.Fatal(err)
		}
		m := New(Options{TempDir: dir, Look: func(name string) (string, error) {
			if name != tool {
				t.Errorf("unexpected tool %s", name)
			}
			return exe, nil
		}})
		f, _ := format.ByID(id)
		out, e := m.Make(t.Context(), Source{Path: png, Format: f})
		if e != nil || out.By != by || out.Client || out.Note != "" {
			t.Fatal(id, e, out.By, out.Note)
		}
		if r, _, _, a := out.Image.At(0, 0).RGBA(); r != 0xffff || a != 0xffff {
			t.Fatal(id, "a page must be on white")
		}
	}
}
