package webpage_test

import (
	"bytes"
	"compress/zlib"
	"fmt"
	"math/rand/v2"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/webpage"
)

// pdfOf numbers the objects from 1 and closes the file with a trailer that names the first as the root.
func pdfOf(trailer string, objects ...string) string {
	var b strings.Builder
	b.WriteString("%PDF-1.7\n")
	for i, o := range objects {
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", i+1, o)
	}
	fmt.Fprintf(&b, "trailer\n<< /Root 1 0 R %s >>\n%%%%EOF\n", trailer)
	return b.String()
}

func streamOf(dict, data string) string {
	return fmt.Sprintf("<< %s /Length %d >>\nstream\n%s\nendstream", dict, len(data), data)
}

func flated(data string) string {
	var b bytes.Buffer
	z := zlib.NewWriter(&b)
	_, _ = z.Write([]byte(data))
	_ = z.Close()
	return b.String()
}

const (
	catalog   = "<< /Type /Catalog /Pages 2 0 R >>"
	onePage   = "<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> >>"
	page      = "<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>"
	helvetica = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
)

// onePagePDF is a page in Helvetica with the given drawing instructions, packed as real files pack them.
func onePagePDF(content string) string {
	return pdfOf("", catalog, onePage, page, helvetica, streamOf("/Filter /FlateDecode", flated(content)))
}

func readPDF(t *testing.T, data string) webpage.Page {
	t.Helper()
	w := newWeb(t)
	w.serve("files.test/doc.pdf", "application/pdf", data)
	return w.read("http://files.test/doc.pdf")
}

// The file macOS itself makes from a text file: compressed, two fonts, Chinese as glyph numbers with a ToUnicode map.
func TestPDFFromCupsfilter(t *testing.T) {
	raw, err := os.ReadFile("testdata/cupsfilter.pdf")
	if err != nil {
		t.Fatal(err)
	}
	p := readPDF(t, string(raw))
	want := "Quarterly reading notes\n\nThe studio collects posters, type specimens and field recordings. Each entry carries a short note about why it was kept.\n\n中文段落：每一条记录都写明收藏的理由。\n\nThe end."
	if p.Text != want || p.Notice != "" || p.Kind != "file" || p.Title != "doc.pdf" || p.ContentType != "application/pdf" {
		t.Fatalf("notice %q, title %q, text:\n%q", p.Notice, p.Title, p.Text)
	}
}

func TestPDFText(t *testing.T) {
	cases := []struct{ name, content, want string }{
		{"words from pieces that are kerned", "BT /F1 12 Tf 72 720 Td [(Ker) -20 (ned wor) 10 (ds) -600 (apart)] TJ ET", "Kerned words apart"},
		{"a new paragraph after a gap", "BT /F1 12 Tf 72 720 Td (Line one of the report) Tj 0 -14 Td (line two.) Tj 0 -40 Td (Another part.) Tj ET",
			"Line one of the report  \nline two.\n\nAnother part."},
		{"wrapped prose is one paragraph", "BT /F1 12 Tf 72 720 Td 14 TL (Letterpress printing leaves a dent you can feel with a fin-) Tj " +
			"T* (ger, and the ink sits at the bottom of it, a little darker.) Tj T* (Short end.) Tj ET",
			"Letterpress printing leaves a dent you can feel with a finger, and the ink sits at the bottom of it, a little darker. Short end."},
		{"the quote operators move to a new line", "BT /F1 12 Tf 72 720 Td 14 TL (First) Tj (Second) ' 1 0 (Third) \" ET", "First  \nSecond  \nThird"},
		{"escapes and hex strings", `BT /F1 12 Tf 72 720 Td (A \(bracket\) and a caf\351) Tj 0 -40 Td <48 65 78 21> Tj ET`, "A (bracket) and a café\n\nHex!"},
		{"text moved by the transformation", "q 1 0 0 1 72 720 cm BT /F1 12 Tf (Moved here.) Tj ET Q BT /F1 12 Tf 1 0 0 1 72 600 Tm (And lower.) Tj ET",
			"Moved here.\n\nAnd lower."},
		{"a replacement for drawn glyphs", "/Span << /ActualText (\\376\\377N-e\\207) >> BDC BT /F1 12 Tf 72 700 Td (##) Tj ET EMC", "中文"},
		{"bytes of a picture between texts", "BT /F1 12 Tf 72 720 Td (Before.) Tj ET BI /W 4 /H 1 ID \x01)(<\x02 EI BT /F1 12 Tf 72 600 Td (After.) Tj ET",
			"Before.\n\nAfter."},
		{"words that look like Markdown", "BT /F1 12 Tf 72 720 Td (# 1 in the list) Tj ET", "\\# 1 in the list"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if p := readPDF(t, onePagePDF(c.content)); p.Text != c.want || p.Notice != "" {
				t.Fatalf("notice %q, got:\n%q\nwant:\n%q", p.Notice, p.Text, c.want)
			}
		})
	}
}

func TestPDFFonts(t *testing.T) {
	cmap := `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
1 begincodespacerange <0000> <FFFF> endcodespacerange
2 beginbfchar <0001> <4E2D> <0002> <6587> endbfchar
2 beginbfrange <0003> <0004> <0041> <0005> <0006> [<8FD9> <662F>] endbfrange
endcmap end end`
	chinese := pdfOf("", catalog, "<< /Type /Pages /Kids [3 0 R] /Count 1 /Resources << /Font << /F1 4 0 R >> >> >>", page,
		"<< /Type /Font /Subtype /Type0 /BaseFont /Song /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>",
		streamOf("", "BT /F1 12 Tf 72 700 Td <000500060001000200030004> Tj ET"),
		"<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Song /DW 1000 /W [1 [1000 1000] 3 4 600] >>",
		streamOf("/Filter /FlateDecode", flated(cmap)))
	differences := pdfOf("", catalog, onePage, page,
		"<< /Type /Font /Subtype /Type1 /BaseFont /F /Encoding << /Differences [65 /eacute /fi /uni4E2D /no-such-glyph /emdash] >> >>",
		streamOf("", "BT /F1 12 Tf 72 700 Td (ABCDE) Tj ET"))
	roman := pdfOf("", catalog, onePage, page, "<< /Type /Font /Subtype /TrueType /BaseFont /F /Encoding /MacRomanEncoding >>",
		streamOf("", `BT /F1 12 Tf 72 700 Td (caf\216 and \322quotes\323) Tj ET`))
	gbk := pdfOf("", catalog, onePage, page,
		"<< /Type /Font /Subtype /Type0 /BaseFont /F /Encoding /GBK-EUC-H /DescendantFonts [6 0 R] >>",
		streamOf("", "BT /F1 12 Tf 72 700 Td <D6D0CEC4> Tj ET"), "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /F >>")
	for name, c := range map[string]struct{ pdf, want string }{
		"Chinese by ToUnicode":     {chinese, "这是中文AB"},
		"names of glyphs":          {differences, "éfi中—"},
		"the Macintosh set":        {roman, "café and “quotes”"},
		"a national character set": {gbk, "中文"},
	} {
		if p := readPDF(t, c.pdf); p.Text != c.want {
			t.Errorf("%s: %q, want %q (%s)", name, p.Text, c.want, p.Notice)
		}
	}
}

// Newer files keep their objects together in compressed streams and their table in another; text often sits in a form.
func TestPDFWithObjectStreamsAndForms(t *testing.T) {
	inside := "<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Resources << /XObject << /Fm 6 0 R >> >> >> " + helvetica
	header := fmt.Sprintf("3 0 4 %d ", strings.Index(inside, "<< /Type /Font"))
	objects := "%PDF-1.7\n" +
		"1 0 obj\n" + catalog + "\nendobj\n" +
		"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n" +
		"7 0 obj\n" + streamOf(fmt.Sprintf("/Type /ObjStm /N 2 /First %d /Filter /FlateDecode", len(header)), flated(header+inside)) + "\nendobj\n" +
		"5 0 obj\n" + streamOf("", "q 1 0 0 1 0 0 cm /Fm Do Q") + "\nendobj\n" +
		"6 0 obj\n" + streamOf("/Type /XObject /Subtype /Form /Resources << /Font << /F1 4 0 R >> >>", "BT /F1 12 Tf 72 700 Td (Inside a form.) Tj ET") + "\nendobj\n" +
		"8 0 obj\n" + streamOf("/Type /XRef /Root 1 0 R /Size 9 /W [1 2 1]", "\x00\x00\x00\x00") + "\nendobj\nstartxref\n0\n%%EOF\n"
	if p := readPDF(t, objects); p.Text != "Inside a form." {
		t.Fatalf("%q %q", p.Text, p.Notice)
	}
}

func TestPDFTitleFromThePage(t *testing.T) {
	body := "/F1 11 Tf 0 -40 Td (Prose in the size most of the page is set in, long enough to be the usual one.) Tj "
	info := func(title, content string) string {
		return pdfOf("/Info 6 0 R", catalog, onePage, page, helvetica, streamOf("", content), "<< /Title ("+title+") >>")
	}
	for name, c := range map[string]struct{ pdf, want string }{
		"the largest text":            {onePagePDF("BT /F1 11 Tf 72 740 Td (A note on top.) Tj /F1 18 Tf 0 -50 Td (Attention to detail) Tj " + body + "ET"), "Attention to detail"},
		"over two lines":              {onePagePDF("BT /F1 18 Tf 72 720 Td (Attention to detail) Tj 0 -22 Td (in everyday work) Tj " + body + "ET"), "Attention to detail in everyday work"},
		"not a stamp along the edge":  {onePagePDF("BT /F1 24 Tf 0 1 -1 0 30 200 Tm (Preprint 2023) Tj 1 0 0 1 72 720 Tm /F1 18 Tf (Attention to detail) Tj " + body + "ET"), "Attention to detail"},
		"nothing stands out":          {onePagePDF("BT 72 720 Td " + body + "ET"), "doc.pdf"},
		"instead of a program's name": {info("Microsoft Word - draft3.doc", "BT /F1 18 Tf 72 720 Td (Attention to detail) Tj "+body+"ET"), "Attention to detail"},
		"the file's own comes first":  {info("The proper title", "BT /F1 18 Tf 72 720 Td (Attention to detail) Tj "+body+"ET"), "The proper title"},
	} {
		if p := readPDF(t, c.pdf); p.Title != c.want {
			t.Errorf("%s: %q, want %q", name, p.Title, c.want)
		}
	}
}

func TestPDFFactsAndRefusals(t *testing.T) {
	titled := pdfOf("/Info 6 0 R", catalog, onePage, page, helvetica, streamOf("", "BT /F1 12 Tf 72 700 Td (Body.) Tj ET"),
		"<< /Title <FEFF5E745EA662A5544A> /Author (M. Lindqvist) >>")
	if p := readPDF(t, titled); p.Title != "年度报告" || p.Author != "M. Lindqvist" || p.Text != "Body." {
		t.Fatalf("%q %q %q", p.Title, p.Author, p.Text)
	}
	locked := pdfOf("/Encrypt 6 0 R", catalog, onePage, page, helvetica, streamOf("", "BT /F1 12 Tf 72 700 Td (secret) Tj ET"),
		"<< /Filter /Standard /V 2 >>")
	scanned := onePagePDF("q 612 0 0 792 0 0 cm /Im1 Do Q")
	for name, pdf := range map[string]string{"locked": locked, "scanned": scanned, "empty": "%PDF-1.4\n%%EOF"} {
		if p := readPDF(t, pdf); p.Notice != webpage.NoticeUnsupported || p.Text != "" || p.OK() {
			t.Errorf("%s: notice %q, text %q", name, p.Notice, p.Text)
		}
	}
	// A file that says it is something else but starts as a PDF is read as one.
	w := newWeb(t)
	w.serve("files.test/download", "application/octet-stream", titled)
	if p := w.read("http://files.test/download"); p.Text != "Body." {
		t.Fatalf("%q %q", p.Text, p.Notice)
	}
}

// Files are not to be trusted: whatever is in them, reading ends, and soon.
func TestPDFDamaged(t *testing.T) {
	raw, err := os.ReadFile("testdata/cupsfilter.pdf")
	if err != nil {
		t.Fatal(err)
	}
	hostile := map[string]string{
		"nothing but openings": "%PDF-1.7\n1 0 obj " + strings.Repeat("<<[(<", 100000),
		"a bomb":               onePagePDF(strings.Repeat("BT /F1 12 Tf (x) Tj ET ", 4<<20)),
		"a cycle": pdfOf("", catalog, "<< /Type /Pages /Kids [3 0 R 2 0 R] >>",
			"<< /Type /Pages /Kids [2 0 R 3 0 R] >>"),
		"a form that draws itself": pdfOf("", catalog, onePage,
			"<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Resources << /XObject << /Fm 6 0 R >> >> >>", helvetica,
			streamOf("", "/Fm Do /Fm Do /Fm Do /Fm Do"),
			streamOf("/Subtype /Form /Resources << /XObject << /Fm 6 0 R >> >>", "/Fm Do /Fm Do /Fm Do /Fm Do /Fm Do /Fm Do")),
		"huge ranges": pdfOf("", catalog, onePage, page,
			"<< /Type /Font /Subtype /Type0 /ToUnicode 6 0 R /DescendantFonts [7 0 R] >>", streamOf("", "BT /F1 9 Tf (ab) Tj ET"),
			streamOf("", "1 beginbfrange "+strings.Repeat("<0000> <FFFF> <0041> ", 20000)+"endbfrange"),
			"<< /W ["+strings.Repeat("0 65535 500 ", 20000)+"] >>"),
	}
	hostile["numbers that are none"] = pdfOf("", catalog, onePage, page, "<< /Type /Font /Subtype /TrueType /FirstChar nan /Widths [inf nan] >>",
		streamOf("", "nan inf -inf nan nan nan cm BT /F1 nan Tf inf Tz nan nan Td (x) Tj ET "+strings.Repeat("q ", 100000)),
		streamOf("/Type /ObjStm /N nan /First nan", "9 nan (y)"))
	random := rand.New(rand.NewPCG(1, 2))
	for i := range 40 {
		damaged := bytes.Clone(raw)
		for range 1 + i*3 {
			damaged[random.IntN(len(damaged))] = byte(random.IntN(256))
		}
		hostile[fmt.Sprintf("damaged %d", i)] = string(damaged[:len(damaged)-random.IntN(len(damaged)/2)])
	}
	for name, data := range hostile {
		start := time.Now()
		p := readPDF(t, data)
		if took := time.Since(start); took > 3*time.Second {
			t.Errorf("%s took %v", name, took)
		}
		if p.Text == "" && p.Notice == "" {
			t.Errorf("%s: no text and no reason", name)
		}
	}
}
