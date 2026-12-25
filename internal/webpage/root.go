package webpage

import (
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// mainPart finds what a page is about: its article, its main part, or the block that holds the prose. Many articles beside
// each other are a list of them, and their common parent is the part.
func (s *sifter) mainPart(doc *html.Node) (part *html.Node, listing bool) {
	body := find(doc, func(n *html.Node) bool { return n.DataAtom == atom.Body })
	if body == nil {
		return doc, false
	}
	var articles, mains []*html.Node
	walk(body, func(n *html.Node) bool {
		if n.Type != html.ElementNode || n != body && s.drop(n) {
			return false
		}
		if n.DataAtom == atom.Article {
			articles = append(articles, n) // articles inside it are comments or quotations
			return false
		}
		if n.DataAtom == atom.Main || attr(n, "role") == "main" {
			mains = append(mains, n)
		}
		return true
	})
	main, everything := s.heaviest(mains), s.content(body)
	if article := s.heaviest(articles); article != nil {
		total := 0
		for _, a := range articles {
			total += s.weight[a]
		}
		switch {
		case len(articles) > 1 && s.weight[article]*10 < total*7:
			// A list of teasers: what holds them all, or the page's main part with its heading and introduction.
			list := commonParent(articles)
			if main != nil && contains(main, list) {
				return main, len(articles) > 2
			}
			return s.withItsTitle(list), len(articles) > 2
		case main != nil && contains(main, article) && s.weight[article]*5 < s.content(main)*2:
			return main, false
		case main != nil || s.weight[article]*4 >= everything:
			return article, false
		}
		// A small box called article on a page about something else does not speak for the page.
	}
	if main != nil && s.weight[main]*5 >= everything {
		return main, false
	}
	if dense := s.densest(body); dense != nil && s.weight[dense]*2 >= everything {
		return s.withItsTitle(dense), false
	}
	return body, false
}

// withItsTitle widens a block to take in the heading and the date line above it, when little else comes along.
func (s *sifter) withItsTitle(part *html.Node) *html.Node {
	if s.heading == nil || contains(part, s.heading) {
		return part
	}
	for n, i := part.Parent, 0; n != nil && n.Type == html.ElementNode && i < 2; n, i = n.Parent, i+1 {
		if contains(n, s.heading) {
			if s.content(n)*2 <= s.content(part)*3 {
				return n
			}
			break
		}
	}
	return part
}

// content is the weight of an element without what will be left out of it, and without comments: they say nothing about
// where the article is.
func (s *sifter) content(n *html.Node) int {
	sum := s.weight[n]
	walk(n, func(c *html.Node) bool {
		if c != n && c.Type == html.ElementNode && (s.drop(c) || isDiscussion(c)) {
			sum -= s.weight[c]
			return false
		}
		return true
	})
	return sum
}

func (s *sifter) heaviest(nodes []*html.Node) *html.Node {
	var best *html.Node
	for _, n := range nodes {
		if s.weight[n] > 0 && (best == nil || s.weight[n] > s.weight[best]) {
			best = n
		}
	}
	return best
}

func commonParent(nodes []*html.Node) *html.Node {
	parent := nodes[0].Parent
	for _, n := range nodes[1:] {
		for parent.Parent != nil && !contains(parent, n) {
			parent = parent.Parent
		}
	}
	return parent
}

// densest is the block with the most prose and the fewest links, scored the way reading modes do: every paragraph speaks for
// its parent and half for its grandparent.
func (s *sifter) densest(body *html.Node) *html.Node {
	points := map[*html.Node]float64{}
	var order []*html.Node
	give := func(n *html.Node, score float64) {
		if n == nil || n.Type != html.ElementNode {
			return
		}
		if _, ok := points[n]; !ok {
			order = append(order, n)
		}
		points[n] += score
	}
	walk(body, func(n *html.Node) bool {
		if n.Type != html.ElementNode || n != body && (s.drop(n) || isDiscussion(n) && !s.talkIsThePage()) {
			return false
		}
		var text string
		switch n.DataAtom {
		case atom.P, atom.Pre, atom.Blockquote, atom.Li, atom.Td:
			text = textOf(n)
		case atom.Div: // some pages write their paragraphs as text with line breaks
			text = ownText(n)
		}
		if length := utf8.RuneCountInString(text); length >= 25 {
			score := float64(1 + strings.Count(text, ",") + strings.Count(text, "，") + strings.Count(text, "。") + min(length/100, 3))
			score *= 1 - s.linkShare(n)
			target := n.Parent
			if n.DataAtom == atom.Div {
				target = n
			}
			give(target, score)
			give(target.Parent, score/2)
		}
		return true
	})
	var best *html.Node
	value := func(n *html.Node) float64 { return points[n] * (1 - s.linkShare(n)) }
	for _, n := range order {
		if best == nil || value(n) > value(best) {
			best = n
		}
	}
	// When its neighbours hold prose too, the article is split over several boxes: take what holds them.
	for best != nil && best != body && best.Parent != nil {
		shares := false
		for c := best.Parent.FirstChild; c != nil; c = c.NextSibling {
			shares = shares || c != best && points[c] > 0 && points[c] >= points[best]*0.3
		}
		if !shares {
			break
		}
		best = best.Parent
	}
	return best
}

func ownText(n *html.Node) string {
	var b strings.Builder
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if c.Type == html.TextNode {
			b.WriteString(c.Data)
		}
	}
	return oneLine(b.String())
}

// withHeading puts the heading of the page into the text exactly once.
func withHeading(blocks []block, title string) []block {
	if title == "" {
		return blocks
	}
	found := false
	out := blocks[:0]
	for _, b := range blocks {
		if b.kind == headingBlock && strings.EqualFold(b.title, title) {
			if found {
				continue
			}
			found = true
		}
		out = append(out, b)
	}
	if !found {
		out = append([]block{{md: "# " + title, title: title, level: 1, kind: headingBlock}}, out...)
	}
	return out
}

var bareLink = regexp.MustCompile(`^\[[^\]]{0,40}\]\(([^)]*)\)$`)

var linkTarget = regexp.MustCompile(`\]\(([^)]*)\)`)

// dropRepeats leaves out a line that is nothing but a second, short link to an address already linked, such as the "View"
// under each card.
func dropRepeats(blocks []block) []block {
	seen := map[string]bool{}
	out := blocks[:0]
	for _, b := range blocks {
		if m := bareLink.FindStringSubmatch(b.md); m != nil && seen[m[1]] {
			continue
		}
		if b.kind != codeBlock {
			for _, m := range linkTarget.FindAllStringSubmatch(b.md, -1) {
				seen[m[1]] = true
			}
		}
		out = append(out, b)
	}
	return out
}

var oneThing = regexp.MustCompile(`^(!?)\[([^\]]*)\]\(([^)]*)\)$`)

// dropLogo leaves out what a page begins with when that only says whose site it is: a logo, the name, a link home.
func dropLogo(blocks []block, links *pageLinks, site string) []block {
	for len(blocks) > 1 && blocks[0].kind == paragraph && isLogo(blocks[0].md, links, site) {
		blocks = blocks[1:]
	}
	return blocks
}

func isLogo(md string, links *pageLinks, site string) bool {
	m := oneThing.FindStringSubmatch(md)
	switch {
	case m == nil:
		return sameName(plain(md), site, links.host)
	case m[1] == "!":
		return sameName(m[2], site, links.host)
	}
	u, err := url.Parse(m[3])
	return err == nil && (u.Path == "" || u.Path == "/") && u.RawQuery == "" && u.Fragment == "" && hostName(u) == links.host
}

// trimRules drops rules that separate nothing, left behind when what stood beside them was left out.
func trimRules(blocks []block) []block {
	out := blocks[:0]
	for _, b := range blocks {
		if b.md == "---" && (len(out) == 0 || out[len(out)-1].md == "---") {
			continue
		}
		out = append(out, b)
	}
	for len(out) > 0 && out[len(out)-1].md == "---" {
		out = out[:len(out)-1]
	}
	return out
}

// joined writes the blocks as one text of at most MaxText characters, ending between two blocks when it can.
func joined(blocks []block) (text string, cut bool) {
	var b strings.Builder
	length := 0
	for _, part := range blocks {
		n := utf8.RuneCountInString(part.md) + 2
		if length+n > MaxText {
			if length == 0 {
				head := clip(part.md, MaxText-4)
				if part.kind == codeBlock { // close the fence that was cut off
					head += "\n" + part.md[:len(part.md)-len(strings.TrimLeft(part.md, "`"))]
				}
				return head, true
			}
			return b.String(), true
		}
		if length > 0 {
			b.WriteString("\n\n")
		}
		b.WriteString(part.md)
		length += n
	}
	return b.String(), false
}
