package webpage

import (
	"net/url"
	"path"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// writePage fills the page from its document. browser says the document is what a browser showed, after its scripts.
func writePage(p *Page, doc *html.Node, at *url.URL, browser bool) {
	base := at
	if element := find(doc, func(n *html.Node) bool { return n.DataAtom == atom.Base && attr(n, "href") != "" }); element != nil {
		if ref, err := url.Parse(strings.TrimSpace(attr(element, "href"))); err == nil {
			base = at.ResolveReference(ref)
		}
	}
	adoptCardLinks(doc)
	sift, links, ld := newSifter(doc), newPageLinks(at, base), jsonLD(doc)
	heading := ""
	if sift.heading != nil {
		heading = headingWords(sift.heading)
	}
	f := readFacts(doc, links, heading, ld, sift.drop)
	part, listing := sift.mainPart(doc)
	rd := &renderer{sift: sift, page: links}
	blocks := rd.blocksOf(part)
	length := blockLength(blocks)
	carried := false
	if length < 2*almostEmpty {
		if other := rd.carried(doc, ld); blockLength(other) > max(almostEmpty, 2*length) {
			blocks, carried = other, true
		}
	}
	// Many older pages give the site's name the top heading. It is not the heading of what they say.
	if sift.heading != nil && !contains(part, sift.heading) && sameName(heading, f.site, links.host) {
		heading = ""
	}
	if blocks = dropLogo(trimRules(dropRepeats(blocks)), links, f.site); len(blocks) > 0 {
		blocks = withHeading(blocks, heading)
	}
	text, cut := joined(blocks)
	inText := len(links.list)
	listing = listing || isListing(rd.linkRunes, plain(text), inText)
	links.addRest(doc)

	p.Title, p.Description, p.Author, p.Published, p.Lang = f.title, f.description, f.author, f.published, f.lang
	if f.site != "" {
		p.Site = f.site
	}
	if p.Title == "" {
		p.Title = p.Host
	}
	p.CoverURL, p.IconURL = f.cover, f.icon
	if p.CoverURL == "" {
		p.CoverURL = rd.cover
	}
	p.Text, p.Links = text, links.done()
	p.Truncated = p.Truncated || cut || rd.cut
	if listing {
		p.Kind = "listing"
	}
	beside := plain(text)
	switch {
	case signInAddress(at) && Key(at.String()) != Key(p.URL) || sift.isSignIn(doc, beside):
		p.Notice, p.Text, p.Kind = NoticeLogin, "", "article"
	case !browser && !carried && needsScripts(doc, beside):
		p.Notice = NoticeScript
	case p.Description == "" && !listing:
		p.Description = lead(blocks)
	}
}

// carried renders the writing a page only holds as data.
func (r *renderer) carried(doc *html.Node, ld []map[string]any) []block {
	var blocks []block
	for _, text := range carriedText(doc, ld) {
		if startsAsMarkup.MatchString(text) {
			part := parseText("<body>" + text)
			inner := &renderer{sift: newSifter(part), page: r.page}
			blocks = append(blocks, inner.blocksOf(part)...)
			continue
		}
		for _, paragraph := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n\n") {
			if paragraph = strings.TrimSpace(paragraph); paragraph != "" {
				blocks = append(blocks, block{md: guardStarts(paragraph)})
			}
		}
	}
	return blocks
}

func blockLength(blocks []block) int {
	n := 0
	for _, b := range blocks {
		n += utf8.RuneCountInString(plain(b.md))
	}
	return n
}

// isListing says that the links of a page are its content.
func isListing(linked int, text string, links int) bool {
	total := utf8.RuneCountInString(text)
	if total == 0 {
		return false
	}
	share := float64(linked) / float64(total)
	return links >= 8 && share > 0.5 || links >= 30 && share > 0.35
}

// writeText keeps plain text and Markdown as they are.
func writeText(p *Page, at *url.URL, content string, more bool) {
	content = strings.TrimSpace(strings.ReplaceAll(content, "\r\n", "\n"))
	p.Kind = "file"
	p.Title = fileTitle(at)
	if p.ContentType == "text/markdown" || strings.HasSuffix(strings.ToLower(at.Path), ".md") {
		for _, line := range strings.Split(content, "\n") {
			if heading, ok := strings.CutPrefix(line, "# "); ok && strings.TrimSpace(heading) != "" {
				p.Title = clip(plain(heading), 200)
				break
			}
		}
	}
	links := newPageLinks(at, at)
	var listing bool
	p.Description, listing = readMarkdown(content, links)
	p.Links, p.IconURL = links.done(), links.resolve("/favicon.ico")
	if listing {
		p.Kind = "listing"
	}
	if utf8.RuneCountInString(content) > MaxText {
		content, more = clip(content, MaxText), true
	}
	p.Text, p.Truncated = content, more
}

// fileTitle names a file after the last part of its address.
func fileTitle(at *url.URL) string {
	if name := path.Base(at.Path); name != "/" && name != "." {
		return name
	}
	return hostName(at)
}
