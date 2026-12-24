package preview

import (
	"bytes"
	"encoding/xml"
	"net/url"
	"path"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

func docInt(s string) int {
	n, e := strconv.Atoi(s)
	if e != nil {
		return 0
	}
	return n
}

type docTag struct {
	name  string
	attrs []xml.Attr
	text  string
	end   bool
}

func (t docTag) attr(key string) string {
	for _, a := range t.attrs {
		if a.Name.Local == key {
			return a.Value
		}
	}
	return ""
}

// Character data carries its enclosing tag. Hidden revisions never reach readers.
func docXML(data []byte, visit func(docTag)) {
	d := xml.NewDecoder(bytes.NewReader(data))
	var stack []string
	skip := 0
	for {
		token, e := d.Token()
		if e != nil {
			return
		}
		switch v := token.(type) {
		case xml.StartElement:
			if len(stack) >= 96 {
				return
			}
			name := v.Name.Local
			stack = append(stack, name)
			if skip > 0 {
				continue
			}
			switch name {
			case "del", "delText", "moveFrom", "annotation", "comment", "tracked-changes", "deletion", "notes", "rPh":
				skip = len(stack)
				continue
			}
			visit(docTag{name: name, attrs: v.Attr})
		case xml.EndElement:
			if skip == 0 {
				visit(docTag{name: v.Name.Local, end: true})
			} else if skip == len(stack) {
				skip = 0
			}
			stack = stack[:len(stack)-1]
		case xml.CharData:
			if skip == 0 && len(stack) > 0 && len(v) > 0 {
				visit(docTag{name: stack[len(stack)-1], text: string(v)})
			}
		}
	}
}
func docProperties(d []byte, out *Result) {
	docXML(d, func(t docTag) {
		if t.text == "" {
			return
		}
		switch t.name {
		case "title":
			out.Facts.Title = clipUTF8(strings.TrimSpace(t.text), 4096)
		case "creator", "initial-creator":
			out.Facts.Author = clipUTF8(strings.TrimSpace(t.text), 4096)
		}
	})
}
func docWords(s string) int {
	count := 0
	word := false
	for _, r := range s {
		if unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul) {
			count++
			word = false
		} else if unicode.IsLetter(r) || unicode.IsDigit(r) {
			if !word {
				count++
			}
			word = true
		} else if r != '\'' && r != '’' && !unicode.IsMark(r) {
			word = false
		}
	}
	return count
}
func docParagraphs(data []byte, out *Result) string {
	var b bytes.Buffer
	para := 0
	docXML(data, func(t docTag) {
		if t.name == "page" && !t.end && t.text == "" && out.Facts.Slides < MaxEntries {
			out.Facts.Slides++
		}
		if b.Len() >= MaxText {
			return
		}
		if t.text != "" {
			if t.name == "t" || para > 0 && (t.name == "p" || t.name == "h" || t.name == "span" || t.name == "a") {
				b.WriteString(t.text)
			}
			return
		}
		if t.end {
			switch t.name {
			case "p", "h":
				para--
				b.WriteByte('\n')
			case "tc", "table-cell":
				b.Truncate(len(bytes.TrimRight(b.Bytes(), "\n")))
				b.WriteByte('\t')
			case "tr", "table-row":
				b.Truncate(len(bytes.TrimRight(b.Bytes(), "\t")))
				b.WriteByte('\n')
			case "page":
				b.WriteByte('\n')
			}
			return
		}
		switch t.name {
		case "p", "h":
			para++
		case "br", "cr", "line-break":
			b.WriteByte('\n')
		case "tab":
			b.WriteByte('\t')
		case "s":
			if para > 0 {
				b.WriteString(strings.Repeat(" ", min(1024, max(1, docInt(t.attr("c"))))))
			}
		}
	})
	return strings.TrimSpace(b.String())
}
func docRelations(p docParts, dir, file string) map[string]string {
	rel := map[string]string{}
	docXML(p.get(dir+"/_rels/"+file+".rels"), func(t docTag) {
		if t.name != "Relationship" || t.end || len(rel) >= MaxEntries {
			return
		}
		target := t.attr("Target")
		if strings.HasPrefix(target, "/") {
			target = target[1:]
		} else {
			target = path.Join(dir, target)
		}
		rel[t.attr("Id")] = target
	})
	return rel
}
func docPresentation(p docParts) {
	rel := docRelations(p, "ppt", "presentation.xml")
	var slides []string
	docXML(p.get("ppt/presentation.xml"), func(t docTag) {
		if t.name == "sldId" && !t.end && len(slides) < MaxEntries {
			for _, a := range t.attrs {
				if a.Name.Local == "id" && rel[a.Value] != "" {
					slides = append(slides, rel[a.Value])
					break
				}
			}
		}
	})
	if len(slides) == 0 {
		const prefix = "ppt/slides/slide"
		index := func(s string) int { return docInt(strings.TrimSuffix(strings.TrimPrefix(s, prefix), ".xml")) }
		for _, s := range p.names {
			if strings.HasPrefix(s, prefix) && strings.HasSuffix(s, ".xml") && index(s) > 0 {
				slides = append(slides, s)
			}
		}
		sort.Slice(slides, func(i, j int) bool { return index(slides[i]) < index(slides[j]) })
	}
	p.out.Facts.Slides = len(slides)
	var b strings.Builder
	for _, s := range slides {
		if b.Len() >= MaxText {
			break
		}
		b.WriteString(docParagraphs(p.get(s), p.out))
		b.WriteString("\n\n")
	}
	p.out.Text = strings.TrimSpace(b.String())
}
func docEPUB(p docParts, m *Maker) {
	opf := ""
	docXML(p.get("META-INF/container.xml"), func(t docTag) {
		if t.name == "rootfile" && opf == "" {
			opf = t.attr("full-path")
		}
	})
	if opf == "" {
		for _, n := range p.names {
			if strings.HasSuffix(n, ".opf") {
				opf = n
				break
			}
		}
	}
	data := p.get(opf)
	docProperties(data, p.out)
	items := map[string]string{}
	var spine, pics []string
	var cover, id string
	docXML(data, func(t docTag) {
		if t.end || t.text != "" {
			return
		}
		switch t.name {
		case "meta":
			if t.attr("name") == "cover" {
				id = t.attr("content")
			}
		case "item":
			if len(items) >= MaxEntries || len(pics) >= MaxEntries {
				return
			}
			href, _ := url.PathUnescape(strings.SplitN(t.attr("href"), "#", 2)[0])
			name := path.Join(path.Dir(opf), href)
			items[t.attr("id")] = name
			if strings.Contains(t.attr("properties"), "cover-image") {
				cover = name
			}
			if strings.HasPrefix(t.attr("media-type"), "image/") {
				pics = append(pics, name)
			}
		case "itemref":
			if len(spine) < MaxEntries {
				spine = append(spine, t.attr("idref"))
			}
		}
	})
	for _, name := range append([]string{cover, items[id]}, pics...) {
		if name != "" && docPicture(m, p.out, p.get(name), "embedded") {
			break
		}
	}
	if p.out.Image == nil {
		for _, name := range p.names {
			switch strings.ToLower(path.Ext(name)) {
			case ".png", ".jpeg", ".jpg", ".webp", ".gif":
				if docPicture(m, p.out, p.get(name), "embedded") {
					break
				}
			}
			if p.out.Image != nil {
				break
			}
		}
	}
	var b strings.Builder
	for _, ref := range spine {
		if b.Len() >= MaxText {
			break
		}
		_, s := docHTML(string(p.get(items[ref])))
		b.WriteString(s)
		b.WriteByte('\n')
	}
	p.out.Text = strings.TrimSpace(b.String())
}
