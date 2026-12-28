package webpage

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// sifter decides which parts of a page are not part of what it says: menus, footers, forms, hidden parts and notices.
type sifter struct {
	weight  map[*html.Node]int // visible characters inside each element
	linked  map[*html.Node]int // of which inside links
	total   int
	heading *html.Node // the page's own h1, nil when it has none
	dropped map[*html.Node]bool
	talk    int                 // characters in comments, all of them together
	own     int                 // characters outside comments, menus, footers and side columns
	cookies map[*html.Node]bool // elements that mention cookies
	wiki    bool                // the page is made by MediaWiki
}

// A page with less than this of its own may be nothing but what people wrote under its title.
const enoughWithoutComments = 300

func newSifter(doc *html.Node) *sifter {
	s := &sifter{weight: map[*html.Node]int{}, linked: map[*html.Node]int{}, dropped: map[*html.Node]bool{},
		cookies: map[*html.Node]bool{}}
	s.total = s.measure(doc, false)
	s.heading = pageHeading(doc)
	s.wiki = find(doc, func(n *html.Node) bool {
		return n.DataAtom == atom.Meta && strings.EqualFold(attr(n, "name"), "generator") && strings.HasPrefix(attr(n, "content"), "MediaWiki")
	}) != nil
	s.own = s.total
	walk(doc, func(n *html.Node) bool {
		switch {
		case isDiscussion(n):
			s.talk += s.weight[n]
		case n.DataAtom == atom.Nav || n.DataAtom == atom.Footer || n.DataAtom == atom.Aside || n.DataAtom == atom.Form ||
			n.DataAtom == atom.Header:
		default:
			return true
		}
		s.own -= s.weight[n]
		return false
	})
	return s
}

// talkIsThePage says that a page is a discussion, such as a forum thread: it says little of its own.
func (s *sifter) talkIsThePage() bool { return s.own < enoughWithoutComments && s.talk > 2*s.own }

// isDiscussion says that an element holds what readers wrote under a page.
func isDiscussion(n *html.Node) bool {
	switch n.DataAtom {
	case atom.Html, atom.Body, atom.Main, atom.Article:
		return false
	}
	return n.Type == html.ElementNode && hasWord(classWords(n), discussionWords)
}

func (s *sifter) measure(n *html.Node, inLink bool) int {
	switch {
	case n.Type == html.TextNode:
		return visibleRunes(n.Data)
	case n.Type == html.ElementNode && neverText(n):
		return 0
	}
	inLink = inLink || n.DataAtom == atom.A
	sum, linked := 0, 0
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		w := s.measure(c, inLink)
		sum += w
		if c.Type == html.TextNode {
			if inLink {
				linked += w
			}
			if w >= 6 && strings.Contains(strings.ToLower(c.Data), "cookie") {
				s.cookies[n] = true
			}
		} else {
			linked += s.linked[c]
			if s.cookies[c] {
				s.cookies[n] = true
			}
		}
	}
	s.weight[n], s.linked[n] = sum, linked
	return sum
}

func neverText(n *html.Node) bool {
	switch n.DataAtom {
	case atom.Script, atom.Style, atom.Noscript, atom.Template, atom.Svg, atom.Iframe, atom.Canvas, atom.Select, atom.Textarea,
		atom.Input, atom.Object, atom.Embed, atom.Video, atom.Audio, atom.Map, atom.Dialog, atom.Head, atom.Title:
		return true
	}
	return false
}

// linkShare is the part of an element's text that is inside links.
func (s *sifter) linkShare(n *html.Node) float64 {
	if s.weight[n] == 0 {
		return 0
	}
	return float64(s.linked[n]) / float64(s.weight[n])
}

// drop says whether an element and everything in it is left out of the text. What holds most of a page is never left out on
// the strength of a class name or of being hidden: pages wrap themselves in odd things.
func (s *sifter) drop(n *html.Node) bool {
	if out, ok := s.dropped[n]; ok {
		return out
	}
	out := s.decide(n)
	s.dropped[n] = out
	return out
}

func (s *sifter) decide(n *html.Node) bool {
	if n.Type != html.ElementNode {
		return false
	}
	if neverText(n) {
		return true
	}
	switch n.DataAtom {
	case atom.Html, atom.Body, atom.Main:
		return false
	}
	// A section of comments under a page that says enough by itself is left out even when it is the longer of the two.
	if hasWord(classWords(n), commentSections) && s.own >= enoughWithoutComments && !s.holdsHeading(n) && find(n, isArticle) == nil {
		return true
	}
	return (isHidden(n) || s.isChrome(n)) && s.weight[n]*2 <= s.total
}

func isArticle(n *html.Node) bool { return n.DataAtom == atom.Article }

func (s *sifter) isChrome(n *html.Node) bool {
	switch n.DataAtom {
	case atom.Nav, atom.Form:
		return true
	case atom.Aside:
		return !(inContent(n) && hasWord(classWords(n), calloutWords))
	case atom.Footer:
		return !hasAncestor(n, atom.Blockquote)
	case atom.Header:
		// A header inside an article is where its title and author are.
		return !inContent(n) && !s.holdsHeading(n)
	}
	switch attr(n, "role") {
	case "navigation", "contentinfo", "complementary", "search", "dialog", "alertdialog", "menu", "menubar", "toolbar":
		return true
	case "banner":
		return !s.holdsHeading(n)
	}
	if s.wiki && wikiExtras.MatchString(attr(n, "class")) {
		return true
	}
	words := classWords(n)
	if hasWord(words, chromeWords) && !s.partOfTheWriting(n) {
		// In a forum thread the comments are the page: no single one holds half of it, together they do.
		return !(hasWord(words, discussionWords) && s.talkIsThePage())
	}
	// These also name real content, such as a restaurant's menu, so they only count for tiny or link-filled blocks.
	if hasWord(words, maybeChromeWords) && (s.weight[n] < 60 || s.linkShare(n) > 0.5) && !s.partOfTheWriting(n) {
		return true
	}
	return s.isCookieNotice(n)
}

// partOfTheWriting says that a block is content whatever its class or id happens to be called: a heading, a section that
// is named after its heading ("related-work", "sharing-state"), code, or what holds the page's heading or main part.
func (s *sifter) partOfTheWriting(n *html.Node) bool {
	if isHeading(n) || s.holdsHeading(n) {
		return true
	}
	name := strings.Join(splitWords(attr(n, "id")), "-")
	return find(n, func(c *html.Node) bool {
		if c.DataAtom == atom.Pre || c.DataAtom == atom.Main {
			return true
		}
		if !isHeading(c) {
			return false
		}
		words := splitWords(headingWords(c))
		return find(c, isPermalink) != nil || len(words) > 1 && strings.Join(words, "-") == name
	}) != nil
}

var (
	chromeWords = wordSet("cookie cookies consent gdpr cookiebot cookiebanner cookieconsent cookielaw onetrust newsletter " +
		"subscribe advert adverts advertisement ads ad adsbygoogle popup modal breadcrumb breadcrumbs pagination pager comment " +
		"comments disqus skiplink navbar navigation sidebar related recommended recommendations outbrain taboola share sharing " +
		"shares footer")
	maybeChromeWords = wordSet("menu nav widget social toc drawer dropdown toolbar promo masthead feedback helpful rating")
	calloutWords     = wordSet("note notes tip tips warning callout admonition info caution important hint")
	discussionWords  = wordSet("comment comments disqus commentlist")
	commentSections  = wordSet("comments disqus commentlist")
)

// wikiExtras are what MediaWiki, the software of Wikipedia and most other wikis, puts around the writing: the edit link of a
// section, the way back from a footnote, notices to whoever works on the page, "not to be confused with", and all that it
// leaves out in print.
var wikiExtras = regexp.MustCompile(`(^|\s)(mw-editsection|mw-cite-backlink|noprint|hatnote|[acfiot]mbox|navbox|catlinks|printfooter)(\s|$)`)

// classWords splits the class list and the id into whole words: "post-comments siteNav" is post, comments, site, nav.
// Names that describe the page around an element, such as layout-with-sidebar or category-social, say nothing about it.
func classWords(n *html.Node) []string {
	var out []string
	for _, name := range strings.Fields(attr(n, "class") + " " + attr(n, "id")) {
		if !aboutSomethingElse.MatchString(name) {
			out = append(out, splitWords(name)...)
		}
	}
	return out
}

var aboutSomethingElse = regexp.MustCompile(`(?i)^(category|tag|theme|type|format|status)-|(^|[-_])(has|with|without|no)[-_]` +
	`(sidebar|nav|navbar|navigation|comments?|header|footer|menu|toc|ads?|banner|cookie|share|sharing|social)s?([-_]|$)`)

var (
	invisibleStyle = regexp.MustCompile(`(?i)(display\s*:\s*none|visibility\s*:\s*hidden)`)
	shownLater     = regexp.MustCompile(`^(sm|md|lg|xl|2xl):(block|flex|inline|inline-block|inline-flex|grid|table|contents)$|^d-(sm|md|lg|xl|xxl)-(block|flex|inline|inline-block|grid|table)$`)
)

func isHidden(n *html.Node) bool {
	for _, a := range n.Attr {
		switch a.Key {
		case "hidden":
			return a.Val != "until-found"
		case "aria-hidden":
			if a.Val == "true" {
				return true
			}
		case "style":
			if invisibleStyle.MatchString(a.Val) {
				return true
			}
		}
	}
	hidden := false
	for _, name := range strings.Fields(attr(n, "class")) {
		switch name {
		case "sr-only", "visually-hidden", "screen-reader-text", "screen-reader-only", "is-hidden", "u-hidden":
			return true
		case "hidden", "d-none":
			hidden = true
		default:
			if shownLater.MatchString(name) { // "hidden md:block" is shown on a computer
				return false
			}
		}
	}
	return hidden
}

// isCookieNotice finds a notice that no class names: a short block about cookies with a button to agree or refuse.
func (s *sifter) isCookieNotice(n *html.Node) bool {
	if n.DataAtom != atom.Div && n.DataAtom != atom.Section && n.DataAtom != atom.P || s.weight[n] > 500 || !s.cookies[n] {
		return false
	}
	found := false
	walk(n, func(c *html.Node) bool {
		var words *regexp.Regexp
		switch c.DataAtom {
		case atom.Button, atom.Input:
			words = choosing
		case atom.A: // a link to settings can be part of any sentence, one that says "accept" cannot
			words = agreeing
		default:
			return !found
		}
		label := strings.ToLower(strings.TrimSpace(textOf(c) + attr(c, "value")))
		found = found || utf8.RuneCountInString(label) <= 24 && words.MatchString(label)
		return !found
	})
	return found
}

var (
	agreeing = regexp.MustCompile(`\b(accept|agree|got it|reject|decline)\b|同意|接受|知道了|拒绝|我已知晓`)
	choosing = regexp.MustCompile(agreeing.String() + `|\b(allow|ok|okay|dismiss|preferences|settings|manage)\b|允许|设置`)
)

func (s *sifter) holdsHeading(n *html.Node) bool { return s.heading != nil && contains(n, s.heading) }
