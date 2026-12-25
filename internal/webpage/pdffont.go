package webpage

import (
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"

	"golang.org/x/text/encoding"
	"golang.org/x/text/encoding/charmap"
	"golang.org/x/text/encoding/japanese"
	"golang.org/x/text/encoding/korean"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/encoding/traditionalchinese"
	"golang.org/x/text/unicode/norm"
)

// pdfFont turns the bytes of a shown string into characters and says how far each moves.
type pdfFont struct {
	codeBytes int               // bytes of one code: 2 for most composite fonts
	unicode   map[int]string    // from the font's ToUnicode map
	simple    map[byte]string   // from the encoding of a one-byte font
	legacy    encoding.Encoding // composite fonts that use a national character set
	ucs       bool              // composite fonts whose codes are Unicode
	widths    map[int]float64   // in thousandths of the size
	width     float64           // of codes widths says nothing about
	measured  bool              // widths come from the file, so gaps between words can be trusted
}

type glyph struct {
	text  string
	width float64
	space bool // the one-byte code 32, to which word spacing applies
}

const maxCMapEntries = 1 << 17

func (f *pdfFile) font(v any) *pdfFont {
	d := f.dict(v)
	font := &pdfFont{codeBytes: 1, width: 500}
	if s, ok := f.resolve(d["ToUnicode"]).(*pdfStream); ok {
		font.unicode, font.codeBytes = parseCMap(f.decoded(s))
	}
	if d["Subtype"] == pdfName("Type0") {
		f.composite(font, d)
		return font
	}
	font.codeBytes = 1
	font.simple = f.simpleEncoding(d)
	first := int(f.number(d["FirstChar"]))
	if widths := f.list(d["Widths"]); len(widths) > 0 {
		font.widths, font.measured = map[int]float64{}, true
		for i, w := range widths {
			font.widths[first+i] = f.number(w)
		}
	}
	if missing := f.number(f.dict(d["FontDescriptor"])["MissingWidth"]); missing > 0 {
		font.width = missing
	}
	return font
}

func (f *pdfFile) composite(font *pdfFont, d pdfDict) {
	font.codeBytes, font.width = 2, 1000
	name, _ := f.resolve(d["Encoding"]).(pdfName)
	switch n := string(name); {
	case strings.Contains(n, "UCS2"), strings.Contains(n, "UTF16"):
		font.ucs = true
	case strings.HasPrefix(n, "GBK"), strings.HasPrefix(n, "GB-"), strings.HasPrefix(n, "GBpc"):
		font.legacy = simplifiedchinese.GB18030
	case strings.HasPrefix(n, "ETen"), strings.HasPrefix(n, "B5"), strings.HasPrefix(n, "HKscs"):
		font.legacy = traditionalchinese.Big5
	case strings.Contains(n, "RKSJ"):
		font.legacy = japanese.ShiftJIS
	case strings.HasPrefix(n, "KSC"):
		font.legacy = korean.EUCKR
	}
	kids := f.list(d["DescendantFonts"])
	if len(kids) == 0 {
		return
	}
	kid := f.dict(kids[0])
	if w := f.number(kid["DW"]); w > 0 {
		font.width = w
	}
	font.widths, font.measured = map[int]float64{}, true
	// W is a list of "first [w w w]" and "first last w".
	list, work := f.list(kid["W"]), maxCMapEntries
	for i := 0; i+1 < len(list) && work > 0; {
		first := int(f.number(list[i]))
		if widths, ok := f.resolve(list[i+1]).([]any); ok {
			for j, w := range widths {
				font.widths[first+j] = f.number(w)
			}
			i += 2
			continue
		}
		if i+2 >= len(list) {
			break
		}
		last, w := int(f.number(list[i+1])), f.number(list[i+2])
		for c := first; c <= last && c-first < 65536 && work > 0; c++ {
			font.widths[c] = w
			work--
		}
		i += 3
	}
}

// parseCMap reads which text each code of a font stands for.
func parseCMap(data []byte) (codes map[int]string, codeBytes int) {
	codes, codeBytes = map[int]string{}, 1
	l := &pdfLexer{data: data}
	var operands []any
	work := 2 * maxCMapEntries // ranges may overlap: what counts is the codes gone through, not the codes kept
	number := func(s pdfString) int {
		n := 0
		for _, b := range []byte(s) {
			n = n<<8 | int(b)
		}
		return n
	}
	for {
		v, ok := l.next()
		if !ok || len(codes) >= maxCMapEntries || work <= 0 {
			return codes, codeBytes
		}
		switch v {
		case pdfKeyword("begincodespacerange"), pdfKeyword("beginbfchar"), pdfKeyword("beginbfrange"):
			operands = operands[:0]
		case pdfKeyword("endcodespacerange"):
			for _, o := range operands {
				if s, ok := o.(pdfString); ok {
					codeBytes = max(codeBytes, len(s))
				}
			}
		case pdfKeyword("endbfchar"):
			for i := 0; i+1 < len(operands); i += 2 {
				from, ok1 := operands[i].(pdfString)
				to, ok2 := operands[i+1].(pdfString)
				if ok1 && ok2 {
					codes[number(from)] = utf16Text([]byte(to))
				}
			}
		case pdfKeyword("endbfrange"):
			for i := 0; i+2 < len(operands); i += 3 {
				from, ok1 := operands[i].(pdfString)
				to, ok2 := operands[i+1].(pdfString)
				if !ok1 || !ok2 {
					continue
				}
				first, last := number(from), number(to)
				switch dst := operands[i+2].(type) {
				case []any:
					for j, item := range dst {
						if s, ok := item.(pdfString); ok && first+j <= last {
							codes[first+j] = utf16Text([]byte(s))
						}
					}
				case pdfString:
					units := []byte(dst)
					for c := first; c <= last && c-first < 65536 && len(units) >= 2 && work > 0; c++ {
						work--
						codes[c] = utf16Text(units)
						units = append([]byte(nil), units...)
						next := int(units[len(units)-2])<<8 | int(units[len(units)-1]) + 1
						units[len(units)-2], units[len(units)-1] = byte(next>>8), byte(next)
					}
				}
			}
		default:
			operands = append(operands, v)
		}
	}
}

func utf16Text(b []byte) string {
	if len(b) == 1 {
		return string(rune(b[0]))
	}
	units := make([]uint16, len(b)/2)
	for i := range units {
		units[i] = uint16(b[2*i])<<8 | uint16(b[2*i+1])
	}
	return string(utf16.Decode(units))
}

// pdfText reads a text string, such as a title: UTF-16 or UTF-8 by its mark, otherwise close to Latin-1.
func pdfText(v any) string {
	s, _ := v.(pdfString)
	b := []byte(s)
	switch {
	case len(b) >= 2 && b[0] == 0xfe && b[1] == 0xff:
		return utf16Text(b[2:])
	case len(b) >= 3 && b[0] == 0xef && b[1] == 0xbb && b[2] == 0xbf:
		return string(b[3:])
	case utf8.Valid(b):
		return string(b)
	}
	out, _ := charmap.Windows1252.NewDecoder().Bytes(b)
	return string(out)
}

// simpleEncoding maps the 256 codes of a one-byte font that has no ToUnicode map.
func (f *pdfFile) simpleEncoding(d pdfDict) map[byte]string {
	base := charmap.Windows1252
	var differences []any
	switch e := f.resolve(d["Encoding"]).(type) {
	case pdfName:
		if e == "MacRomanEncoding" {
			base = charmap.Macintosh
		}
	case pdfDict:
		if f.resolve(e["BaseEncoding"]) == pdfName("MacRomanEncoding") {
			base = charmap.Macintosh
		}
		differences = f.list(e["Differences"])
	}
	out := make(map[byte]string, 256)
	for c := range 256 {
		if r := base.DecodeByte(byte(c)); r != utf8.RuneError && r >= 0x20 {
			out[byte(c)] = string(r)
		}
	}
	code := 0
	for _, item := range differences {
		switch v := f.resolve(item).(type) {
		case float64:
			code = int(v)
		case pdfName:
			if code >= 0 && code < 256 {
				out[byte(code)] = glyphText(string(v))
			}
			code++
		}
	}
	return out
}

var accents = map[string]string{"acute": "\u0301", "grave": "\u0300", "circumflex": "\u0302", "dieresis": "\u0308", "tilde": "\u0303",
	"ring": "\u030a", "cedilla": "\u0327", "caron": "\u030c", "macron": "\u0304", "breve": "\u0306", "ogonek": "\u0328", "dotaccent": "\u0307"}

var glyphNames = func() map[string]string {
	out := map[string]string{"fi": "fi", "fl": "fl", "ff": "ff", "ffi": "ffi", "ffl": "ffl"}
	const names = "space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma " +
		"hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at " +
		"bracketleft backslash bracketright asciicircum underscore grave braceleft bar braceright asciitilde quoteleft quoteright " +
		"quotedblleft quotedblright endash emdash bullet ellipsis dagger daggerdbl section paragraph copyright registered trademark " +
		"degree periodcentered guillemotleft guillemotright guilsinglleft guilsinglright quotesinglbase quotedblbase minus multiply " +
		"divide Euro sterling yen cent germandbls ae oe AE OE oslash Oslash exclamdown questiondown dotlessi"
	const runes = " !\"#$%&'()*+,-./0123456789:;<=>?@[\\]^_`{|}~‘’“”–—•…†‡§¶©®™°·«»‹›‚„−×÷€£¥¢ßæœÆŒøØ¡¿ı"
	chars := []rune(runes)
	for i, name := range strings.Fields(names) {
		out[name] = string(chars[i])
	}
	return out
}()

// glyphText reads the name a font gives a character.
func glyphText(name string) string {
	name, _, _ = strings.Cut(name, ".")
	if s, ok := glyphNames[name]; ok {
		return s
	}
	if len(name) == 1 {
		return name
	}
	for _, prefix := range []string{"uni", "u"} {
		if hex, ok := strings.CutPrefix(name, prefix); ok && len(hex) >= 4 && len(hex) <= 6 {
			if n, err := strconv.ParseUint(hex, 16, 32); err == nil && n <= unicode.MaxRune {
				return string(rune(n))
			}
		}
	}
	if len(name) > 1 {
		if mark, ok := accents[name[1:]]; ok {
			return norm.NFC.String(name[:1] + mark)
		}
	}
	return ""
}

func (font *pdfFont) widthOf(code int) float64 {
	if w, ok := font.widths[code]; ok {
		return w
	}
	return font.width
}

func (font *pdfFont) glyphs(s pdfString) []glyph {
	b := []byte(s)
	if font.legacy != nil && font.unicode == nil {
		var out []glyph
		for _, r := range decodeWith(font.legacy, b) {
			width := 1000.0
			if r < 0x80 {
				width = 500
			}
			out = append(out, glyph{text: string(r), width: width})
		}
		return out
	}
	step := max(1, font.codeBytes)
	out := make([]glyph, 0, len(b)/step)
	for i := 0; i+step <= len(b); i += step {
		code := 0
		for _, c := range b[i : i+step] {
			code = code<<8 | int(c)
		}
		text, known := font.unicode[code]
		if !known {
			switch {
			case font.ucs:
				text = string(rune(code))
			case step == 1:
				text = font.simple[byte(code)]
			}
		}
		out = append(out, glyph{text: text, width: font.widthOf(code), space: step == 1 && code == 32})
	}
	return out
}
