package webpage_test

import (
	"strings"
	"testing"

	"golang.org/x/text/encoding"
	"golang.org/x/text/encoding/japanese"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/encoding/traditionalchinese"

	"github.com/yeisme/weft/internal/webpage"
)

func encode(t *testing.T, e encoding.Encoding, s string) string {
	t.Helper()
	out, err := e.NewEncoder().String(s)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestCharacterSets(t *testing.T) {
	const zh = "这是一段写给设计师的话：收藏的理由比名字更重要。"
	const tw = "這是一段寫給設計師的話：收藏的理由比名稱更重要。"
	const ja = "これはデザイナーに向けた短い文章です。集めた理由を書き残します。"
	const fr = "Le café propose une sélection très soignée d'affiches à déguster."
	page := func(meta, text string) string {
		return `<!doctype html><html><head>` + meta + `<title>` + string([]rune(text)[:4]) + `</title></head><body><main><p>` + text + `</p></main></body></html>`
	}
	cases := []struct {
		name, header, meta string
		enc                encoding.Encoding
		text               string
	}{
		{"GBK in the header", "text/html; charset=GBK", "", simplifiedchinese.GBK, zh},
		{"gb2312 in the page", "text/html", `<meta http-equiv="Content-Type" content="text/html; charset=gb2312">`, simplifiedchinese.GBK, zh},
		{"Big5 in the page", "text/html", `<meta charset="big5">`, traditionalchinese.Big5, tw},
		{"Shift_JIS in the header", "text/html; charset=Shift_JIS", "", japanese.ShiftJIS, ja},
		{"header says UTF-8, page says GBK", "text/html; charset=utf-8", `<meta charset="gbk">`, simplifiedchinese.GBK, zh},
		{"header says ISO-8859-1, page says GBK", "text/html; charset=ISO-8859-1", `<meta charset="gbk">`, simplifiedchinese.GBK, zh},
		{"header says Big5, page says GBK", "text/html; charset=big5", `<meta charset="gbk">`, simplifiedchinese.GBK, zh},
		{"header says GBK, page is UTF-8", "text/html; charset=gbk", `<meta charset="utf-8">`, encoding.Nop, zh},
		{"UTF-8 with a byte order mark", "text/html; charset=gbk", "", encoding.Nop, "\ufeff" + zh},
		{"nothing declared, Chinese", "text/html", "", simplifiedchinese.GBK, zh + zh},
		{"nothing declared, French", "text/html", "", encoding.Nop, fr},
		{"windows-1252 French", "text/html; charset=windows-1252", "", nil, fr},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			text := strings.TrimPrefix(c.text, "\ufeff")
			body := page(c.meta, text)
			if strings.HasPrefix(c.text, "\ufeff") {
				body = "\ufeff" + body
			}
			switch {
			case c.enc == nil: // windows-1252: every letter used here is one byte
				latin := make([]byte, 0, len(body))
				for _, r := range body {
					latin = append(latin, byte(r))
				}
				body = string(latin)
			case c.enc != encoding.Nop:
				body = encode(t, c.enc, body)
			}
			w := newWeb(t)
			w.serve("gbk.test/", c.header, body)
			p := w.read("http://gbk.test/")
			if p.Text != text || p.Title != string([]rune(text)[:4]) {
				t.Fatalf("title %q, text %q", p.Title, p.Text)
			}
		})
	}
}

// Bytes that are only a little broken do not turn a UTF-8 page into something else.
func TestMostlyUTF8StaysUTF8(t *testing.T) {
	w := newWeb(t)
	w.serve("messy.test/", "text/html; charset=utf-8", article("记录", strings.Repeat("收藏的理由比名字更重要。", 20)+"\x93坏字节\x94"))
	p := w.read("http://messy.test/")
	if !strings.Contains(p.Text, "收藏的理由比名字更重要。") || p.Title != "记录" {
		t.Fatalf("title %q, text %q", p.Title, p.Text)
	}
}

func TestPlainTextAndMarkdownStayAsTheyAre(t *testing.T) {
	w := newWeb(t)
	md := "# Release notes\n\n- one\n  - nested\n\n```\n\tindented\n```\n"
	w.serve("files.test/notes.md", "text/markdown; charset=utf-8", md)
	w.serve("files.test/gbk.txt", "text/plain", encode(t, simplifiedchinese.GBK, "第一行\r\n第二行"))
	p := w.read("http://files.test/notes.md")
	if p.Kind != "file" || p.Title != "Release notes" || p.Text != strings.TrimSpace(md) || p.Notice != "" {
		t.Fatalf("%+v", p)
	}
	p = w.read("http://files.test/gbk.txt")
	if p.Text != "第一行\n第二行" || p.Title != "gbk.txt" || p.Kind != "file" {
		t.Fatalf("%+v", p)
	}
}

func TestAWrongContentTypeIsRecognised(t *testing.T) {
	w := newWeb(t)
	w.serve("odd.test/page", "application/octet-stream", article("Hidden page", prose))
	w.serve("odd.test/bare", "", article("Bare page", prose))
	for path, title := range map[string]string{"/page": "Hidden page", "/bare": "Bare page"} {
		if p := w.read("http://odd.test" + path); p.Title != title || p.Notice != "" {
			t.Errorf("%s: %q %q", path, p.Title, p.Notice)
		}
	}
	_ = webpage.NoticeUnsupported
}
