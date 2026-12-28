package webpage

import (
	"bytes"
	"io"
	"mime"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
	"golang.org/x/net/html/charset"
	"golang.org/x/text/encoding"
	"golang.org/x/text/encoding/japanese"
	"golang.org/x/text/encoding/korean"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/encoding/traditionalchinese"
	textunicode "golang.org/x/text/encoding/unicode"
)

// parse reads a document in the character set it declares or appears to use.
func parse(r io.Reader, contentType string) (*html.Node, error) {
	raw, err := io.ReadAll(r)
	if err != nil {
		return nil, err
	}
	return parseText(decode(raw, contentType)), nil
}

// parseText builds the tree of a document that is UTF-8 already.
func parseText(s string) *html.Node {
	doc, err := html.Parse(strings.NewReader(s))
	if err != nil { // the only error left: nested deeper than the parser allows
		return parseFlat(s)
	}
	return doc
}

// parseFlat keeps the elements and their order but stops nesting them after a hundred levels.
func parseFlat(s string) *html.Node {
	element := func(a atom.Atom) *html.Node { return &html.Node{Type: html.ElementNode, DataAtom: a, Data: a.String()} }
	doc, root, body := &html.Node{Type: html.DocumentNode}, element(atom.Html), element(atom.Body)
	doc.AppendChild(root)
	root.AppendChild(body)
	open := []*html.Node{body}
	for z := html.NewTokenizer(strings.NewReader(s)); ; {
		switch kind := z.Next(); kind {
		case html.ErrorToken:
			return doc
		case html.TextToken:
			open[len(open)-1].AppendChild(&html.Node{Type: html.TextNode, Data: string(z.Text())})
		case html.StartTagToken, html.SelfClosingTagToken:
			t := z.Token()
			if t.DataAtom == atom.Html || t.DataAtom == atom.Head || t.DataAtom == atom.Body {
				continue
			}
			n := &html.Node{Type: html.ElementNode, DataAtom: t.DataAtom, Data: t.Data, Attr: t.Attr}
			open[len(open)-1].AppendChild(n)
			if kind == html.StartTagToken && !isVoid(t.DataAtom) && len(open) < 100 {
				open = append(open, n)
			}
		case html.EndTagToken:
			name, _ := z.TagName()
			for i := len(open) - 1; i > 0; i-- {
				if open[i].Data == string(name) {
					open = open[:i]
					break
				}
			}
		}
	}
}

func isVoid(a atom.Atom) bool {
	switch a {
	case atom.Area, atom.Base, atom.Br, atom.Col, atom.Embed, atom.Hr, atom.Img, atom.Input, atom.Link, atom.Meta,
		atom.Source, atom.Track, atom.Wbr:
		return true
	}
	return false
}

// decode turns a downloaded document into UTF-8. A byte order mark decides. Bytes that are valid UTF-8 are UTF-8 whatever
// anybody says. Otherwise the header and the document are asked, and when they disagree the one that fits the bytes wins.
func decode(raw []byte, contentType string) string {
	switch {
	case bytes.HasPrefix(raw, []byte{0xef, 0xbb, 0xbf}):
		return strings.ToValidUTF8(string(raw[3:]), "\ufffd")
	case bytes.HasPrefix(raw, []byte{0xfe, 0xff}), bytes.HasPrefix(raw, []byte{0xff, 0xfe}):
		return decodeWith(textunicode.UTF16(textunicode.BigEndian, textunicode.UseBOM), raw)
	}
	_, params, _ := mime.ParseMediaType(contentType)
	header, meta := charsetName(params["charset"]), charsetName(metaCharset(raw))
	if e := pickEncoding(raw, header, meta); e != nil {
		return decodeWith(e, raw)
	}
	return strings.ToValidUTF8(string(raw), "\ufffd")
}

func decodeWith(e encoding.Encoding, raw []byte) string {
	out, err := e.NewDecoder().Bytes(raw)
	if err != nil {
		return strings.ToValidUTF8(string(raw), "\ufffd")
	}
	return string(out)
}

// charsetName is the name the web uses for a label, "" for none it knows.
func charsetName(label string) string {
	if label == "" {
		return ""
	}
	_, name := charset.Lookup(label)
	return name
}

func encodingNamed(name string) encoding.Encoding {
	if name == "gbk" { // GBK is read as GB18030, which holds all of it and more
		return simplifiedchinese.GB18030
	}
	e, _ := charset.Lookup(name)
	return e
}

// pickEncoding returns nil for UTF-8.
func pickEncoding(raw []byte, header, meta string) encoding.Encoding {
	if isASCII(raw) { // only the sets made of ASCII bytes matter here
		for _, name := range []string{meta, header} {
			if name == "iso-2022-jp" {
				return japanese.ISO2022JP
			}
		}
		return nil
	}
	good, bad := countUTF8(raw)
	declaredUTF8 := header == "utf-8" || meta == "utf-8"
	if bad == 0 || declaredUTF8 && bad*20 < good {
		return nil
	}
	var names []string
	for _, name := range []string{meta, header} {
		if name != "" && name != "utf-8" && !slices.Contains(names, name) {
			names = append(names, name)
		}
	}
	// "windows-1252" is what servers say when nobody set anything, and it decodes every byte without complaint.
	if len(names) == 2 {
		names = slices.DeleteFunc(names, func(n string) bool { return n == "windows-1252" })
	}
	switch {
	case len(names) == 2:
		if broken(raw, encodingNamed(names[1])) < broken(raw, encodingNamed(names[0])) {
			return encodingNamed(names[1])
		}
		return encodingNamed(names[0])
	case len(names) == 1 && !(names[0] == "windows-1252" && inPairs(raw)):
		return encodingNamed(names[0])
	case bad*20 < good: // nothing else said and nearly all of it is UTF-8
		return nil
	}
	return guessEncoding(raw)
}

// metaCharset reads the character set the document names about itself, looking as far as the body begins.
func metaCharset(raw []byte) string {
	z := html.NewTokenizer(bytes.NewReader(raw[:min(len(raw), 64<<10)]))
	for {
		switch z.Next() {
		case html.ErrorToken:
			return ""
		case html.StartTagToken, html.SelfClosingTagToken:
			t := z.Token()
			if t.DataAtom == atom.Body {
				return ""
			}
			if t.DataAtom != atom.Meta {
				continue
			}
			attrs := map[string]string{}
			for _, a := range t.Attr {
				attrs[a.Key] = a.Val
			}
			if attrs["charset"] != "" {
				return attrs["charset"]
			}
			if strings.EqualFold(attrs["http-equiv"], "content-type") {
				if _, params, err := mime.ParseMediaType(attrs["content"]); err == nil && params["charset"] != "" {
					return params["charset"]
				}
			}
		}
	}
}

func isASCII(raw []byte) bool {
	return !slices.ContainsFunc(raw, func(b byte) bool { return b >= utf8.RuneSelf })
}

// countUTF8 counts the non-ASCII characters that are good UTF-8 and the places that are not. A character cut in half at
// the end of a download is neither.
func countUTF8(raw []byte) (good, bad int) {
	for len(raw) > 0 {
		if raw[0] < utf8.RuneSelf {
			raw = raw[1:]
			continue
		}
		r, size := utf8.DecodeRune(raw)
		switch {
		case r != utf8.RuneError || size > 1:
			good++
		case !utf8.FullRune(raw):
			return good, bad
		default:
			bad++
		}
		raw = raw[size:]
	}
	return good, bad
}

func sample(raw []byte) []byte { return raw[:min(len(raw), 64<<10)] }

func broken(raw []byte, e encoding.Encoding) int {
	return strings.Count(decodeWith(e, sample(raw)), "\ufffd")
}

// inPairs says that the high bytes mostly stand together, as they do in Chinese, Japanese and Korean text and do not in
// Western text.
func inPairs(raw []byte) bool {
	alone, together, run := 0, 0, 0
	for _, b := range append(sample(raw), ' ') {
		if b >= 0x80 {
			run++
			continue
		}
		switch {
		case run == 1:
			alone++
		case run > 1:
			together++
		}
		run = 0
	}
	return together > alone
}

// guessEncoding chooses for bytes nothing is said about: the set in which the commonest words of its language turn up.
func guessEncoding(raw []byte) encoding.Encoding {
	if !inPairs(raw) {
		return encodingNamed("windows-1252")
	}
	const kana = "のにはをたでがとしていますれる"
	var best encoding.Encoding
	score := -1 << 30
	for _, c := range []struct {
		e      encoding.Encoding
		common string
	}{
		{simplifiedchinese.GB18030, "的一是在不了有和人这个中我们为国"},
		{traditionalchinese.Big5, "的一是在不了有和人這個中我們為國"},
		{japanese.ShiftJIS, kana},
		{japanese.EUCJP, kana},
		{korean.EUCKR, "이다는에의하고을한지서"},
	} {
		s := 0
		for _, r := range decodeWith(c.e, sample(raw)) {
			switch {
			case strings.ContainsRune(c.common, r):
				s++
			case r == utf8.RuneError || unicode.Is(unicode.Co, r):
				s -= 5
			}
		}
		if s > score {
			best, score = c.e, s
		}
	}
	return best
}
