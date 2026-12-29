package workpage

import (
	"encoding/base64"
	"html"
	"html/template"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// The page has no scripts and asks nothing of the network, so a document is set in plain HTML once and for all. Nothing in
// it is trusted: every piece of text is escaped before a mark in it becomes a tag.

// maxDrawing is the size of a drawing in the text that still goes along.
const maxDrawing = 160 << 10

var (
	fenceRe    = regexp.MustCompile("^(```+|~~~+)\\s*([^\\s`]*)")
	headingRe  = regexp.MustCompile(`^(#{1,6})\s+(.*?)\s*#*$`)
	ruleRe     = regexp.MustCompile(`^(?:-{3,}|\*{3,}|_{3,})$`)
	itemRe     = regexp.MustCompile(`^(\s*)([-*+]|\d{1,4}[.)])\s+(?:\[([ xX])\]\s+)?(.*)$`)
	calloutRe  = regexp.MustCompile(`^\[!([A-Za-z]+)\][+-]?\s*(.*)$`)
	tableCutRe = regexp.MustCompile(`^:?-{2,}:?$`)
	noteRe     = regexp.MustCompile(`^\[\^([^\]\s]+)\]:\s*(.*)$`)
	// Signs that only mean something inside Weft: the contents, a container, a component, a comment.
	studioRe = regexp.MustCompile(`(?i)^(?:\[\[?toc\]?\]|:::.*|</?[A-Z][A-Za-z]*(?:\s[^>]*)?/?>|<!--.*-->)$`)

	codeRe     = regexp.MustCompile("`+([^`]+)`+")
	pictureRe  = regexp.MustCompile(`!\[([^\]]*)\]\([^)]*\)`)
	linkRe     = regexp.MustCompile(`@?\[([^\]]+)\]\(([^)\s]+)(?:\s+&#34;[^)]*&#34;)?\)`)
	wikiRe     = regexp.MustCompile(`!?\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]`)
	addressRe  = regexp.MustCompile(`(^|[\s(（「:：,，])(https?://[^\s<>"'）」，。；、]+[^\s<>"'）」，。；、.,;:!?)])`)
	noteMarkRe = regexp.MustCompile(`\[\^([^\]\s]+)\]`)
	formulaRe  = regexp.MustCompile(`\$([^$\s](?:[^$]*[^$\s])?)\$(\D|$)`) // not the signs of "$20 or $30"
	strongRe   = regexp.MustCompile(`(\*\*|__)([^\s*_](?:.*?[^\s])??)(\*\*|__)`)
	stressRe   = regexp.MustCompile(`(^|[^\w*])\*([^*\s](?:[^*]*[^*\s])?)\*`)
	stress2Re  = regexp.MustCompile(`(^|[^\w])_([^_\s](?:[^_]*[^_\s])?)_([^\w]|$)`)
	struckRe   = regexp.MustCompile(`~~([^~]+)~~`)
	markedRe   = regexp.MustCompile(`==([^=]+)==`)
	plainTagRe = regexp.MustCompile(`&lt;(/?(?:kbd|sub|sup|u|mark)|br ?/?)&gt;`)
	commentRe  = regexp.MustCompile(`(?s)<!--.*?-->`)
)

type prose struct {
	out   strings.Builder
	shift int // added to the level of every heading, so that the first ones stand right under the title of the page
	notes []string
	zh    bool
	held  map[string]held
}

// setProse turns a document into HTML. A first heading that only says the title again is left out.
func setProse(doc, title string, zh bool) template.HTML { return setText(doc, title, zh, nil) }

func setText(doc, title string, zh bool, with map[string]held) template.HTML {
	lines := strings.Split(withoutProperties(commentRe.ReplaceAllString(doc, "")), "\n")
	for i, line := range lines {
		if strings.TrimSpace(line) == "" {
			continue
		}
		if m := headingRe.FindStringSubmatch(strings.TrimSpace(line)); m != nil && plain(m[2]) == plain(title) {
			lines = lines[i+1:]
		}
		break
	}
	p := &prose{zh: zh, shift: 2 - topLevel(lines), held: with}
	p.blocks(lines)
	if len(p.notes) > 0 {
		p.out.WriteString("<ol class=\"notes\">" + strings.Join(p.notes, "") + "</ol>")
	}
	return template.HTML(p.out.String())
}

func endsFence(line, fence string) bool {
	end := strings.TrimSpace(line)
	return strings.HasPrefix(end, fence) && strings.Trim(end, fence[:1]) == ""
}

func topLevel(lines []string) int {
	top := 6
	eachOutside(lines, func(i int) {
		if m := headingRe.FindStringSubmatch(strings.TrimSpace(lines[i])); m != nil {
			top = min(top, len(m[1]))
		}
	})
	return top
}

// eachOutside goes through the lines that are no code.
func eachOutside(lines []string, look func(i int)) {
	fence := ""
	for i := range lines {
		line := strings.TrimSpace(lines[i])
		if m := fenceRe.FindStringSubmatch(line); m != nil && (fence == "" || endsFence(line, fence)) {
			if fence == "" {
				fence = m[1]
			} else {
				fence = ""
			}
			continue
		}
		if fence == "" {
			look(i)
		}
	}
}

func plain(s string) string {
	return strings.ToLower(strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return r
		}
		return -1
	}, s))
}

func (p *prose) blocks(lines []string) {
	for i := 0; i < len(lines); {
		line := strings.TrimSpace(lines[i])
		switch {
		case line == "" || studioRe.MatchString(line):
			i++
		case strings.HasPrefix(line, mark):
			p.out.WriteString(p.held[strings.TrimPrefix(line, mark)].html())
			i++
		case fenceRe.MatchString(line):
			i = p.fence(lines, i)
		case line == "$$" || strings.HasPrefix(line, "$$"):
			i = p.formula(lines, i)
		case headingRe.MatchString(line):
			m := headingRe.FindStringSubmatch(line)
			level := strconv.Itoa(max(2, min(5, len(m[1])+p.shift)))
			p.out.WriteString("<h" + level + ">" + inline(m[2]) + "</h" + level + ">")
			i++
		case ruleRe.MatchString(line):
			p.out.WriteString("<hr>")
			i++
		case strings.HasPrefix(line, ">"):
			i = p.quote(lines, i)
		case isTable(lines, i):
			i = p.table(lines, i)
		case itemRe.MatchString(lines[i]):
			i = p.list(lines, i)
		case noteRe.MatchString(line):
			m := noteRe.FindStringSubmatch(line)
			p.notes = append(p.notes, "<li>"+inline(m[2])+"</li>")
			i++
		default:
			i = p.paragraph(lines, i)
		}
	}
}

func (p *prose) fence(lines []string, i int) int {
	m := fenceRe.FindStringSubmatch(strings.TrimSpace(lines[i]))
	indent := len(lines[i]) - len(strings.TrimLeft(lines[i], " \t"))
	var body []string
	for i++; i < len(lines); i++ {
		if endsFence(lines[i], m[1]) {
			i++
			break
		}
		body = append(body, strings.TrimPrefix(lines[i], strings.Repeat(" ", min(indent, len(lines[i])-len(strings.TrimLeft(lines[i], " "))))))
	}
	text := strings.Join(body, "\n")
	switch strings.ToLower(m[2]) {
	case "weft-ui", "generative-ui", "weft-card", "intelligent-ui":
		p.figure(text)
	case "weft-svg", "svg":
		if strings.Contains(text, "<svg") && len(text) <= maxDrawing {
			p.out.WriteString(`<img class="drawing" alt="" src="data:image/svg+xml;base64,` + base64.StdEncoding.EncodeToString([]byte(text)) + `">`)
		}
	default:
		p.out.WriteString("<pre>" + html.EscapeString(text) + "</pre>")
	}
	return i
}

func (p *prose) formula(lines []string, i int) int {
	first := strings.TrimPrefix(strings.TrimSpace(lines[i]), "$$")
	if one, ok := strings.CutSuffix(first, "$$"); ok && one != "" {
		p.out.WriteString(`<p class="formula">` + setFormula(one) + "</p>")
		return i + 1
	}
	body := []string{first}
	for i++; i < len(lines); i++ {
		if last, ok := strings.CutSuffix(strings.TrimSpace(lines[i]), "$$"); ok {
			body = append(body, last)
			i++
			break
		}
		body = append(body, lines[i])
	}
	p.out.WriteString(`<p class="formula">` + setFormula(strings.Join(body, "\n")) + "</p>")
	return i
}

func (p *prose) quote(lines []string, i int) int {
	var inner []string
	for ; i < len(lines) && strings.HasPrefix(strings.TrimSpace(lines[i]), ">"); i++ {
		inner = append(inner, strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(lines[i]), ">"), " "))
	}
	if m := calloutRe.FindStringSubmatch(strings.TrimSpace(inner[0])); m != nil {
		p.out.WriteString(`<aside data-kind="` + html.EscapeString(strings.ToLower(m[1])) + `">`)
		if m[2] != "" {
			p.out.WriteString("<b>" + inline(m[2]) + "</b>")
		}
		p.blocks(inner[1:])
		p.out.WriteString("</aside>")
		return i
	}
	p.out.WriteString("<blockquote>")
	p.blocks(inner)
	p.out.WriteString("</blockquote>")
	return i
}

func cells(line string) []string {
	line = strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(line), "|"), "|")
	parts := strings.Split(strings.ReplaceAll(line, `\|`, "\x00"), "|")
	for i := range parts {
		parts[i] = strings.ReplaceAll(strings.TrimSpace(parts[i]), "\x00", "|")
	}
	return parts
}

func isTable(lines []string, i int) bool {
	if !strings.Contains(lines[i], "|") || i+1 >= len(lines) || !strings.Contains(lines[i+1], "|") {
		return false
	}
	for _, cell := range cells(lines[i+1]) {
		if !tableCutRe.MatchString(cell) {
			return false
		}
	}
	return true
}

func (p *prose) table(lines []string, i int) int {
	head, cut := cells(lines[i]), cells(lines[i+1])
	right := make([]bool, len(head))
	for c := range right {
		right[c] = c < len(cut) && strings.HasSuffix(cut[c], ":") && !strings.HasPrefix(cut[c], ":")
	}
	row := func(tag string, values []string) {
		p.out.WriteString("<tr>")
		for c := range head {
			value := ""
			if c < len(values) {
				value = values[c]
			}
			open := "<" + tag
			if right[c] {
				open += ` class="n"`
			}
			p.out.WriteString(open + ">" + inline(value) + "</" + tag + ">")
		}
		p.out.WriteString("</tr>")
	}
	p.out.WriteString(`<div class="wide"><table><thead>`)
	row("th", head)
	p.out.WriteString("</thead><tbody>")
	for i += 2; i < len(lines) && strings.Contains(lines[i], "|") && strings.TrimSpace(lines[i]) != ""; i++ {
		row("td", cells(lines[i]))
	}
	p.out.WriteString("</tbody></table></div>")
	return i
}

type entry struct {
	depth   int
	ordered bool
	tick    string
	text    string
	start   string
}

// list takes the lines that belong to one list, and what is written on under an entry.
func (p *prose) list(lines []string, i int) int {
	var entries []entry
	for ; i < len(lines); i++ {
		m := itemRe.FindStringSubmatch(lines[i])
		if m == nil {
			more := strings.TrimSpace(lines[i])
			if more == "" {
				if i+1 < len(lines) && itemRe.MatchString(lines[i+1]) {
					continue
				}
				break
			}
			if len(lines[i]) == len(strings.TrimLeft(lines[i], " \t")) || fenceRe.MatchString(more) {
				break
			}
			last := &entries[len(entries)-1]
			last.text = joined(last.text, more)
			continue
		}
		depth := len(strings.ReplaceAll(m[1], "\t", "    "))
		entries = append(entries, entry{depth: depth, ordered: m[2] != "-" && m[2] != "*" && m[2] != "+", tick: m[3], text: m[4], start: strings.TrimRight(m[2], ".)")})
	}
	p.entries(entries)
	return i
}

func (p *prose) entries(all []entry) {
	for i := 0; i < len(all); {
		first := all[i]
		tag := "ul"
		if first.ordered {
			tag = "ol"
		}
		open := "<" + tag
		if first.ordered && first.start != "1" {
			open += ` start="` + html.EscapeString(first.start) + `"`
		}
		if first.tick != "" {
			open += ` class="ticks"`
		}
		p.out.WriteString(open + ">")
		for i < len(all) && all[i].depth <= first.depth+1 && all[i].ordered == first.ordered {
			e := all[i]
			switch e.tick {
			case "":
				p.out.WriteString("<li>")
			case " ":
				p.out.WriteString("<li data-open>")
			default:
				p.out.WriteString("<li data-done>")
			}
			p.out.WriteString(inline(e.text))
			from := i + 1
			for i++; i < len(all) && all[i].depth > e.depth+1; i++ {
			}
			p.entries(all[from:i])
			p.out.WriteString("</li>")
		}
		p.out.WriteString("</" + tag + ">")
	}
}

func (p *prose) paragraph(lines []string, i int) int {
	text := ""
	for ; i < len(lines); i++ {
		line := strings.TrimSpace(lines[i])
		if line == "" || text != "" && (headingRe.MatchString(line) || fenceRe.MatchString(line) || strings.HasPrefix(line, ">") || itemRe.MatchString(lines[i]) || ruleRe.MatchString(line) || isTable(lines, i)) {
			break
		}
		if studioRe.MatchString(line) {
			continue
		}
		if text != "" && (strings.HasSuffix(lines[i-1], "  ") || strings.HasSuffix(lines[i-1], `\`)) {
			text = strings.TrimSuffix(text, `\`) + "<br>" + line
			continue
		}
		text = joined(text, line)
	}
	if text != "" {
		p.out.WriteString("<p>" + inline(text) + "</p>")
	}
	return i
}

// joined puts two lines of one paragraph together. Between Chinese characters there is no space.
func joined(a, b string) string {
	if a == "" || b == "" {
		return a + b
	}
	last, _ := utf8.DecodeLastRuneInString(a)
	first, _ := utf8.DecodeRuneInString(b)
	if wide(last) && wide(first) {
		return a + b
	}
	return a + " " + b
}

func wide(r rune) bool {
	return unicode.Is(unicode.Han, r) || unicode.In(r, unicode.Hiragana, unicode.Katakana) || r >= 0x3000 && r <= 0x303f || r >= 0xff00 && r <= 0xffef
}

// inline sets the marks inside one line. Code is taken out first and put back at the end, so nothing in it is a mark.
func inline(raw string) string {
	var kept []string
	keep := func(tag string) string {
		kept = append(kept, tag)
		return "\x01" + strconv.Itoa(len(kept)-1) + "\x02"
	}
	text := html.EscapeString(strings.Map(func(r rune) rune {
		if r == 1 || r == 2 {
			return -1
		}
		return r
	}, raw))
	text = codeRe.ReplaceAllStringFunc(text, func(m string) string {
		return keep("<code>" + strings.TrimSpace(strings.Trim(m, "`")) + "</code>")
	})
	for _, sign := range []string{`\*`, `\_`, "\\`", `\#`, `\[`, `\]`, `\$`, `\=`, `\~`} {
		if strings.Contains(text, sign) {
			text = strings.ReplaceAll(text, sign, keep(sign[1:]))
		}
	}
	text = plainTagRe.ReplaceAllString(text, "<$1>")
	text = pictureRe.ReplaceAllString(text, "$1")
	text = wikiRe.ReplaceAllString(text, "$1")
	text = linkRe.ReplaceAllStringFunc(text, func(m string) string {
		part := linkRe.FindStringSubmatch(m)
		if open := address(part[2]); open != "" {
			return keep(open) + part[1] + "</a>"
		}
		return part[1]
	})
	text = addressRe.ReplaceAllStringFunc(text, func(m string) string {
		part := addressRe.FindStringSubmatch(m)
		return part[1] + keep(address(part[2])+strings.TrimSuffix(strings.TrimPrefix(strings.TrimPrefix(part[2], "https://"), "http://"), "/")+"</a>")
	})
	text = noteMarkRe.ReplaceAllString(text, "<sup>$1</sup>")
	text = formulaRe.ReplaceAllStringFunc(text, func(m string) string {
		part := formulaRe.FindStringSubmatch(m)
		return keep(`<span class="formula">`+setFormula(html.UnescapeString(part[1]))+"</span>") + part[2]
	})
	text = strongRe.ReplaceAllString(text, "<b>$2</b>")
	text = stressRe.ReplaceAllString(text, "$1<em>$2</em>")
	text = stress2Re.ReplaceAllString(text, "$1<em>$2</em>$3")
	text = struckRe.ReplaceAllString(text, "<s>$1</s>")
	text = markedRe.ReplaceAllString(text, "<mark>$1</mark>")
	for i, tag := range kept {
		text = strings.ReplaceAll(text, "\x01"+strconv.Itoa(i)+"\x02", tag)
	}
	return text
}

// address opens a link that leads out, or is empty for one that leads nowhere outside Weft. The text is escaped already.
func address(to string) string {
	if !strings.HasPrefix(to, "https://") && !strings.HasPrefix(to, "http://") && !strings.HasPrefix(to, "mailto:") {
		return ""
	}
	return `<a href="` + to + `" target="_blank" rel="noopener noreferrer nofollow">`
}
