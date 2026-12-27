package webpage_test

import (
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/webpage"
)

// Cases found by reading real pages.

// Some sites answer with Markdown when a reader says it takes it. That loses the cover, the icon and the site's own name, so
// it is not asked for.
func TestThePageIsAskedForAsABrowserWould(t *testing.T) {
	w := newWeb(t)
	w.handle("agents.test/skills", func(rw http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.Header.Get("Accept"), "markdown") {
			rw.Header().Set("Content-Type", "text/markdown")
			_, _ = io.WriteString(rw, "# Skills\n")
			return
		}
		rw.Header().Set("Content-Type", "text/html")
		_, _ = io.WriteString(rw, `<head><title>Skills</title><meta property="og:image" content="/c.png"></head><main><h1>Skills</h1><p>`+prose+`</p></main>`)
	})
	if p := w.read("http://agents.test/skills"); p.CoverURL != "http://agents.test/c.png" || p.Kind != "article" {
		t.Fatalf("%+v", p)
	}
}

// A Markdown file, or a site that answers with one anyway, still gives its links.
func TestAMarkdownFileHasLinksAndADescription(t *testing.T) {
	var list strings.Builder
	for i := range 40 {
		list.WriteString("- [Skill " + string(rune('a'+i%26)) + strings.Repeat("x", i/26) + "](/skills/" + strings.Repeat("y", i+1) +
			"): a long description of what this one does, with more words than its name has.\n")
	}
	body := "# All skills\n\nEvery skill, **A to Z**, with [a filter](/filter?q=1 \"Filter\").\n\n" +
		"![cover](/cover.png) [![badge](https://img.test/b.svg)](https://ci.test/run)\n\n```\n[not a link](/code)\n```\n\n" +
		"<https://elsewhere.test/page>\n\n[ref]: /by-reference\n\n" + list.String()
	w := newWeb(t)
	w.serve("files.test/skills/all.md", "text/markdown; charset=utf-8", body)
	p := w.read("http://files.test/skills/all.md")
	if p.Title != "All skills" || p.Kind != "listing" || p.Description != "Every skill, A to Z, with a filter." || p.IconURL != "http://files.test/favicon.ico" {
		t.Fatalf("title %q, kind %q, description %q, icon %q", p.Title, p.Kind, p.Description, p.IconURL)
	}
	var got []string
	for _, l := range p.Links[:4] {
		got = append(got, l.URL+" "+l.Text)
	}
	want := []string{
		"http://files.test/filter?q=1 a filter", "https://ci.test/run badge", "https://elsewhere.test/page https://elsewhere.test/page",
		"http://files.test/by-reference ref",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("links:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if len(p.Links) != 44 || p.Links[4].URL != "http://files.test/skills/y" || p.Links[4].Text != "Skill a" || !p.Links[4].SameSite {
		t.Fatalf("%d links, fifth %+v", len(p.Links), p.Links[4])
	}
	if p.Text != strings.TrimSpace(body) {
		t.Fatal("the text of a file was changed")
	}
}

func TestOddThingsRealPagesDo(t *testing.T) {
	cases := []struct{ name, html, want string }{
		{"a logo that leads home", `<div class="top"><a href="/"><img src="/logo.png" alt="Example"></a></div><h1>About</h1><p>` + prose + `</p>`,
			"# About\n\n" + prose},
		{"a logo written as text", `<p><a href="https://example.com/">Example.com</a></p><h1>About</h1><p>` + prose + `</p>`, "# About\n\n" + prose},
		{"headings in a list of questions", `<ul><li><h3>Is it free?</h3><p hidden>Yes.</p></li><li><h3><a href="/q">Can I pay by month?</a></h3></li></ul>`,
			"- **Is it free?**\n- **[Can I pay by month?](https://example.com/q)**"},
		{"a heading that is a picture", `<h1><img src="/yjs.png" alt="Yjs"></h1><p>A framework.</p>`, "# Yjs\n\nA framework."},
		{"a protected address", `<p>Write to <a href="/cdn-cgi/l/email-protection#abc">[email protected]</a> today.</p>`, "Write to [email protected] today."},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			p := markdownOf(t, c.html)
			if p.Text != c.want {
				t.Fatalf("got:\n%q\nwant:\n%q", p.Text, c.want)
			}
			for _, l := range p.Links {
				if strings.Contains(l.URL, "cdn-cgi") {
					t.Fatalf("%+v", p.Links)
				}
			}
		})
	}
}

// Card grids often lay an empty link over the whole card. It says what the card's heading says.
func TestALinkLaidOverACard(t *testing.T) {
	var grid strings.Builder
	for _, name := range []string{"Bench", "Paste", "Knife", "Spine", "Box", "Press", "Type", "Paper"} {
		grid.WriteString(`<li class="card"><a href="/` + name + `" class="overlay"><span></span></a><h3>` + name + ` notes</h3><p>How it went.</p></li>`)
	}
	p := markdownOf(t, `<h1>Notes</h1><ul>`+grid.String()+`</ul>
<div><h3>Follow us</h3><a href="https://one.test/us"><svg></svg></a><a href="https://two.test/us"></a></div>`)
	if len(p.Links) < 8 || p.Links[0].URL != "https://example.com/Bench" || p.Links[0].Text != "Bench notes" {
		t.Fatalf("links %+v", p.Links)
	}
	for _, l := range p.Links {
		if strings.Contains(l.URL, ".test/us") && l.Text == "Follow us" {
			t.Fatalf("an icon took the heading beside it: %+v", l)
		}
	}
	if !strings.Contains(p.Text, "- **[Bench notes](https://example.com/Bench)**  \n  How it went.") || !strings.Contains(p.Text, "### Follow us") {
		t.Fatalf("text:\n%s", p.Text)
	}
}

// Thousands of picture links side by side, as on an icon sheet, do not make reading slow.
func TestManyEmptyLinksReadFast(t *testing.T) {
	sheet := `<h1>Icons</h1><div>` + strings.Repeat(`<a href="/i"><span></span></a>`, 40000) + `</div><p>` + prose + `</p>`
	start := time.Now()
	markdownOf(t, sheet)
	if took := time.Since(start); took > 5*time.Second { // a tenth of a second; seven before it was fixed
		t.Fatalf("took %v", took)
	}
}

// A logo drawn by style sheets is an empty link too. Beside the heading of a page it is not a card, and the heading stays
// a heading.
func TestALogoBesideTheHeadingIsNotACard(t *testing.T) {
	p := markdownOf(t, `<div class="top"><a href="/" class="logo"></a><h1>About us</h1></div><p>`+prose+`</p>`)
	if p.Text != "# About us\n\n"+prose {
		t.Fatalf("%q", p.Text)
	}
}

// A page that does not describe itself is described by its first paragraph: not by the words under a picture, a date, a
// label or a list that stands before it, and without the numbers of footnotes.
func TestThePageIsDescribedByItsFirstParagraph(t *testing.T) {
	var links strings.Builder
	for i := range 40 {
		links.WriteString(`<li><a href="/papers/` + strings.Repeat("x", i+1) + `">A paper with a rather long name, number ` + strings.Repeat("i", i+1) + `</a></li>`)
	}
	cases := []struct{ name, head, body, want string }{
		{"after what is short or no sentence", "", `<h1>Laid paper</h1><p>3 March 2026.</p><figure><img src="/a.jpg" width="600"><figcaption>A mould from a mill near Basel, 1790</figcaption></figure>` +
			`<ul><li>A list says this and that, and ends with a full stop as well.</li></ul>` +
			`<p>The <em>mould</em> leaves its wires in the sheet.<sup><a href="#n1">[1]</a></sup> Held against the light, they show.</p><p>` + prose + `</p>`,
			"The mould leaves its wires in the sheet. Held against the light, they show."},
		{"in Chinese", "", `<h1>帘纹纸</h1><p>二〇二六年三月</p><p>抄纸帘上的竹丝在纸面留下一道道细纹，迎着光看，就能认出是哪家的纸。</p><p>` + prose + `</p>`,
			"抄纸帘上的竹丝在纸面留下一道道细纹，迎着光看，就能认出是哪家的纸。"},
		{"its own words come first", `<meta name="description" content="Paper with ribs.">`, `<h1>Laid paper</h1><p>` + prose + `</p>`, "Paper with ribs."},
		{"a page of links", "", `<h1>Papers</h1><p>Every paper we keep, sorted by the mill that made it, with samples.</p><ul>` + links.String() + `</ul>`, ""},
	}
	for _, c := range cases {
		w := newWeb(t)
		w.html("paper.test/a", `<head><title>Paper</title>`+c.head+`</head><body><main>`+c.body+`</main></body>`)
		if p := w.read("http://paper.test/a"); p.Description != c.want {
			t.Errorf("%s: description %q, want %q (kind %s)", c.name, p.Description, c.want, p.Kind)
		}
	}
}

func TestPlainWords(t *testing.T) {
	for markdown, want := range map[string]string{
		"In *bitmap* or *outline* formats.":            "In bitmap or outline formats.",
		"中文*强调*和**加粗**，还有 2*3*4":                       "中文强调和加粗，还有 2*3*4",
		"![](https://a.test/x.png)\n\nUnder it":        "Under it",
		"[A mould](https://a.test/m) of ~~wood~~ wire": "A mould of wood wire",
	} {
		if got := webpage.PlainText(markdown); got != want {
			t.Errorf("%q reads %q, want %q", markdown, got, want)
		}
	}
}
