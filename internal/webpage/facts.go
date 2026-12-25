package webpage

import (
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// facts is what a page says about itself, apart from its text.
type facts struct {
	title, site, description, author, lang, cover, icon string
	published                                           time.Time
}

// readFacts takes the facts from Open Graph, Twitter cards, JSON-LD and the head of the page.
func readFacts(doc *html.Node, links *pageLinks, heading string, ld []map[string]any, drop func(*html.Node) bool) facts {
	metas := map[string]string{}
	var title, lang string
	var icons []*html.Node
	var images []string
	walk(doc, func(n *html.Node) bool {
		switch n.DataAtom {
		case atom.Html:
			lang = attr(n, "lang")
		case atom.Title:
			if title == "" && !hasAncestor(n, atom.Svg) {
				title = textOf(n)
			}
		case atom.Meta:
			content := oneLine(attr(n, "content"))
			for _, name := range []string{"property", "name", "itemprop", "http-equiv"} {
				if key := strings.ToLower(attr(n, name)); key != "" && metas[key] == "" {
					metas[key] = content
				}
			}
		case atom.Link:
			switch rel := strings.ToLower(attr(n, "rel")); {
			case strings.Contains(rel, "icon") && !strings.Contains(rel, "mask"):
				icons = append(icons, n)
			case rel == "image_src":
				images = append(images, attr(n, "href"))
			}
		}
		return true
	})
	first := func(keys ...string) string {
		for _, key := range keys {
			if metas[key] != "" {
				return metas[key]
			}
		}
		return ""
	}
	article := ldArticle(ld)
	f := facts{lang: lang}
	if f.lang == "" {
		f.lang = strings.ReplaceAll(first("og:locale", "content-language"), "_", "-")
	}
	f.site = first("og:site_name", "application-name", "twitter:app:name:iphone")
	if f.site == "" {
		f.site = ldSiteName(ld, article)
	}
	f.title = chooseTitle(title, first("og:title", "twitter:title"), ldString(article, "headline"), heading, f.site, links.host, links.front)
	f.description = clip(first("og:description", "description", "twitter:description"), 600)
	if f.description == "" {
		f.description = clip(oneLine(ldString(article, "description")), 600)
	}
	f.author = chooseAuthor(doc, first("author", "article:author", "parsely-author", "citation_author"), article)
	for _, date := range []string{first("article:published_time", "og:published_time", "datepublished"), ldString(article, "datePublished"),
		first("date", "pubdate", "publishdate", "publish_date", "citation_publication_date", "dc.date", "dc.date.issued", "parsely-pub-date"),
		timeInContent(doc, drop), ldString(article, "dateCreated")} {
		if f.published = parseDate(date); !f.published.IsZero() {
			break
		}
	}
	for _, picture := range append([]string{first("og:image:secure_url"), first("og:image", "og:image:url"), first("twitter:image", "twitter:image:src")},
		append(images, ldImage(article))...) {
		if f.cover = links.resolve(picture); f.cover != "" {
			break
		}
	}
	f.icon = bestIcon(links, icons)
	return f
}

// chooseTitle prefers the name the page gives itself to whatever its tab is called, without the site's name stuck to it.
func chooseTitle(tab, social, headline, heading, site, host string, front bool) string {
	title := oneLine(social)
	if title == "" || sameName(title, site, host) {
		title = oneLine(tab)
	}
	if title == "" || sameName(title, site, host) {
		for _, other := range []string{headline, heading} {
			if other = oneLine(other); other != "" && !sameName(other, site, host) {
				title = other
				break
			}
		}
	}
	return clip(withoutSite(title, heading, site, host, front), 200)
}

var titleSeparators = []string{" | ", " - ", " – ", " — ", " · ", " :: ", " » ", " / ", "｜", "——", " • ", "_", "|", "-"}

// withoutSite takes "Title | Site", "Site - Title" and "标题_站点" apart and keeps the title.
func withoutSite(title, heading, site, host string, front bool) string {
	for range 2 { // "Title - Section - Site"
		cut := false
		for _, separator := range titleSeparators {
			head, tail, found := cutLast(title, separator)
			if found && isSiteName(tail, head, heading, site, host, separator) {
				title, cut = head, true
				break
			}
			// "Site - Title" is stripped inside a site only: the front page is often "Site — what it does".
			if head, tail, found = strings.Cut(title, separator); found && !front && sameName(head, site, host) && separator != "-" {
				title, cut = strings.TrimSpace(tail), true
				break
			}
		}
		if !cut {
			break
		}
	}
	return strings.TrimSpace(title)
}

// isSiteName says that the end of a title is the site and not part of the title: it has the site's name, or what stands
// before it is exactly the page's heading.
func isSiteName(tail, head, heading, site, host, separator string) bool {
	if strings.TrimSpace(head) == "" {
		return false
	}
	if sameName(tail, site, host) {
		return true
	}
	// A bare hyphen also joins words, so it needs the site's name.
	return separator != "-" && heading != "" && strings.EqualFold(oneLine(head), oneLine(heading)) && utf8.RuneCountInString(tail) <= 40
}

func cutLast(s, separator string) (head, tail string, found bool) {
	if i := strings.LastIndex(s, separator); i >= 0 {
		return strings.TrimSpace(s[:i]), strings.TrimSpace(s[i+len(separator):]), true
	}
	return s, "", false
}

// sameName compares a part of a title with the site's name or the name in its address.
func sameName(s, site, host string) bool {
	plain := func(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), "")) }
	s = plain(s)
	if s == "" {
		return false
	}
	labels := strings.Split(host, ".")
	domain := labels[0]
	if len(labels) > 1 {
		domain = labels[len(labels)-2]
	}
	return s == plain(site) || s == plain(host) || s == plain(domain) && len(s) > 1
}

func chooseAuthor(doc *html.Node, meta string, article map[string]any) string {
	names := []string{meta, ldName(article["author"])}
	for _, n := range []func(*html.Node) bool{
		func(n *html.Node) bool { return attr(n, "itemprop") == "author" },
		func(n *html.Node) bool { return n.DataAtom == atom.A && attr(n, "rel") == "author" },
	} {
		if found := find(doc, n); found != nil {
			names = append(names, textOf(found))
		}
	}
	for _, name := range names {
		name = oneLine(name)
		if name != "" && !strings.Contains(name, "://") && utf8.RuneCountInString(name) <= 80 {
			return name
		}
	}
	return ""
}

// timeInContent is the date the page shows: in its article, or else wherever it is not part of a menu or a side column.
func timeInContent(doc *html.Node, drop func(*html.Node) bool) string {
	dated := func(n *html.Node) bool { return n.DataAtom == atom.Time && attr(n, "datetime") != "" }
	found := find(doc, func(n *html.Node) bool { return dated(n) && inContent(n) || attr(n, "itemprop") == "datePublished" })
	if found == nil {
		found = find(doc, func(n *html.Node) bool {
			if !dated(n) { // first: climbing from every element of a page would add up
				return false
			}
			for p := n; p != nil; p = p.Parent {
				if drop(p) {
					return false
				}
			}
			return true
		})
	}
	if found == nil {
		return ""
	}
	if v := attr(found, "datetime") + attr(found, "content"); v != "" {
		return v
	}
	return textOf(found)
}

var dateLayouts = []string{
	time.RFC3339Nano, "2006-01-02T15:04:05Z0700", "2006-01-02T15:04:05", "2006-01-02T15:04Z07:00", "2006-01-02T15:04",
	"2006-01-02 15:04:05 -0700", "2006-01-02 15:04:05Z07:00", "2006-01-02 15:04:05", "2006-01-02 15:04", "2006-01-02",
	"2006/01/02 15:04:05", "2006/01/02 15:04", "2006/01/02", "2006/1/2", "2006.01.02", "2006年1月2日 15:04", "2006年1月2日",
	time.RFC1123Z, time.RFC1123, "January 2, 2006", "Jan 2, 2006", "2 January 2006", "2 Jan 2006", "20060102",
}

// parseDate reads a date as pages write them. One without a time zone is taken as UTC.
func parseDate(s string) time.Time {
	s = strings.TrimSpace(s)
	for _, layout := range dateLayouts {
		if t, err := time.Parse(layout, s); err == nil && t.Year() >= 1990 && t.Year() <= 2100 {
			return t.UTC()
		}
	}
	return time.Time{}
}

// bestIcon is the page's largest SVG or PNG, then whatever else it names, then the address browsers try on their own.
func bestIcon(links *pageLinks, icons []*html.Node) string {
	score := func(n *html.Node) int {
		kind := strings.ToLower(attr(n, "type") + " " + attr(n, "href"))
		size := 16
		if strings.Contains(strings.ToLower(attr(n, "rel")), "apple-touch") {
			size = 180
		}
		for _, s := range strings.Fields(strings.ToLower(attr(n, "sizes"))) {
			if w, _, ok := strings.Cut(s, "x"); ok {
				if v, err := strconv.Atoi(w); err == nil {
					size = max(size, v)
				}
			}
		}
		switch {
		case strings.Contains(kind, "svg"):
			return 1 << 20
		case strings.Contains(kind, "png") || strings.Contains(strings.ToLower(attr(n, "rel")), "apple-touch"):
			return 1000 + size
		}
		return size
	}
	slices.SortStableFunc(icons, func(a, b *html.Node) int { return score(b) - score(a) })
	for _, n := range icons {
		if address := links.resolve(attr(n, "href")); address != "" {
			return address
		}
	}
	return links.resolve("/favicon.ico")
}
