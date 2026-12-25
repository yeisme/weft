package webpage

import (
	"math"
	"strconv"
	"strings"
)

// The values of a PDF. Numbers are float64, strings keep their bytes.
type (
	pdfName    string
	pdfString  string
	pdfKeyword string
	pdfRef     int
	pdfDict    map[string]any
)

const maxPDFDepth = 64

// pdfLexer reads values and operators, of the objects of a file and of the descriptions of its pages.
type pdfLexer struct {
	data  []byte
	at    int
	depth int
}

func isPDFSpace(c byte) bool {
	return c == 0 || c == '\t' || c == '\n' || c == '\f' || c == '\r' || c == ' '
}

func isPDFDelimiter(c byte) bool { return strings.IndexByte("()<>[]{}/%", c) >= 0 }

func (l *pdfLexer) skip() {
	for l.at < len(l.data) {
		switch c := l.data[l.at]; {
		case isPDFSpace(c):
			l.at++
		case c == '%':
			for l.at < len(l.data) && l.data[l.at] != '\n' && l.data[l.at] != '\r' {
				l.at++
			}
		default:
			return
		}
	}
}

// next reads one value or operator. ok is false at the end.
func (l *pdfLexer) next() (value any, ok bool) {
	l.skip()
	if l.at >= len(l.data) {
		return nil, false
	}
	c := l.data[l.at]
	double := l.at+1 < len(l.data) && l.data[l.at+1] == c
	switch c {
	case '/':
		l.at++
		return l.name(), true
	case '(':
		l.at++
		return l.literal(), true
	case '<':
		if double {
			l.at += 2
			return l.dict(), true
		}
		l.at++
		return l.hex(), true
	case '[':
		l.at++
		return l.list("]"), true
	case '>':
		if double {
			l.at += 2
			return pdfKeyword(">>"), true
		}
		fallthrough
	case ']', ')', '{', '}':
		l.at++
		return pdfKeyword(string(c)), true
	}
	word := l.word()
	switch word {
	case "true":
		return true, true
	case "false":
		return false, true
	case "null":
		return nil, true
	}
	if n, err := strconv.ParseFloat(word, 64); err == nil && !math.IsNaN(n) && !math.IsInf(n, 0) {
		return n, true
	}
	return pdfKeyword(word), true
}

func (l *pdfLexer) word() string {
	start := l.at
	for l.at < len(l.data) && !isPDFSpace(l.data[l.at]) && !isPDFDelimiter(l.data[l.at]) {
		l.at++
	}
	return string(l.data[start:l.at])
}

func (l *pdfLexer) name() pdfName {
	word := l.word()
	if !strings.Contains(word, "#") {
		return pdfName(word)
	}
	var b strings.Builder
	for i := 0; i < len(word); i++ {
		if word[i] == '#' && i+2 < len(word) {
			if n, err := strconv.ParseUint(word[i+1:i+3], 16, 8); err == nil {
				b.WriteByte(byte(n))
				i += 2
				continue
			}
		}
		b.WriteByte(word[i])
	}
	return pdfName(b.String())
}

// list reads values until the closing mark, turning "12 0 R" into a reference.
func (l *pdfLexer) list(end pdfKeyword) []any {
	var out []any
	if l.depth++; l.depth > maxPDFDepth {
		l.at = len(l.data)
	}
	defer func() { l.depth-- }()
	for {
		v, ok := l.next()
		if !ok || v == end {
			return out
		}
		if v == pdfKeyword("R") && len(out) >= 2 {
			if n, isNumber := out[len(out)-2].(float64); isNumber {
				out = append(out[:len(out)-2], pdfRef(n))
				continue
			}
		}
		out = append(out, v)
	}
}

func (l *pdfLexer) dict() pdfDict {
	items := l.list(">>")
	d := make(pdfDict, len(items)/2)
	for i := 0; i+1 < len(items); i += 2 {
		if key, ok := items[i].(pdfName); ok {
			d[string(key)] = items[i+1]
		}
	}
	return d
}

func (l *pdfLexer) literal() pdfString {
	var b []byte
	for depth := 1; l.at < len(l.data); l.at++ {
		c := l.data[l.at]
		switch c {
		case '(':
			depth++
		case ')':
			if depth--; depth == 0 {
				l.at++
				return pdfString(b)
			}
		case '\\':
			if l.at++; l.at >= len(l.data) {
				return pdfString(b)
			}
			switch c = l.data[l.at]; c {
			case 'n':
				c = '\n'
			case 'r':
				c = '\r'
			case 't':
				c = '\t'
			case 'b':
				c = '\b'
			case 'f':
				c = '\f'
			case '\r', '\n': // a line that goes on
				if c == '\r' && l.at+1 < len(l.data) && l.data[l.at+1] == '\n' {
					l.at++
				}
				continue
			default:
				if c >= '0' && c <= '7' {
					c -= '0'
					for i := 0; i < 2 && l.at+1 < len(l.data) && l.data[l.at+1] >= '0' && l.data[l.at+1] <= '7'; i++ {
						l.at++
						c = c*8 + l.data[l.at] - '0'
					}
				}
			}
		}
		b = append(b, c)
	}
	return pdfString(b)
}

func (l *pdfLexer) hex() pdfString {
	var b []byte
	var high byte
	half := false
	for ; l.at < len(l.data); l.at++ {
		c := l.data[l.at]
		var v byte
		switch {
		case c == '>':
			l.at++
			if half {
				b = append(b, high<<4)
			}
			return pdfString(b)
		case c >= '0' && c <= '9':
			v = c - '0'
		case c >= 'a' && c <= 'f':
			v = c - 'a' + 10
		case c >= 'A' && c <= 'F':
			v = c - 'A' + 10
		default:
			continue
		}
		if half {
			b = append(b, high<<4|v)
		} else {
			high = v
		}
		half = !half
	}
	return pdfString(b)
}
