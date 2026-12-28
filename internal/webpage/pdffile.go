package webpage

import (
	"bytes"
	"compress/zlib"
	"encoding/ascii85"
	"encoding/hex"
	"io"
	"regexp"
	"strconv"
)

const (
	maxPDFObjects  = 200_000
	maxPDFStream   = 16 << 20
	maxPDFUnpacked = 96 << 20
	maxPDFPages    = 1000
)

type pdfStream struct {
	dict pdfDict
	data []byte // as stored
}

// pdfFile is the objects of a PDF, found by going through the file rather than by trusting its table of contents.
type pdfFile struct {
	objects map[int]any
	trailer pdfDict // of all trailers and cross-reference streams, later ones winning
	budget  int     // bytes that may still be unpacked
	opened  map[*pdfStream][]byte
}

var pdfObjectStart = regexp.MustCompile(`(\d{1,10})[\x00\t\n\f\r ]+\d{1,5}[\x00\t\n\f\r ]+obj\b|\btrailer\b`)

func readPDFFile(data []byte) *pdfFile {
	f := &pdfFile{objects: map[int]any{}, trailer: pdfDict{}, budget: maxPDFUnpacked, opened: map[*pdfStream][]byte{}}
	var packed []*pdfStream
	for at := 0; at < len(data) && len(f.objects) < maxPDFObjects; {
		m := pdfObjectStart.FindSubmatchIndex(data[at:])
		if m == nil {
			break
		}
		l := &pdfLexer{data: data, at: at + m[1]}
		number := -1
		if m[2] >= 0 {
			number, _ = strconv.Atoi(string(data[at+m[2] : at+m[3]]))
		}
		value, ok := l.next()
		if !ok {
			break
		}
		at = l.at
		dict, isDict := value.(pdfDict)
		if number < 0 {
			f.addTrailer(dict)
			continue
		}
		f.objects[number] = value
		if !isDict {
			continue
		}
		// Looking at the bytes, not reading a value: a file of unclosed strings would otherwise be read again and again.
		if l.skip(); !bytes.HasPrefix(data[l.at:], []byte("stream")) {
			continue
		}
		body, end := streamBody(data, l.at+len("stream"), dict)
		s := &pdfStream{dict: dict, data: body}
		f.objects[number], at = s, end
		switch dict["Type"] {
		case pdfName("ObjStm"):
			packed = append(packed, s)
		case pdfName("XRef"):
			f.addTrailer(dict)
		}
	}
	for _, s := range packed {
		f.unpack(s)
	}
	return f
}

func (f *pdfFile) addTrailer(d pdfDict) {
	for _, key := range []string{"Root", "Info", "Encrypt"} {
		if v, ok := d[key]; ok {
			f.trailer[key] = v
		}
	}
}

// streamBody takes the declared length when the stream ends there, and looks for the end otherwise.
func streamBody(data []byte, at int, dict pdfDict) (body []byte, end int) {
	if at < len(data) && data[at] == '\r' {
		at++
	}
	if at < len(data) && data[at] == '\n' {
		at++
	}
	if n, ok := dict["Length"].(float64); ok && n >= 0 && n <= float64(len(data)-at) {
		rest := data[at+int(n):]
		if bytes.HasPrefix(bytes.TrimLeft(rest[:min(len(rest), 32)], "\r\n "), []byte("endstream")) {
			return data[at : at+int(n)], at + int(n)
		}
	}
	if i := bytes.Index(data[at:], []byte("endstream")); i >= 0 {
		return bytes.TrimRight(data[at:at+i], "\r\n"), at + i
	}
	return data[at:], len(data)
}

// decoded gives the bytes of a stream with its filters undone. Only the packing text comes in is handled. A stream used
// on many pages is opened once.
func (f *pdfFile) decoded(s *pdfStream) []byte {
	if s == nil {
		return nil
	}
	if data, ok := f.opened[s]; ok {
		return data
	}
	data := s.data
	for _, filter := range f.list(s.dict["Filter"]) {
		var r io.Reader
		switch f.resolve(filter) {
		case pdfName("FlateDecode"), pdfName("Fl"):
			z, err := zlib.NewReader(bytes.NewReader(data))
			if err != nil {
				return nil
			}
			r = z
		case pdfName("ASCII85Decode"), pdfName("A85"):
			trimmed, _, _ := bytes.Cut(bytes.TrimPrefix(bytes.TrimSpace(data), []byte("<~")), []byte("~>"))
			r = ascii85.NewDecoder(bytes.NewReader(trimmed))
		case pdfName("ASCIIHexDecode"), pdfName("AHx"):
			trimmed, _, _ := bytes.Cut(data, []byte(">"))
			r = hex.NewDecoder(bytes.NewReader(bytes.Join(bytes.Fields(trimmed), nil)))
		default:
			return nil
		}
		out, _ := io.ReadAll(io.LimitReader(r, int64(min(f.budget, maxPDFStream)))) // what came before an error still counts
		f.budget -= len(out)
		data = out
	}
	if f.budget <= 0 {
		return nil
	}
	f.opened[s] = data
	return data
}

// unpack adds the objects kept together in an object stream.
func (f *pdfFile) unpack(s *pdfStream) {
	data := f.decoded(s)
	count, _ := s.dict["N"].(float64)
	first, _ := s.dict["First"].(float64)
	if first <= 0 || first > float64(len(data)) {
		return
	}
	index := &pdfLexer{data: data[:int(first)]}
	spent := 0 // bytes gone through: offsets that overlap must not add up to much more than the stream
	for i := 0; i < int(count) && len(f.objects) < maxPDFObjects && spent <= 4*len(data); i++ {
		number, ok1 := index.next()
		offset, ok2 := index.next()
		n, isNumber := number.(float64)
		at, isOffset := offset.(float64)
		if !ok1 || !ok2 || !isNumber || !isOffset {
			return
		}
		if _, seen := f.objects[int(n)]; seen || at < 0 || first+at >= float64(len(data)) {
			continue
		}
		l := &pdfLexer{data: data, at: int(first + at)}
		if value, ok := l.next(); ok {
			f.objects[int(n)] = value
		}
		spent += l.at - int(first+at)
	}
}

func (f *pdfFile) resolve(v any) any {
	for range 8 {
		ref, ok := v.(pdfRef)
		if !ok {
			return v
		}
		v = f.objects[int(ref)]
	}
	return nil
}

func (f *pdfFile) dict(v any) pdfDict {
	switch d := f.resolve(v).(type) {
	case pdfDict:
		return d
	case *pdfStream:
		return d.dict
	}
	return nil
}

// list reads a value that may be one thing or an array of them.
func (f *pdfFile) list(v any) []any {
	switch l := f.resolve(v).(type) {
	case nil:
		return nil
	case []any:
		return l
	}
	return []any{v}
}

func (f *pdfFile) number(v any) float64 {
	n, _ := f.resolve(v).(float64)
	return n
}

type pdfPage struct {
	contents  []*pdfStream
	resources pdfDict
}

// pages lists the pages in order, each with the resources it has or inherits.
func (f *pdfFile) pages() []pdfPage {
	root := f.dict(f.trailer["Root"])
	if root == nil {
		for number := range f.objects {
			if d := f.dict(pdfRef(number)); d["Type"] == pdfName("Catalog") {
				root = d
				break
			}
		}
	}
	var out []pdfPage
	seen := map[pdfRef]bool{}
	var visit func(v any, inherited pdfDict, depth int)
	visit = func(v any, inherited pdfDict, depth int) {
		if ref, ok := v.(pdfRef); ok {
			if seen[ref] {
				return
			}
			seen[ref] = true
		}
		node := f.dict(v)
		if node == nil || depth > maxPDFDepth || len(out) >= maxPDFPages {
			return
		}
		if r := f.dict(node["Resources"]); r != nil {
			inherited = r
		}
		if kids := f.list(node["Kids"]); node["Type"] != pdfName("Page") && len(kids) > 0 {
			for _, kid := range kids {
				visit(kid, inherited, depth+1)
			}
			return
		}
		page := pdfPage{resources: inherited}
		for _, part := range f.list(node["Contents"]) {
			if s, ok := f.resolve(part).(*pdfStream); ok {
				page.contents = append(page.contents, s)
			}
		}
		out = append(out, page)
	}
	visit(root["Pages"], nil, 0)
	return out
}
