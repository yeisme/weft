package preview

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/hex"
	"io"
	"regexp"
	"strings"
)

var (
	pdfStream    = regexp.MustCompile(`\bstream[ \t]*[\r\n]`)
	pdfObject    = regexp.MustCompile(`([0-9]+)\s+[0-9]+\s+obj\b|\btrailer\b`)
	pdfField     = regexp.MustCompile(`/(Type|Pages|Count|Kids|Root|Info|Title|Author|Encrypt|N|First|Length|Filter)\b\s*`)
	pdfReference = regexp.MustCompile(`(\d+)\s+\d+\s+R\b`)
)

type pdfDict map[string]string

func pdfString(s string) (string, int) {
	if len(s) == 0 {
		return "", 0
	}
	if s[0] == '<' {
		i := strings.IndexByte(s, '>')
		if i < 0 || i > 65536 {
			return "", 0
		}
		d, _ := hex.DecodeString(strings.Join(strings.Fields(s[1:i]), ""))
		return docDecode(d), i + 1
	}
	if s[0] != '(' {
		return "", 0
	}
	var b []byte
	depth := 1
	for i := 1; i < len(s) && i < 65536; i++ {
		c := s[i]
		switch c {
		case '(':
			depth++
		case ')':
			depth--
			if depth == 0 {
				return docDecode(b), i + 1
			}
		case '\\':
			i++
			if i >= len(s) {
				return "", 0
			}
			c = s[i]
			switch c {
			case 'n':
				c = '\n'
			case 'r':
				c = '\r'
			case 't':
				c = '\t'
			case '\r', '\n':
				continue
			default:
				if c >= '0' && c <= '7' {
					c -= '0'
					for j := 0; j < 2 && i+1 < len(s) && s[i+1] >= '0' && s[i+1] <= '7'; j++ {
						i++
						c = c*8 + s[i] - '0'
					}
				}
			}
		}
		b = append(b, c)
	}
	return "", 0
}
func pdfFields(s string) pdfDict {
	d := pdfDict{}
	for i := 0; i < 128; i++ {
		m := pdfField.FindStringSubmatchIndex(s)
		if m == nil {
			break
		}
		key := s[m[2]:m[3]]
		s = s[m[1]:]
		if key == "Title" || key == "Author" {
			v, n := pdfString(s)
			d[key] = clipUTF8(v, 4096)
			s = s[n:]
			continue
		}
		if key == "Kids" && strings.HasPrefix(s, "[") {
			if k := strings.IndexByte(s, ']'); k >= 0 {
				d[key] = s[:k]
				s = s[k+1:]
			}
			continue
		}
		n := 0
		if strings.HasPrefix(s, "/") {
			n++
		}
		for n < len(s) && s[n] > 32 && !strings.ContainsRune("/<>[]()", rune(s[n])) {
			n++
		}
		d[key] = s[:n]
		s = s[n:]
	}
	return d
}
func pdfExpand(d pdfDict, data []byte, objects map[string]pdfDict, left *int64) {
	n, first := docInt(d["N"]), docInt(d["First"])
	if n < 1 || n > MaxEntries || first < 1 || *left <= 0 {
		return
	}
	if d["Filter"] == "/FlateDecode" || d["Filter"] == "/Fl" {
		r, e := zlib.NewReader(bytes.NewReader(data))
		if e != nil {
			return
		}
		defer r.Close()
		data, e = io.ReadAll(io.LimitReader(r, min(*left, 16<<20)+1))
		*left -= int64(len(data))
		if e != nil || *left < 0 || len(data) > 16<<20 {
			return
		}
	}
	if first > len(data) || first > 1<<20 {
		return
	}
	header := strings.Fields(string(data[:first]))
	if len(header) < 2*n {
		return
	}
	for i := 0; i < n && len(objects) < 100000; i++ {
		a, z := docInt(header[i*2+1]), len(data)-first
		if i+1 < n {
			z = docInt(header[i*2+3])
		}
		if a < 0 || a >= z || z > len(data)-first || z-a > 1<<20 {
			return
		}
		objects[header[i*2]] = pdfFields(string(data[first+a : first+z]))
	}
}
func docPDF(_ context.Context, _ *Maker, s Source, out *Result) error {
	data, e := docRead(s.Path, 96<<20)
	if e != nil {
		return e
	}
	objects := map[string]pdfDict{}
	var root, info, catalog string
	left := int64(MaxInflate)
	for i := 0; i < 100000 && len(objects) < 100000; i++ {
		m := pdfObject.FindSubmatchIndex(data)
		if m == nil {
			break
		}
		id := ""
		if m[2] >= 0 {
			id = string(data[m[2]:m[3]])
		}
		data = data[m[1]:]
		part := data[:min(len(data), 1<<20)]
		end := bytes.Index(part, []byte("endobj"))
		if end < 0 {
			end = len(part)
		}
		stream := pdfStream.FindIndex(part[:end])
		if stream != nil {
			end = stream[0]
		}
		d := pdfFields(string(part[:end]))
		if id != "" {
			objects[id] = d
		}
		if d["Type"] == "/Catalog" {
			catalog = id
		}
		if id == "" || d["Type"] == "/XRef" {
			if _, ok := d["Encrypt"]; ok {
				out.Note = NoteEncrypted
			}
			if d["Root"] != "" {
				root = d["Root"]
			}
			if d["Info"] != "" {
				info = d["Info"]
			}
		}
		data = data[end:]
		if stream != nil {
			data = bytes.TrimPrefix(data[stream[1]-stream[0]:], []byte("\n"))
			k := docInt(d["Length"])
			if k <= 0 || k > len(data) || !bytes.HasPrefix(bytes.TrimLeft(data[k:], "\r\n "), []byte("endstream")) {
				k = bytes.Index(data, []byte("endstream"))
			}
			if k < 0 {
				break
			}
			if d["Type"] == "/ObjStm" {
				pdfExpand(d, data[:k], objects, &left)
			}
			data = data[k:]
		}
	}
	if root == "" {
		root = catalog
	}
	if out.Note != NoteEncrypted {
		out.Facts.Title, out.Facts.Author = objects[info]["Title"], objects[info]["Author"]
	}
	seen := map[string]bool{}
	var pages func(string, int) int
	pages = func(id string, depth int) int {
		if seen[id] || depth > 96 {
			return 0
		}
		seen[id] = true
		d := objects[id]
		if d["Type"] == "/Page" {
			return 1
		}
		if n := docInt(d["Count"]); n > 0 && n <= 100000000 {
			return n
		}
		total := 0
		for _, ref := range pdfReference.FindAllStringSubmatch(d["Kids"], MaxEntries) {
			total += pages(ref[1], depth+1)
		}
		return total
	}
	out.Facts.Pages = pages(objects[root]["Pages"], 0)
	return nil
}
