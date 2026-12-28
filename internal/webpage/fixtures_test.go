package webpage_test

import (
	"context"
	"flag"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/webpage"
)

var update = flag.Bool("update", false, "write the golden files from what the reader gives now; read them before keeping them")

// Pages written the way sites write them, each with menus, footers and notices around what it says. The golden files hold
// the Markdown a person would want to read.
func TestPages(t *testing.T) {
	cases := []struct {
		name, address, header   string
		title, site, kind, note string
		heading                 string   // appears as a top heading exactly once
		absent                  []string // the menus, notices and footers that must not come along
	}{
		{name: "news", address: "http://fieldnote.test/type/specimens", title: "The quiet return of the printed specimen", site: "Fieldnote",
			kind: "article", heading: "The quiet return of the printed specimen",
			absent: []string{"cookie", "Skip to content", "Sound", "Subscribe", "Copyright", "Risograph", "window.track", "Imprint", "Share", "Search"}},
		{name: "blog_gbk", address: "http://qingshan.test/2026/02/specimen.html", header: "text/html", title: "纸上的样张又回来了", site: "qingshan.test",
			kind: "article", heading: "纸上的样张又回来了",
			absent: []string{"首页", "归档", "友情链接", "最新文章", "版权所有", "发表评论", "小林", "上一篇"}},
		{name: "docs", address: "http://docs.plainbook.test/guide/install", title: "Installing the CLI", site: "Plainbook Docs", kind: "article",
			heading: "Installing the CLI",
			absent:  []string{"On this page", "Search docs", "Was this helpful", "Built with", "Changelog", "Getting started", "¶"}},
		{name: "catalogue", address: "http://skillbay.test/skills", title: "Skills", site: "Skillbay", kind: "listing", heading: "Skills",
			absent: []string{"We use cookies", "Read more", "Authors", "Copyright", "Next page", "Privacy"}},
		{name: "script", address: "http://inkwell.test/board/42", title: "Moodboard", site: "Inkwell", kind: "article", note: webpage.NoticeScript,
			absent: []string{"__CONFIG__", "spinner", "enable JavaScript", "createElement"}},
		{name: "login", address: "http://atelier.test/projects", title: "Sign in to Atelier", site: "Atelier", kind: "article", note: webpage.NoticeLogin},
		{name: "cookie", address: "http://tidal.test/journal/field-recordings", title: "How we archive field recordings", site: "Tidal Studio",
			kind: "article", heading: "How we archive field recordings",
			absent: []string{"uses cookies", "Got it", "Join our list", "old browser", "Popular", "Room tone", "your privacy", "for analytics", "Cookie policy", "Journal"}},
		{name: "comments", address: "http://marginalia.test/2025/grid", title: "A grid is a promise", site: "Marginalia", kind: "article",
			heading: "A grid is a promise", absent: []string{"thoughts on this", "Great piece", "Post comment", "Elsewhere", "Copyright"}},
		{name: "lists", address: "http://club.test/lists/darkroom", title: "Packing the darkroom — a checklist", site: "Silver Halide Club",
			kind: "article", heading: "Packing the darkroom — a checklist",
			absent: []string{"Home", "About the club", "dot.gif", "IMG_4411", "![photo]", "data:image"}},
		{name: "landing", address: "http://quiet.test/", title: "Quiet Tools — software for careful reading", site: "Quiet Tools",
			kind: "article", heading: "Read slowly. Keep what matters.",
			absent: []string{"Pricing", "Log in", "Press", "Jobs", "Cookies help", "Version 2", "window.stats"}},
		{name: "teasers", address: "http://woodpaper.test/blog/", title: "日志", site: "木工与纸的笔记", kind: "listing", heading: "日志",
			absent: []string{"首页", "版权所有", "RSS", "下一页"}},
		{name: "wiki", address: "http://paperwiki.test/wiki/Laid_paper", title: "Laid paper", site: "paperwiki.test", kind: "article", heading: "Laid paper",
			absent: []string{"the free encyclopedia", "confused with", "single source", "October 2024", "edit", "citation needed", "redlink", "Kinds of paper",
				"Retrieved from", "Categor", "Talk", "Main page", "last edited", "Jump to"}},
		{name: "repo", address: "http://github.test/inkline/inkline", title: "inkline/inkline: Draw with type", site: "GitHub", kind: "article",
			heading: "Inkline", absent: []string{"Pricing", "Sign in", "Terms", "stars", "Last commit", "Issues", "Permalink"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			raw, err := os.ReadFile(filepath.Join("testdata", c.name+".html"))
			if err != nil {
				t.Fatal(err)
			}
			w := newWeb(t)
			path := strings.TrimPrefix(c.address, "http://")
			header := c.header
			if header == "" {
				header = "text/html; charset=utf-8"
			}
			w.serve(path, header, string(raw))
			p := w.read(c.address)
			if p.Title != c.title || p.Site != c.site || p.Kind != c.kind || p.Notice != c.note {
				t.Errorf("title %q, site %q, kind %q, notice %q\nwant %q, %q, %q, %q", p.Title, p.Site, p.Kind, p.Notice, c.title, c.site, c.kind, c.note)
			}
			golden := filepath.Join("testdata", c.name+".golden.md")
			if *update {
				text := p.Text
				if text != "" {
					text += "\n"
				}
				if err := os.WriteFile(golden, []byte(text), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			want, err := os.ReadFile(golden)
			if err != nil {
				t.Fatal(err)
			}
			if p.Text != strings.TrimSuffix(string(want), "\n") {
				t.Errorf("text differs from %s:\n%s", golden, p.Text)
			}
			for _, s := range c.absent {
				if strings.Contains(p.Text, s) {
					t.Errorf("%q came along:\n%s", s, p.Text)
				}
			}
			if c.heading != "" {
				found := 0
				for _, line := range strings.Split(p.Text, "\n") {
					if strings.TrimLeft(line, "#") != line && strings.TrimSpace(strings.TrimLeft(line, "#")) == c.heading {
						found++
					}
				}
				if found != 1 {
					t.Errorf("the heading %q appears %d times", c.heading, found)
				}
			}
		})
	}
}

func TestFactsOfAPage(t *testing.T) {
	raw, err := os.ReadFile("testdata/news.html")
	if err != nil {
		t.Fatal(err)
	}
	w := newWeb(t)
	w.html("fieldnote.test/type/specimens", string(raw))
	p := w.read("http://fieldnote.test/type/specimens?utm_source=x")
	want := webpage.Page{
		URL: "http://fieldnote.test/type/specimens", FinalURL: "http://fieldnote.test/type/specimens", Host: "fieldnote.test",
		Description: "Small foundries are printing type specimens again, and designers are keeping them on their desks.",
		Author:      "Mara Lindqvist", Published: time.Date(2026, 3, 4, 7, 30, 0, 0, time.UTC), Lang: "en",
		CoverURL: "http://fieldnote.test/img/specimens-1600.jpg", IconURL: "http://fieldnote.test/favicon-32.png", ContentType: "text/html",
	}
	got := webpage.Page{URL: p.URL, FinalURL: p.FinalURL, Host: p.Host, Description: p.Description, Author: p.Author, Published: p.Published,
		Lang: p.Lang, CoverURL: p.CoverURL, IconURL: p.IconURL, ContentType: p.ContentType}
	if got.URL != want.URL || got.FinalURL != want.FinalURL || got.Host != want.Host || got.Description != want.Description ||
		got.Author != want.Author || !got.Published.Equal(want.Published) || got.Lang != want.Lang || got.CoverURL != want.CoverURL ||
		got.IconURL != want.IconURL || got.ContentType != want.ContentType {
		t.Fatalf("got  %+v\nwant %+v", got, want)
	}
}

// A 400 KB page is read well within a tenth of a second.
func BenchmarkRead400KB(b *testing.B) {
	var page strings.Builder
	page.WriteString(`<!doctype html><title>Long read</title><nav><a href="/">Home</a></nav><main><article><h1>Long read</h1>`)
	for i := 0; page.Len() < 400<<10; i++ {
		page.WriteString(`<section><h2>Part</h2><p>The studio keeps a shelf of <a href="/specimens">specimens</a> and <strong>prints</strong>, ` +
			`each filed with the reason it was kept, so that a later project can find it again.</p><ul><li>one</li><li>two</li></ul>` +
			`<div class="share"><a href="/s">Share</a></div></section>`)
	}
	page.WriteString(`</article></main><footer>Copyright</footer>`)
	r := webpage.New(webpage.Options{})
	snapshot := page.String()
	b.SetBytes(int64(len(snapshot)))
	for b.Loop() {
		p, err := r.Read(context.Background(), "https://example.com/long", webpage.ReadOptions{Snapshot: snapshot})
		if err != nil || p.Text == "" {
			b.Fatal(err)
		}
	}
}
