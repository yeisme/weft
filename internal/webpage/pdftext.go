package webpage

import (
	"cmp"
	"math"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// pdfLine is words that stand on one line of a page.
type pdfLine struct {
	b               strings.Builder
	x0, x1, y, size float64
	margin          float64 // the right margin of its column
}

// show puts text that starts at x0, y and ends at x1 where it belongs.
func (r *pdfReading) show(text string, x0, x1, y, size float64, measured bool) {
	if strings.TrimFunc(text, unicode.IsSpace) == "" {
		return
	}
	var line *pdfLine
	if n := len(r.lines); n > 0 && math.Abs(r.lines[n-1].y-y) < 0.45*max(size, r.lines[n-1].size) {
		line = r.lines[n-1]
	}
	if line == nil {
		line = &pdfLine{x0: x0, x1: x0, y: y, size: size}
		r.lines = append(r.lines, line)
	} else {
		gap := x0 - line.x1
		far := 0.15 * size
		if !measured {
			far = 0.4 * size
		}
		last, _ := utf8.DecodeLastRuneInString(line.b.String())
		first, _ := utf8.DecodeRuneInString(text)
		if (gap > far || x0 < line.x0-size) && !unicode.IsSpace(last) && !unicode.IsSpace(first) && !(isCJK(last) && isCJK(first) && gap < size) {
			line.b.WriteByte(' ')
		}
		line.size = max(line.size, size)
	}
	line.b.WriteString(text)
	line.x1 = max(x1, line.x1)
	r.written += utf8.RuneCountInString(text)
}

// leftByPrograms are titles that say how a file was made and not what it is.
var leftByPrograms = regexp.MustCompile(`(?i)^(microsoft (word|powerpoint|excel) - |powerpoint presentation$|untitled|无标题|未命名)`)

// titleOnPage is the largest text of the first page, when it stands out from the rest. Many files carry no title besides.
func titleOnPage(lines []*pdfLine) string {
	upright := slices.DeleteFunc(slices.Clone(lines), func(l *pdfLine) bool { return l.x1-l.x0 < l.size }) // a stamp along the edge
	written := map[int]int{}                                                                               // characters of each size
	usual := 0
	for _, l := range upright {
		size := int(math.Round(l.size))
		if written[size] += utf8.RuneCountInString(l.b.String()); written[size] > written[usual] {
			usual = size
		}
	}
	first := -1
	for i, l := range upright {
		if l.size > 1.2*float64(usual) && (first < 0 || l.size > 1.05*upright[first].size) {
			first = i
		}
	}
	if first < 0 {
		return ""
	}
	var title strings.Builder
	title.WriteString(oneLine(upright[first].b.String()))
	for i := first + 1; i < len(upright); i++ { // a long title runs over several lines
		before, line := upright[i-1], upright[i]
		if math.Abs(line.size-before.size) > 0.05*before.size || math.Abs(line.y-before.y) > 1.7*line.size {
			break
		}
		join(&title, oneLine(line.b.String()))
	}
	if words := title.String(); meaningfulAlt(words) && utf8.RuneCountInString(words) <= 200 {
		return words
	}
	return ""
}

func isCJK(r rune) bool {
	return unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul) || r >= 0x3000 && r <= 0x303f || r >= 0xff00 && r <= 0xff60
}

// cleanPDFText drops what cannot be seen and writes the look-alikes some fonts give back as the characters meant.
func cleanPDFText(s string) string {
	var b strings.Builder
	for _, c := range s {
		switch {
		case c == '\u00a0' || c == '\t' || c == '\n' || c == '\r':
			b.WriteByte(' ')
		case c < 0x20 || c == 0xfeff || c == 0xad || c == 0x200b || c == utf8.RuneError || unicode.Is(unicode.Co, c):
		case c >= 0x2f00 && c <= 0x2fdf || c >= 0xf900 && c <= 0xfaff || c >= 0xfb00 && c <= 0xfb06: // radicals and ligatures
			b.WriteString(norm.NFKC.String(string(c)))
		default:
			b.WriteRune(c)
		}
	}
	return b.String()
}

// setMargins notes for every line the right margin of its column, judged over the whole document: the widest edge that a
// second line comes close to. One line that sticks out, such as text the program did not wrap, does not move it.
func setMargins(pages [][]*pdfLine) {
	all := slices.Concat(pages...)
	slices.SortStableFunc(all, func(a, b *pdfLine) int { return cmp.Compare(a.x0, b.x0) })
	for start, end := 0, 0; start < len(all); start = end {
		var edges []float64
		for end = start; end < len(all) && (end == start || all[end].x0-all[start].x0 < 3*all[start].size); end++ {
			edges = append(edges, all[end].x1)
		}
		slices.Sort(edges)
		margin := edges[len(edges)-1]
		for i := len(edges) - 1; i > 0; i-- {
			if edges[i-1] >= 0.95*edges[i] {
				margin = edges[i]
				break
			}
		}
		for _, line := range all[start:end] {
			line.margin = margin
		}
	}
}

// paragraphsOf joins the lines of one page. Lines close together belong to one paragraph; a line that runs to the right
// margin of its column goes on in the next one.
func paragraphsOf(lines []*pdfLine) []string {
	usual := usualGaps(lines)
	var out []string
	var paragraph strings.Builder
	var before *pdfLine
	for _, line := range lines {
		text := oneLine(line.b.String())
		if text == "" {
			continue
		}
		switch {
		case before == nil:
		case math.Abs(before.y-line.y) > apart(usual, max(before.size, line.size)) || math.Abs(before.size-line.size) > 0.2*before.size:
			out = append(out, paragraph.String())
			paragraph.Reset()
		case before.x1 >= 0.8*before.margin && before.x1-before.x0 >= 20*before.size: // a short line was not wrapped
			join(&paragraph, text)
			before = line
			continue
		default:
			paragraph.WriteString("  \n")
		}
		paragraph.WriteString(text)
		before = line
	}
	if paragraph.Len() > 0 {
		out = append(out, paragraph.String())
	}
	return out
}

// apart is the distance beyond which two lines of this size belong to different paragraphs. The usual spacing is never
// taken to be more than double spacing, so that a page of two lines with a blank one between is not one paragraph.
func apart(usual map[int]float64, size float64) float64 {
	return max(1.35*min(usual[int(math.Round(size))], 1.6*size), 1.2*size)
}

// join continues a paragraph with the next line: a word cut by a hyphen is put together, and Chinese needs no space.
func join(paragraph *strings.Builder, next string) {
	so := paragraph.String()
	last, size := utf8.DecodeLastRuneInString(so)
	first, _ := utf8.DecodeRuneInString(next)
	beforeLast, _ := utf8.DecodeLastRuneInString(so[:len(so)-size])
	switch {
	case last == '-' && unicode.IsLower(first) && unicode.IsLetter(beforeLast):
		paragraph.Reset()
		paragraph.WriteString(so[:len(so)-size])
	case !isCJK(last) || !isCJK(first):
		paragraph.WriteByte(' ')
	}
	paragraph.WriteString(next)
}

// usualGaps gives, for each size of text on the page, how far apart its closest lines stand: the spacing of its
// paragraphs' own lines.
func usualGaps(lines []*pdfLine) map[int]float64 {
	gaps := map[int]float64{}
	for i := 1; i < len(lines); i++ {
		above, line := lines[i-1], lines[i]
		size, gap := int(math.Round(line.size)), math.Abs(above.y-line.y)
		if int(math.Round(above.size)) == size && gap >= 0.8*line.size && (gaps[size] == 0 || gap < gaps[size]) {
			gaps[size] = gap
		}
	}
	return gaps
}
