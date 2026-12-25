package webpage

import (
	"net/url"
	"strings"
	"unicode"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

func visibleRunes(s string) int {
	n := 0
	for _, r := range s {
		if !unicode.IsSpace(r) {
			n++
		}
	}
	return n
}

func isHeading(n *html.Node) bool {
	switch n.DataAtom {
	case atom.H1, atom.H2, atom.H3, atom.H4, atom.H5, atom.H6:
		return true
	}
	return false
}

// permalinkMarks are the signs pages put beside a heading to link to it.
const permalinkMarks = "¶#§🔗 \u00a0"

func isPermalink(n *html.Node) bool {
	return n.DataAtom == atom.A && strings.HasPrefix(attr(n, "href"), "#") && strings.Trim(textContent(n), permalinkMarks+"\n\t") == ""
}

// headingWords is what a heading says, without the sign that links to it. A heading drawn as a picture says what the
// picture is described as.
func headingWords(n *html.Node) string {
	if words := headingText(n); words != "" {
		return words
	}
	picture := find(n, func(c *html.Node) bool { return c.DataAtom == atom.Img && meaningfulAlt(oneLine(attr(c, "alt"))) })
	if picture == nil {
		return ""
	}
	return oneLine(attr(picture, "alt"))
}

// headingText is the part of a heading that is written in words.
func headingText(n *html.Node) string {
	var b strings.Builder
	walk(n, func(c *html.Node) bool {
		switch {
		case c.Type == html.TextNode:
			b.WriteString(c.Data)
		case c.DataAtom == atom.Br || c != n && (c.DataAtom == atom.Div || c.DataAtom == atom.P):
			b.WriteByte(' ')
		}
		return !isPermalink(c) && !neverText(c)
	})
	return strings.TrimSpace(strings.Trim(oneLine(b.String()), permalinkMarks))
}

func wordSet(s string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(s) {
		out[w] = true
	}
	return out
}

func hasWord(words []string, set map[string]bool) bool {
	for _, w := range words {
		if set[w] {
			return true
		}
	}
	return false
}

// splitWords takes a name or a phrase apart at everything that is not a letter and before each capital.
func splitWords(s string) []string {
	var out []string
	var word []rune
	flush := func() {
		if len(word) > 0 {
			out = append(out, strings.ToLower(string(word)))
			word = word[:0]
		}
	}
	var last rune
	for _, r := range s {
		switch {
		case !unicode.IsLetter(r):
			flush()
		case unicode.IsUpper(r) && unicode.IsLower(last):
			flush()
			word = append(word, r)
		default:
			word = append(word, r)
		}
		last = r
	}
	flush()
	return out
}

func inContent(n *html.Node) bool { return hasAncestor(n, atom.Article) || hasAncestor(n, atom.Main) }

func hasAncestor(n *html.Node, tags ...atom.Atom) bool {
	for p := n.Parent; p != nil; p = p.Parent {
		for _, tag := range tags {
			if p.DataAtom == tag {
				return true
			}
		}
	}
	return false
}

func contains(outer, n *html.Node) bool {
	for ; n != nil; n = n.Parent {
		if n == outer {
			return true
		}
	}
	return false
}

// pageHeading is the first h1 that says something, not counting a logo that leads home.
func pageHeading(doc *html.Node) *html.Node {
	var found *html.Node
	walk(doc, func(n *html.Node) bool {
		if found != nil || n.DataAtom == atom.Nav || n.DataAtom == atom.Footer || n.DataAtom == atom.Aside {
			return false
		}
		if n.DataAtom == atom.H1 && headingWords(n) != "" && !leadsHome(n) {
			found = n
		}
		return true
	})
	return found
}

// leadsHome says that all of an element is one link to the front page.
func leadsHome(n *html.Node) bool {
	link := find(n, func(c *html.Node) bool { return c.DataAtom == atom.A })
	if link == nil || textOf(link) != textOf(n) {
		return false
	}
	u, err := url.Parse(strings.TrimSpace(attr(link, "href")))
	return err == nil && u.RawQuery == "" && (u.Path == "" || u.Path == "/" || u.Path == "./")
}

// walk visits elements and text in document order. visit returns false to skip what is inside.
func walk(n *html.Node, visit func(*html.Node) bool) {
	if !visit(n) {
		return
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		walk(c, visit)
	}
}

func find(n *html.Node, is func(*html.Node) bool) *html.Node {
	var found *html.Node
	walk(n, func(c *html.Node) bool {
		if found == nil && c.Type == html.ElementNode && is(c) {
			found = c
		}
		return found == nil
	})
	return found
}

func attr(n *html.Node, key string) string {
	for _, a := range n.Attr {
		if a.Key == key {
			return a.Val
		}
	}
	return ""
}

// textOf is what an element says, on one line.
func textOf(n *html.Node) string {
	var b strings.Builder
	walk(n, func(c *html.Node) bool {
		if c.Type == html.TextNode {
			b.WriteString(c.Data)
			return false
		}
		if c.DataAtom == atom.Br {
			b.WriteByte(' ')
		}
		return c == n || c.DataAtom != atom.Script && c.DataAtom != atom.Style && c.DataAtom != atom.Svg
	})
	return oneLine(b.String())
}

func oneLine(s string) string { return strings.Join(strings.Fields(s), " ") }

// adoptCardLinks finds links that say nothing and are laid over a whole card, and gives each the card's heading to say. The
// card must hold just one such link and one heading, so that a row of icons beside a heading is not taken for it.
func adoptCardLinks(doc *html.Node) {
	var silent []*html.Node
	perCard := map[*html.Node]int{}
	walk(doc, func(n *html.Node) bool {
		if n.DataAtom == atom.A && attr(n, "href") != "" && textOf(n) == "" {
			perCard[n.Parent]++ // icons count too: they are what speaks against a single card link
			if find(n, func(c *html.Node) bool { return c != n && c.DataAtom != atom.Span }) == nil {
				silent = append(silent, n)
			}
		}
		return true
	})
	for _, link := range silent {
		card := link.Parent
		if perCard[card] != 1 { // checked first: looking through the card once for each of many links would add up
			continue
		}
		var headings []*html.Node
		walk(card, func(c *html.Node) bool {
			if isHeading(c) {
				headings = append(headings, c)
			}
			return !isHeading(c)
		})
		if len(headings) != 1 || headings[0].DataAtom == atom.H1 || leadsHome(link) || textOf(headings[0]) == "" ||
			find(headings[0], func(c *html.Node) bool { return c.DataAtom == atom.A }) != nil {
			continue
		}
		card.RemoveChild(link)
		for child := link.FirstChild; child != nil; child = link.FirstChild {
			link.RemoveChild(child)
		}
		for child := headings[0].FirstChild; child != nil; child = headings[0].FirstChild {
			headings[0].RemoveChild(child)
			link.AppendChild(child)
		}
		headings[0].AppendChild(link)
	}
}
