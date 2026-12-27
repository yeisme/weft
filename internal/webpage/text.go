package webpage

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// block is one paragraph, heading, list, table, quote or piece of code of the Markdown.
type block struct {
	md    string
	title string // of a heading: what it says, without marks
	level int    // of a heading
	kind  blockKind
}

type blockKind int

const (
	paragraph blockKind = iota
	headingBlock
	listBlock
	codeBlock
	otherBlock
)

// collector gathers the blocks of one part of a page. Text goes into line until something ends the paragraph.
type collector struct {
	blocks []block
	line   inline
	flat   bool // for a place that holds one line, such as a cell of a table
}

// Links that stand together with nothing to say between them, such as a row of tags or a grid of names, read as a list.
var (
	oneLink  = regexp.MustCompile(`!?\[[^\]]*\]\([^)]*\)`)
	linksRow = regexp.MustCompile(`^(?:!?\[[^\]]*\]\([^)]*\)[\s|·•/,，、-]*){6,}$`)
)

func (c *collector) flush() {
	switch s := c.line.take(); {
	case s == "":
	case !c.flat && linksRow.MatchString(s):
		c.blocks = append(c.blocks, block{md: "- " + strings.Join(oneLink.FindAllString(s, -1), "\n- "), kind: listBlock})
	default:
		c.blocks = append(c.blocks, block{md: guardStarts(s)})
	}
}

func (c *collector) add(b block) {
	c.flush()
	c.blocks = append(c.blocks, b)
}

// inline is a paragraph being written. White space in HTML becomes one space, and only where there was some.
type inline struct {
	b     strings.Builder
	space bool // white space is waiting for the next word
	lead  bool // there was white space before the first word
}

func (l *inline) text(s string) {
	for _, r := range s {
		switch {
		case r == ' ' || r == '\n' || r == '\t' || r == '\r' || r == '\f':
			l.lead = l.lead || l.b.Len() == 0
			l.space = true
		case r == 0x200b || r == 0xfeff || r == 0xad || r < 0x20 || r >= 0x7f && r < 0xa0: // nothing to see
		default:
			l.gap()
			l.b.WriteRune(r)
		}
	}
}

func (l *inline) gap() {
	if l.space && l.b.Len() > 0 && !strings.HasSuffix(l.b.String(), "\n") {
		l.b.WriteByte(' ')
	}
	l.space = false
}

// mark writes Markdown that is ready, such as a link.
func (l *inline) mark(s string) {
	l.gap()
	l.b.WriteString(s)
}

func (l *inline) lineBreak() {
	if l.b.Len() > 0 {
		l.b.WriteString("  \n")
	}
	l.space = false
}

var manyBreaks = regexp.MustCompile(`( {2}\n){2,}`)

func (l *inline) take() string {
	s := manyBreaks.ReplaceAllString(l.b.String(), "\n\n")
	l.b.Reset()
	l.space, l.lead = false, false
	return strings.TrimSpace(s)
}

var blockStart = regexp.MustCompile("(?m)^(#{1,6} |>|<[A-Za-z/!]|```|~~~)")

// guardStarts keeps words of a page from being read as a heading, a quote or markup.
func guardStarts(s string) string {
	return blockStart.ReplaceAllString(s, `\$1`)
}

// renderer writes a part of a page as Markdown and notes the links it passes.
type renderer struct {
	sift      *sifter
	page      *pageLinks
	inLink    bool
	picture   *html.Node // the one a caption belongs to, while its figure is written
	linkWords string     // what the link being written says, in lower case
	inHeading bool
	written   int // characters of finished text, to stop near MaxText
	cut       bool
	linkRunes int // of which inside links
	cover     string
}

func (r *renderer) blocksOf(n *html.Node) []block {
	var c collector
	r.node(&c, n)
	c.flush()
	return c.blocks
}

func (r *renderer) children(c *collector, n *html.Node) {
	for child := n.FirstChild; child != nil; child = child.NextSibling {
		if r.written > MaxText {
			r.cut = true
			return
		}
		r.node(c, child)
	}
}

func (r *renderer) node(c *collector, n *html.Node) {
	switch n.Type {
	case html.TextNode:
		r.written += visibleRunes(n.Data)
		c.line.text(n.Data)
		return
	case html.ElementNode:
	default:
		r.children(c, n)
		return
	}
	if r.sift.drop(n) {
		return
	}
	c.line.space = c.line.space || labelBeside(n)
	switch n.DataAtom {
	case atom.H1, atom.H2, atom.H3, atom.H4, atom.H5, atom.H6:
		r.heading(c, n)
	case atom.Figure:
		was := r.picture
		r.picture = r.pictureOf(n)
		c.flush()
		r.children(c, n)
		c.flush()
		r.picture = was
	case atom.P, atom.Div, atom.Section, atom.Article, atom.Main, atom.Header, atom.Footer, atom.Aside,
		atom.Figcaption, atom.Center, atom.Address, atom.Details, atom.Summary, atom.Body, atom.Fieldset, atom.Legend,
		atom.Hgroup, atom.Nav, atom.Form, atom.Li, atom.Dt, atom.Dd, atom.Tr, atom.Td, atom.Th, atom.Caption:
		c.flush()
		r.children(c, n)
		c.flush()
	case atom.Br:
		c.line.lineBreak()
	case atom.Hr:
		c.add(block{md: "---", kind: otherBlock})
	case atom.Ul, atom.Ol, atom.Menu:
		r.list(c, n)
	case atom.Dl:
		r.definitions(c, n)
	case atom.Table:
		r.table(c, n)
	case atom.Pre:
		r.pre(c, n)
	case atom.Blockquote:
		r.quote(c, n)
	case atom.A:
		r.link(c, n)
	case atom.Img:
		r.image(c, n)
	case atom.Strong, atom.B:
		r.wrap(c, n, "**")
	case atom.Em, atom.I:
		r.wrap(c, n, "*")
	case atom.Del, atom.S, atom.Strike:
		r.wrap(c, n, "~~")
	case atom.Code, atom.Kbd, atom.Samp, atom.Tt:
		r.codeSpan(c, n)
	case atom.Button: // usually a control; inside a heading it is the title of a section that folds
		if r.inHeading {
			r.children(c, n)
		}
	default:
		r.children(c, n)
	}
}

// labelBeside says whether n is one of several links or labels in a row that only the style sheet keeps apart. Without
// that, "News" and "Fonts" would read "NewsFonts". Single letters and words that go on belong together.
func labelBeside(n *html.Node) bool {
	prev := n.PrevSibling
	if prev == nil || prev.DataAtom != n.DataAtom || n.DataAtom != atom.Span && n.DataAtom != atom.A || attr(prev, "class") != attr(n, "class") {
		return false
	}
	before, after := []rune(strings.TrimSpace(textContent(prev))), []rune(strings.TrimSpace(textContent(n)))
	if len(before) < 2 || len(after) < 2 {
		return false
	}
	last := before[len(before)-1]
	return (unicode.IsLower(last) || unicode.IsDigit(last)) && unicode.IsUpper(after[0])
}

// within renders what is inside an inline element on its own, so that marks can go around it.
func (r *renderer) within(n *html.Node) (blocks []block, text string, lead, trail bool) {
	var c collector
	r.children(&c, n)
	lead, trail = c.line.lead, c.line.space
	if len(c.blocks) > 0 {
		c.flush()
		return c.blocks, "", lead, trail
	}
	return nil, c.line.take(), lead, trail
}

// around puts written text into the paragraph with the white space that was around its element.
func (c *collector) around(text string, lead, trail bool) {
	if lead {
		c.line.space = true
	}
	if text != "" {
		c.line.mark(text)
	}
	if trail {
		c.line.space = true
	}
}

func (r *renderer) wrap(c *collector, n *html.Node, mark string) {
	if r.inHeading {
		r.children(c, n)
		return
	}
	blocks, text, lead, trail := r.within(n)
	if blocks != nil { // a bold box of paragraphs stays as its paragraphs
		c.flush()
		c.blocks = append(c.blocks, blocks...)
		return
	}
	// A colon or full stop goes after the closing mark: "**注意**：下面" reads as bold everywhere, "**注意：**下面" does not.
	tail := ""
	for text != "" {
		last, size := utf8.DecodeLastRuneInString(text)
		if !strings.ContainsRune(":：,，。;；、", last) {
			break
		}
		text, tail = text[:len(text)-size], string(last)+tail
	}
	if text != "" && !(strings.HasPrefix(text, mark) && strings.HasSuffix(text, mark)) {
		text = mark + text + mark
	}
	c.around(text+tail, lead, trail)
}

func (r *renderer) codeSpan(c *collector, n *html.Node) {
	raw := textContent(n)
	text := oneLine(raw)
	if text == "" {
		c.line.space = c.line.space || raw != ""
		return
	}
	r.written += utf8.RuneCountInString(text)
	fence := strings.Repeat("`", longestRun(text, '`')+1)
	if strings.HasPrefix(text, "`") || strings.HasSuffix(text, "`") {
		text = " " + text + " "
	}
	c.around(fence+text+fence, startsWithSpace(raw), endsWithSpace(raw))
}

func startsWithSpace(s string) bool { return s != "" && strings.ContainsRune(" \n\t\r\f", rune(s[0])) }

func endsWithSpace(s string) bool {
	return s != "" && strings.ContainsRune(" \n\t\r\f", rune(s[len(s)-1]))
}

func longestRun(s string, c rune) int {
	longest, run := 0, 0
	for _, r := range s {
		if r == c {
			run++
			longest = max(longest, run)
		} else {
			run = 0
		}
	}
	return longest
}

func textContent(n *html.Node) string {
	var b strings.Builder
	walk(n, func(c *html.Node) bool {
		if c.Type == html.TextNode {
			b.WriteString(c.Data)
		}
		return true
	})
	return b.String()
}

func (r *renderer) heading(c *collector, n *html.Node) {
	c.flush()
	was := r.inHeading
	r.inHeading = true
	sub := collector{flat: true}
	r.children(&sub, n)
	sub.flush()
	r.inHeading = was
	var parts []string
	for _, b := range sub.blocks {
		parts = append(parts, b.md)
	}
	text := oneLine(strings.ReplaceAll(strings.Join(parts, " "), "  \n", " "))
	title := headingWords(n)
	if headingText(n) == "" { // drawn as a picture: its description is the heading, unless it is the site's logo
		if leadsHome(n) {
			return
		}
		text = title
	}
	if text == "" || title == "" {
		return
	}
	level := int(n.Data[1] - '0')
	c.add(block{md: strings.Repeat("#", level) + " " + text, title: title, level: level, kind: headingBlock})
}
