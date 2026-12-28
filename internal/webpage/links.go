package webpage

import (
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

const maxLinkText = 120

// pageLinks gathers the addresses a page points to, in the order its words name them.
type pageLinks struct {
	base  *url.URL
	self  string // Key of the page itself
	host  string // without www.
	front bool   // the page is the site's front page
	list  []Link
	at    map[string]int
}

func newPageLinks(page, base *url.URL) *pageLinks {
	front := (page.Path == "" || page.Path == "/") && page.RawQuery == "" && page.Fragment == ""
	return &pageLinks{base: base, self: Key(page.String()), host: hostName(page), front: front, at: map[string]int{}}
}

func hostName(u *url.URL) string { return strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.") }

// resolve gives the address a reference on this page leads to, or "" when it is not one Weft would open.
func (p *pageLinks) resolve(ref string) string {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return ""
	}
	u, err := url.Parse(strings.ReplaceAll(ref, " ", "%20"))
	if err != nil {
		return ""
	}
	address, err := Normalize(p.base.ResolveReference(u).String())
	if err != nil || strings.Contains(address, "/cdn-cgi/l/email-protection") {
		return ""
	}
	return address
}

func (p *pageLinks) isSelf(address string) bool { return Key(address) == p.self }

func (p *pageLinks) add(address, text string) {
	if address == "" || p.isSelf(address) {
		return
	}
	text = clip(oneLine(text), maxLinkText)
	key := Key(address)
	if i, ok := p.at[key]; ok {
		if p.list[i].Text == "" {
			p.list[i].Text = text
		}
		return
	}
	u, err := url.Parse(address)
	if err != nil {
		return
	}
	p.at[key] = len(p.list)
	p.list = append(p.list, Link{URL: address, Text: text, SameSite: hostName(u) == p.host})
}

// addRest adds what the menus, footers and the like of a page link to, after the links of its content.
func (p *pageLinks) addRest(doc *html.Node) {
	walk(doc, func(n *html.Node) bool {
		switch n.DataAtom {
		case atom.Template, atom.Script, atom.Style:
			return false
		case atom.A:
			text := textOf(n)
			if text == "" {
				text = attr(n, "aria-label") + attr(n, "title")
			}
			if img := find(n, func(e *html.Node) bool { return e.DataAtom == atom.Img }); text == "" && img != nil {
				text = attr(img, "alt")
			}
			p.add(p.resolve(attr(n, "href")), text)
		}
		return true
	})
}

// done returns the links that say something.
func (p *pageLinks) done() []Link {
	var out []Link
	for _, l := range p.list {
		if l.Text != "" && len(out) < MaxLinks {
			out = append(out, l)
		}
	}
	return out
}

func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return strings.TrimSpace(string([]rune(s)[:n]))
}

func (r *renderer) link(c *collector, n *html.Node) {
	if r.sift.wiki && strings.Contains(attr(n, "href"), "redlink=1") { // to an article nobody has written yet
		r.children(c, n)
		return
	}
	if r.picture != nil && textOf(n) == "" && contains(n, r.picture) { // to a larger copy of the picture, or to a page about it
		r.children(c, n)
		return
	}
	// Two links with nothing between them are two things, not one word.
	if before := n.PrevSibling; before != nil && before.DataAtom == atom.A {
		c.line.space = true
	}
	address := r.page.resolve(attr(n, "href"))
	name := attr(n, "aria-label")
	if name == "" {
		name = attr(n, "title")
	}
	was, words := r.inLink, r.linkWords
	r.inLink, r.linkWords = true, strings.ToLower(textOf(n))
	var sub collector
	r.children(&sub, n)
	r.inLink, r.linkWords = was, words
	shown := r.shownText(n)
	if shown == "" {
		shown = name
	}
	if len(sub.blocks) > 0 {
		sub.flush()
		r.card(c, sub.blocks, address, shown)
		return
	}
	lead, trail := sub.line.lead, sub.line.space
	text := oneLine(strings.ReplaceAll(sub.line.take(), "  \n", " "))
	if strings.Trim(text, permalinkMarks) == "" { // nothing, or only the sign that marks a heading's own address
		r.page.add(address, name)
		c.around("", lead, trail)
		return
	}
	r.page.add(address, shown)
	if address != "" && !r.page.isSelf(address) {
		r.linkRunes += utf8.RuneCountInString(shown)
		text = markdownLink(text, address)
	}
	c.around(text, lead, trail)
}

// shownText is what an element shows, as words without marks: its text and the descriptions of its pictures.
func (r *renderer) shownText(n *html.Node) string {
	said := strings.ToLower(textOf(n))
	var b strings.Builder
	walk(n, func(c *html.Node) bool {
		switch {
		case c.Type == html.TextNode:
			b.WriteString(c.Data)
		case c != n && r.sift.drop(c):
			return false
		case c.DataAtom == atom.Img:
			if alt := oneLine(attr(c, "alt")); meaningfulAlt(alt) && !strings.Contains(said, strings.ToLower(alt)) {
				b.WriteString(" " + alt + " ")
			}
		case c.DataAtom == atom.Br || c.DataAtom == atom.Div || c.DataAtom == atom.P || c.DataAtom == atom.Li || isHeading(c):
			b.WriteByte(' ')
		}
		return true
	})
	return oneLine(b.String())
}

// card is a link around a whole block. Its words stay as they are and its title carries the link: brackets around several
// paragraphs would be neither Markdown nor readable.
func (r *renderer) card(c *collector, blocks []block, address, words string) {
	title := -1
	for i, b := range blocks {
		if b.kind == headingBlock && title < 0 {
			title = i
		}
	}
	for i, b := range blocks {
		if title < 0 && b.kind == paragraph && !strings.HasPrefix(b.md, "![") {
			title = i
		}
	}
	if title >= 0 { // a card's picture is often described with the card's own title
		same := plain(blocks[title].md)
		kept := blocks[:0:0]
		for i, b := range blocks {
			if i == title || !strings.EqualFold(plain(b.md), same) {
				kept = append(kept, b)
			}
			if i == title {
				title = len(kept) - 1
			}
		}
		blocks = kept
	}
	r.page.add(address, words)
	if address != "" && !r.page.isSelf(address) && title >= 0 {
		r.linkRunes += utf8.RuneCountInString(words)
		b := &blocks[title]
		if b.kind == headingBlock {
			b.md = strings.Repeat("#", b.level) + " " + markdownLink(b.title, address)
		} else {
			first, rest, more := strings.Cut(b.md, "  \n")
			b.md = markdownLink(first, address)
			if more {
				b.md += "  \n" + rest
			}
		}
	}
	c.flush()
	c.blocks = append(c.blocks, blocks...)
	// A card without a line of its own to carry the link, such as one that is a list, has it after what it shows.
	if title < 0 && address != "" && !r.page.isSelf(address) {
		if words == "" {
			words = address
		}
		r.linkRunes += utf8.RuneCountInString(words)
		c.blocks = append(c.blocks, block{md: markdownLink(clip(words, maxLinkText), address)})
	}
}

var (
	linkInText = regexp.MustCompile(`!?\[([^\]]*)\]\([^)]*\)`)
	marks      = strings.NewReplacer("**", "", "~~", "", "`", "", "  \n", " ", `\`, "")
)

// plain is Markdown as words only.
func plain(md string) string {
	return strings.TrimSpace(strings.TrimLeft(marks.Replace(linkInText.ReplaceAllString(md, "$1")), "#>- "))
}

var bracketsInLabel = strings.NewReplacer("![", "(", "[", "(", "]", ")")

// MarkdownLink is a link to an address, by words that may hold anything.
func MarkdownLink(text, address string) string { return markdownLink(oneLine(guardStarts(text)), address) }

// markdownLink writes brackets in the words as parentheses and in the address as escapes, which every reader of Markdown
// understands.
func markdownLink(text, address string) string {
	return "[" + bracketsInLabel.Replace(text) + "](" + markdownAddress(address) + ")"
}

var addressEscapes = strings.NewReplacer("(", "%28", ")", "%29", " ", "%20", "<", "%3C", ">", "%3E")

func markdownAddress(address string) string { return addressEscapes.Replace(address) }

var (
	genericAlt = wordSet("image img photo picture pic logo icon avatar thumbnail thumb banner cover hero screenshot illustration " +
		"graphic background placeholder spinner loading arrow 图 图片 照片 图像 封面 头像 缩略图 插图 配图 海报 图标 标志 画像 写真")
	fileName = regexp.MustCompile(`(?i)\.(jpe?g|png|gif|webp|svg|avif|bmp|tiff?|heic)$`)
)

// meaningfulAlt says that the words beside a picture tell a reader something.
func meaningfulAlt(alt string) bool {
	return utf8.RuneCountInString(alt) > 1 && !genericAlt[strings.ToLower(alt)] && !fileName.MatchString(alt) &&
		!strings.Contains(alt, "://") && strings.ContainsFunc(alt, unicode.IsLetter)
}

// pictureOf is the one picture of a figure that has words under it. It belongs to what the page says, described or not.
func (r *renderer) pictureOf(figure *html.Node) *html.Node {
	var pictures []*html.Node
	captioned := false
	walk(figure, func(n *html.Node) bool {
		if n != figure && r.sift.drop(n) {
			return false
		}
		captioned = captioned || n.DataAtom == atom.Figcaption && textOf(n) != ""
		if n.DataAtom == atom.Img {
			pictures = append(pictures, n)
		}
		return true
	})
	if len(pictures) != 1 || !captioned {
		return nil
	}
	return pictures[0]
}

func (r *renderer) image(c *collector, n *html.Node) {
	alt := oneLine(attr(n, "alt"))
	if utf8.RuneCountInString(alt) == 1 && !strings.ContainsFunc(alt, unicode.IsLetter) {
		c.line.text(alt) // emoji drawn as pictures
		return
	}
	width, height := pixels(n, "width"), pixels(n, "height")
	if width > 0 && width <= 32 && height <= 32 {
		return
	}
	if !meaningfulAlt(alt) {
		if n != r.picture {
			return
		}
		alt = ""
	}
	if r.inLink { // unless the link says it already
		if !strings.Contains(r.linkWords, strings.ToLower(alt)) {
			c.line.space = true
			c.line.text(alt)
			c.line.space = true
		}
		return
	}
	address := r.page.resolve(imageSource(n))
	if address == "" {
		return
	}
	if r.cover == "" && width >= 400 && (height == 0 || height >= 200) {
		r.cover = address
	}
	c.line.mark("!" + markdownLink(alt, address))
}

func pixels(n *html.Node, name string) int {
	v, err := strconv.Atoi(strings.TrimSuffix(attr(n, name), "px"))
	if err != nil {
		return 0
	}
	return v
}

// imageSource is the picture an img shows, also when it is only loaded once it is scrolled into view.
func imageSource(n *html.Node) string {
	for _, name := range []string{"src", "data-src", "data-original", "data-lazy-src"} {
		if v := strings.TrimSpace(attr(n, name)); v != "" && !strings.HasPrefix(v, "data:") {
			return v
		}
	}
	for _, name := range []string{"srcset", "data-srcset"} {
		if fields := strings.Fields(attr(n, name)); len(fields) > 0 && !strings.HasPrefix(fields[0], "data:") {
			return strings.TrimSuffix(fields[0], ",")
		}
	}
	return ""
}
