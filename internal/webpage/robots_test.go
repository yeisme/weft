package webpage_test

import (
	"context"
	"testing"

	"github.com/yeisme/weft/internal/webpage"
)

func TestRobots(t *testing.T) {
	cases := []struct {
		name, robots, path string
		status             int
		allowed            bool
	}{
		{name: "no rules", robots: "", path: "/a", allowed: true},
		{name: "everything closed", robots: "User-agent: *\nDisallow: /", path: "/a", allowed: false},
		{name: "a folder closed", robots: "User-agent: *\nDisallow: /private", path: "/private/x", allowed: false},
		{name: "outside the folder", robots: "User-agent: *\nDisallow: /private", path: "/public", allowed: true},
		{name: "the longer allow wins", robots: "User-agent: *\nDisallow: /docs\nAllow: /docs/open", path: "/docs/open/a", allowed: true},
		{name: "the longer disallow wins", robots: "User-agent: *\nAllow: /docs\nDisallow: /docs/shut", path: "/docs/shut/a", allowed: false},
		{name: "a tie goes to allow", robots: "User-agent: *\nDisallow: /page\nAllow: /page", path: "/page", allowed: true},
		{name: "a star and an end", robots: "User-agent: *\nDisallow: /*.pdf$", path: "/files/a.pdf", allowed: false},
		{name: "the end anchor holds", robots: "User-agent: *\nDisallow: /*.pdf$", path: "/files/a.pdfx", allowed: true},
		{name: "a star in the middle", robots: "User-agent: *\nDisallow: /a/*/c", path: "/a/b/b/c/d", allowed: false},
		{name: "the query counts", robots: "User-agent: *\nDisallow: /search?q=", path: "/search?q=type", allowed: false},
		{name: "our own group wins over the star", robots: "User-agent: *\nDisallow: /\n\nUser-agent: WeftReader\nAllow: /", path: "/a", allowed: true},
		{name: "our group with nothing closed", robots: "User-agent: weftreader\nDisallow:\n\nUser-agent: *\nDisallow: /", path: "/a", allowed: true},
		{name: "only our group is closed", robots: "User-agent: WeftReader/1.0\nDisallow: /\n\nUser-agent: *\nAllow: /", path: "/a", allowed: false},
		{name: "a shared group", robots: "User-agent: other\nUser-agent: weftreader\nDisallow: /shared", path: "/shared", allowed: false},
		{name: "another program's rules", robots: "User-agent: other\nDisallow: /", path: "/a", allowed: true},
		{name: "comments, a sitemap and rules before any group", robots: "# hello\nDisallow: /\nSitemap: http://x.test/s.xml\nUser-agent: * # all\nDisallow: /tmp # scratch", path: "/a", allowed: true},
		{name: "an accented path", robots: "User-agent: *\nDisallow: /café", path: "/caf%C3%A9/menu", allowed: false},
		{name: "not found means open", status: 404, robots: "User-agent: *\nDisallow: /", path: "/a", allowed: true},
		{name: "forbidden means open", status: 403, robots: "User-agent: *\nDisallow: /", path: "/a", allowed: true},
		{name: "a broken site is closed", status: 503, robots: "", path: "/a", allowed: false},
		{name: "robots itself is never closed", robots: "User-agent: *\nDisallow: /", path: "/robots.txt", allowed: true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newWeb(t)
			status := c.status
			if status == 0 {
				status = 200
			}
			w.status("site.test/robots.txt", status, "text/plain", c.robots)
			if c.path != "/robots.txt" {
				w.html("site.test"+mustPath(c.path), article("Page", prose))
			}
			p := w.read("http://site.test"+c.path, webpage.ReadOptions{Followed: true})
			if got := p.Notice != webpage.NoticeRobots; got != c.allowed {
				t.Fatalf("notice %q, want allowed = %v", p.Notice, c.allowed)
			}
		})
	}
}

func TestRobotsIsOnlyAskedForFollowedPagesAndKeptForAWhile(t *testing.T) {
	w := newWeb(t)
	w.serve("site.test/robots.txt", "text/plain", "User-agent: *\nDisallow: /no")
	w.html("site.test/a", article("A", prose))
	w.html("site.test/b", article("B", prose))
	w.html("site.test/no", article("No", prose))
	r := w.reader()
	read := func(path string, followed bool) webpage.Page {
		p, err := r.Read(context.Background(), "http://site.test"+path, webpage.ReadOptions{Followed: followed})
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	if p := read("/no", false); p.Notice != "" {
		t.Fatalf("a page the person gave was kept out: %q", p.Notice)
	}
	if got := w.requests(); len(got) != 1 {
		t.Fatalf("robots.txt was asked for a given page: %v", got)
	}
	read("/a", true)
	read("/b", true)
	if p := read("/no", true); p.Notice != webpage.NoticeRobots || p.Text != "" {
		t.Fatalf("followed page: %q %q", p.Notice, p.Text)
	}
	asked := 0
	for _, got := range w.requests() {
		if got == "site.test/robots.txt" {
			asked++
		}
	}
	if asked != 1 {
		t.Fatalf("robots.txt asked %d times: %v", asked, w.requests())
	}
}

// A redirect may lead from an open address to a closed one.
func TestRobotsHoldsAcrossARedirect(t *testing.T) {
	w := newWeb(t)
	w.serve("other.test/robots.txt", "text/plain", "User-agent: *\nDisallow: /")
	w.redirect("site.test/go", "http://other.test/page")
	w.html("other.test/page", article("Closed", prose))
	p := w.read("http://site.test/go", webpage.ReadOptions{Followed: true})
	if p.Notice != webpage.NoticeRobots || w.askedFor("other.test/page") {
		t.Fatalf("notice %q, requests %v", p.Notice, w.requests())
	}
}

func mustPath(p string) string {
	for i, c := range p {
		if c == '?' {
			return p[:i]
		}
	}
	if p == "/caf%C3%A9/menu" {
		return "/café/menu"
	}
	return p
}
