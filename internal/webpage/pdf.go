package webpage

import (
	"bytes"
	"math"
	"net/url"
	"strings"
)

// writePDF takes the text of a PDF page by page, lines put back into paragraphs. Files are not to be trusted: one that
// trips the reader up is a file without text to take.
func writePDF(p *Page, data []byte) {
	defer func() {
		if recover() != nil {
			p.Text, p.Notice = "", NoticeUnsupported
		}
	}()
	f := readPDFFile(data)
	if _, locked := f.trailer["Encrypt"]; locked {
		p.Notice = NoticeUnsupported
		return
	}
	info := f.dict(f.trailer["Info"])
	p.Author = clip(oneLine(pdfText(f.resolve(info["Author"]))), 80)

	reader := &pdfReading{file: f, fonts: map[pdfRef]*pdfFont{}, steps: 4_000_000, input: 4 * maxPDFUnpacked}
	var pages [][]*pdfLine
	for _, page := range f.pages() {
		reader.lines = nil
		reader.run(page.contents, page.resources, identity, 0)
		pages = append(pages, reader.lines)
		if reader.written > MaxText {
			p.Truncated = true
			break
		}
	}
	p.Title = oneLine(pdfText(f.resolve(info["Title"])))
	if !meaningfulAlt(p.Title) || leftByPrograms.MatchString(p.Title) {
		p.Title = ""
		if len(pages) > 0 {
			p.Title = titleOnPage(pages[0])
		}
		if at, err := url.Parse(p.FinalURL); p.Title == "" && err == nil {
			p.Title = fileTitle(at)
		}
	}
	setMargins(pages)
	var blocks []block
	for _, lines := range pages {
		for _, text := range paragraphsOf(lines) {
			blocks = append(blocks, block{md: guardStarts(text)})
		}
	}
	text, cut := joined(blocks)
	p.Text, p.Truncated = text, p.Truncated || cut
	if p.Text == "" {
		p.Notice = NoticeUnsupported
	}
}

const maxSaved = 64

// matrix is the a b c d e f of a PDF transformation.
type matrix [6]float64

var identity = matrix{1, 0, 0, 1, 0, 0}

func (m matrix) times(n matrix) matrix {
	return matrix{m[0]*n[0] + m[1]*n[2], m[0]*n[1] + m[1]*n[3], m[2]*n[0] + m[3]*n[2], m[2]*n[1] + m[3]*n[3],
		m[4]*n[0] + m[5]*n[2] + n[4], m[4]*n[1] + m[5]*n[3] + n[5]}
}

func shift(x, y float64) matrix { return matrix{1, 0, 0, 1, x, y} }

type pdfTextState struct {
	font                                       *pdfFont
	size, charSpace, wordSpace, scale, leading float64
}

type pdfState struct {
	ctm  matrix
	text pdfTextState
}

type pdfReading struct {
	file    *pdfFile
	fonts   map[pdfRef]*pdfFont
	lines   []*pdfLine
	written int
	steps   int // operators that may still be run
	input   int // bytes of instructions that may still be gone through, forms drawn many times included

	// marked content that names the text its glyphs stand for
	marks        []bool
	replacing    int
	replacement  string
	replacedFrom *pdfLine
}

// run follows the drawing instructions of a page or of a form drawn on it, as far as they concern text.
func (r *pdfReading) run(contents []*pdfStream, resources pdfDict, ctm matrix, depth int) {
	var data []byte
	if len(contents) == 1 {
		data = r.file.decoded(contents[0])
	} else {
		for _, s := range contents {
			data = append(append(data, r.file.decoded(s)...), '\n')
		}
	}
	if r.input -= len(data) + 1; r.input < 0 {
		return
	}
	state := pdfState{ctm: ctm, text: pdfTextState{scale: 1}}
	var saved []pdfState
	tm, lineStart := identity, identity
	move := func(x, y float64) {
		lineStart = shift(x, y).times(lineStart)
		tm = lineStart
	}
	draw := func(items []any) {
		t := &state.text
		if t.font == nil {
			return
		}
		continued := false // the string goes on where the one before it in the same array ended
		for _, item := range items {
			if n, ok := item.(float64); ok {
				tm = shift(-n/1000*t.size*t.scale, 0).times(tm)
				continue
			}
			s, ok := item.(pdfString)
			if !ok {
				continue
			}
			var b strings.Builder
			advance, first, end := 0.0, -1.0, 0.0 // where the words begin and end, without the spaces around them
			for _, g := range t.font.glyphs(s) {
				b.WriteString(g.text)
				blank := g.text == " "
				if !blank && first < 0 {
					first = advance
				}
				advance += (g.width/1000*t.size + t.charSpace) * t.scale
				if g.space {
					advance += t.wordSpace * t.scale
				}
				if !blank {
					end = advance
				}
			}
			from, to := shift(max(first, 0), 0).times(tm).times(state.ctm), shift(end, 0).times(tm).times(state.ctm)
			tm = shift(advance, 0).times(tm)
			size := math.Abs(t.size) * math.Hypot(from[2], from[3])
			if r.replacing > 0 {
				if r.replacedFrom == nil {
					r.replacedFrom = &pdfLine{x0: from[4], x1: to[4], y: from[5], size: size}
				}
				r.replacedFrom.x1 = to[4]
				continue
			}
			r.show(cleanPDFText(b.String()), from[4], to[4], from[5], size, t.font.measured || continued)
			continued = true
		}
	}

	l := &pdfLexer{data: data}
	var args []any
	number := func(back int) float64 {
		if i := len(args) - back; i >= 0 {
			n, _ := args[i].(float64)
			return n
		}
		return 0
	}
	name := func(back int) pdfName {
		if i := len(args) - back; i >= 0 {
			n, _ := args[i].(pdfName)
			return n
		}
		return ""
	}
	last := func() any {
		if len(args) == 0 {
			return nil
		}
		return args[len(args)-1]
	}
	for r.written <= MaxText && r.steps > 0 {
		v, ok := l.next()
		if !ok {
			break
		}
		operator, isOperator := v.(pdfKeyword)
		if !isOperator {
			if len(args) < 32 {
				args = append(args, v)
			}
			continue
		}
		r.steps--
		switch operator {
		case "q":
			if len(saved) < maxSaved { // real pages nest a few deep
				saved = append(saved, state)
			}
		case "Q":
			if n := len(saved); n > 0 {
				state, saved = saved[n-1], saved[:n-1]
			}
		case "cm":
			state.ctm = matrix{number(6), number(5), number(4), number(3), number(2), number(1)}.times(state.ctm)
		case "BT":
			tm, lineStart = identity, identity
		case "Tf":
			state.text.size = number(1)
			state.text.font = r.font(resources, name(2))
		case "Td":
			move(number(2), number(1))
		case "TD":
			state.text.leading = -number(1)
			move(number(2), number(1))
		case "Tm":
			lineStart = matrix{number(6), number(5), number(4), number(3), number(2), number(1)}
			tm = lineStart
		case "T*":
			move(0, -state.text.leading)
		case "TL":
			state.text.leading = number(1)
		case "Tc":
			state.text.charSpace = number(1)
		case "Tw":
			state.text.wordSpace = number(1)
		case "Tz":
			state.text.scale = number(1) / 100
		case "Tj":
			draw([]any{last()})
		case "TJ":
			items, _ := last().([]any)
			draw(items)
		case "'":
			move(0, -state.text.leading)
			draw([]any{last()})
		case "\"":
			state.text.wordSpace, state.text.charSpace = number(3), number(2)
			move(0, -state.text.leading)
			draw([]any{last()})
		case "Do":
			r.form(resources, name(1), state.ctm, depth)
		case "BMC", "BDC":
			text, replaces := "", false
			if d, ok := last().(pdfDict); ok && operator == "BDC" {
				if s, ok := d["ActualText"].(pdfString); ok {
					text, replaces = pdfText(s), true
				}
			}
			r.marks = append(r.marks, replaces)
			if replaces {
				if r.replacing++; r.replacing == 1 {
					r.replacement, r.replacedFrom = text, nil
				}
			}
		case "EMC":
			if n := len(r.marks); n > 0 {
				replaces := r.marks[n-1]
				r.marks = r.marks[:n-1]
				if replaces {
					if r.replacing--; r.replacing == 0 && r.replacedFrom != nil {
						at := r.replacedFrom
						r.show(cleanPDFText(r.replacement), at.x0, at.x1, at.y, at.size, true)
					}
				}
			}
		case "ID": // the bytes of a picture, up to EI
			l.at = endOfPicture(data, l.at)
		}
		args = args[:0]
	}
}

func endOfPicture(data []byte, at int) int {
	for {
		i := bytes.Index(data[at:], []byte("EI"))
		if i < 0 {
			return len(data)
		}
		end := at + i + 2
		if i > 0 && isPDFSpace(data[at+i-1]) && (end == len(data) || isPDFSpace(data[end])) {
			return end
		}
		at = end
	}
}

func (r *pdfReading) font(resources pdfDict, name pdfName) *pdfFont {
	v := r.file.dict(resources["Font"])[string(name)]
	ref, isRef := v.(pdfRef)
	if isRef && r.fonts[ref] != nil {
		return r.fonts[ref]
	}
	font := r.file.font(v)
	if isRef {
		r.fonts[ref] = font
	}
	return font
}

// form runs a form drawn on the page, which is where many programs put their text.
func (r *pdfReading) form(resources pdfDict, name pdfName, ctm matrix, depth int) {
	s, ok := r.file.resolve(r.file.dict(resources["XObject"])[string(name)]).(*pdfStream)
	if !ok || s.dict["Subtype"] != pdfName("Form") || depth >= 6 {
		return
	}
	if m := r.file.list(s.dict["Matrix"]); len(m) == 6 {
		var own matrix
		for i := range own {
			own[i] = r.file.number(m[i])
		}
		ctm = own.times(ctm)
	}
	if own := r.file.dict(s.dict["Resources"]); own != nil {
		resources = own
	}
	r.run([]*pdfStream{s}, resources, ctm, depth+1)
}
