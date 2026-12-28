package webpage_test

import (
	"context"
	"strconv"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/webpage"
)

func markdownOf(t *testing.T, body string) webpage.Page {
	t.Helper()
	p, err := webpage.New(webpage.Options{}).Read(context.Background(), "https://example.com/page", webpage.ReadOptions{Snapshot: "<main>" + body + "</main>"})
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func TestMarkdown(t *testing.T) {
	cases := []struct{ name, html, want string }{
		{"no space where the page has none", `<p><b>a</b>b</p>`, `**a**b`},
		{"no space between Chinese and a link", `<p>中文<a href="/l">链接</a>中文</p>`, `中文[链接](https://example.com/l)中文`},
		{"one space where the page has white space", "<p>one \n\t <em> two </em>\n three</p>", `one *two* three`},
		{"a space in an empty element", `<p>a<span> </span>b</p>`, `a b`},
		{"labels that only the style keeps apart", `<div><span class="t">News</span><span class="t">Our fonts</span></div>`, `News Our fonts`},
		{"links side by side", `<p><a href="/n">News</a><a href="/f">Fonts</a></p>`, `[News](https://example.com/n) [Fonts](https://example.com/f)`},
		{"a word whose letters stand in boxes", `<h2>T</h2><p><span class="c">M</span><span class="c">c</span><span class="c">D</span><span>onald</span> <span class="w">type</span><span class="w">face</span></p>`, "## T\n\nMcDonald typeface"},
		{"letters next to small ones", `<p>H<sub>2</sub>O</p>`, `H2O`},
		{"code in a line", `<p>Run <code>a&lt;b</code> or <code>x` + "`" + `y</code>.</p>`, "Run `a<b` or ``x`y``."},
		{"code is kept as written", "<pre><code>func main() {\n\tif x {\n\n\t\ty()   // three   spaces\n\t}\n}\n</code></pre>",
			"```\nfunc main() {\n\tif x {\n\n\t\ty()   // three   spaces\n\t}\n}\n```"},
		{"code with line breaks and boxes", `<pre><div><span>one</span></div><div>  two</div>three<br>four</pre>`, "```\none\n  two\nthree\nfour\n```"},
		{"a fence inside code", "<pre>```\nx\n```</pre>", "````\n```\nx\n```\n````"},
		{"a language that would run is left out", `<pre class="language-mdx-ui"><code>&lt;MetricGrid/&gt;</code></pre>`, "```\n<MetricGrid/>\n```"},
		{"numbered and nested lists", `<ol><li>One<ol><li>A</li></ol></li><li>Two</li></ol>`, "1. One\n   1. A\n2. Two"},
		{"a list right inside a list", `<ul><li>One</li><ul><li>Under</li></ul></ul>`, "- One\n  - Under"},
		{"paragraphs inside an item", `<ul><li><p>First.</p><p>Second.</p></li></ul>`, "- First.  \n  Second."},
		{"quotes inside quotes", `<blockquote><p>a</p><blockquote><p>b</p></blockquote></blockquote>`, "> a\n>\n> > b"},
		{"line breaks", `<p>one<br>two<br><br>three<br></p>`, "one  \ntwo\n\nthree"},
		{"a rule between parts", `<p>a</p><hr><hr><p>b</p><hr>`, "a\n\n---\n\nb"},
		{"marks", `<p><strong>bold</strong> <em>slanted</em> <del>gone</del> <b><i>both</i></b></p>`, "**bold** *slanted* ~~gone~~ ***both***"},
		{"a colon stays outside the marks", `<p><strong>Note:</strong> x</p><p><strong>注意：</strong>下面</p>`, "**Note**: x\n\n**注意**：下面"},
		{"a table of facts", `<table><tr><th>Name</th><th>Size</th></tr><tr><td>A | B</td><td><p>small</p></td></tr></table>`,
			"| Name | Size |\n| --- | --- |\n| A \\| B | small |"},
		{"cells that span", `<table><tr><th>a</th><th>b</th><th>c</th></tr><tr><td rowspan="2">1</td><td colspan="2">2</td></tr><tr><td>3</td><td>4</td></tr></table>`,
			"| a | b | c |\n| --- | --- | --- |\n| 1 | 2 |  |\n|  | 3 | 4 |"},
		{"a box of facts", `<table><caption>帘纹纸</caption><tr><td colspan="2"><p>Seen against the light</p></td></tr><tr><th>Made <i>on</i>:</th><td>A <a href="/m">mould</a></td></tr>` +
			`<tr><th>用途</th><td><ul><li>信纸</li><li>扉页</li></ul></td></tr><tr><th>Mill</th><td></td></tr></table>`,
			"帘纹纸\n\nSeen against the light\n\n- **Made on**: A [mould](https://example.com/m)\n- **用途**：信纸 · 扉页\n- **Mill**"},
		{"named rows of several columns are a table", `<table><tr><th>macOS</th><td>13</td><td>14</td></tr><tr><th>Linux</th><td>5</td><td>6</td></tr></table>`,
			"| macOS | 13 | 14 |\n| --- | --- | --- |\n| Linux | 5 | 6 |"},
		{"one row more than a name and a value", `<table><tr><th>A4</th><td>210 mm</td></tr><tr><th>A5</th><td>148 mm</td></tr><tr><th>Letter</th><td>216 mm</td><td>US</td></tr></table>`,
			"| A4 | 210 mm |  |\n| --- | --- | --- |\n| A5 | 148 mm |  |\n| Letter | 216 mm | US |"},
		{"a table that only places things", `<table role="presentation"><tr><td><p>Left words.</p></td><td><p>Right words.</p></td></tr><tr><td>Below.</td></tr></table>`,
			"Left words.\n\nRight words.\n\nBelow."},
		{"a table around a layout", `<table><tr><td><table><tr><td>a</td><td>b</td></tr></table></td></tr><tr><td><p>c</p></td></tr></table>`,
			"a\n\nb\n\nc"},
		{"a picture with its caption", `<figure><img src="/a.jpg" alt="A poster wall"><figcaption>The wall in March.</figcaption></figure>`,
			"![A poster wall](https://example.com/a.jpg)\n\nThe wall in March."},
		{"a caption keeps its picture, described or not", `<figure><a href="/large.jpg"><img src="/a.jpg" alt=""></a><figcaption>The wall in March.</figcaption></figure>`,
			"![](https://example.com/a.jpg)\n\nThe wall in March."},
		{"one caption for several pictures", `<figure><img src="/a.jpg" alt=""><img src="/b.jpg" alt=""><figcaption>Both walls.</figcaption></figure>`, "Both walls."},
		{"a figure without words", `<p>x</p><figure><img src="/a.jpg" alt=""></figure>`, "x"},
		{"pictures that say nothing", `<p>x<img src="/a.jpg" alt=""><img src="/b.png" alt="image"><img src="/c.png" alt="c.png"><img src="/d.png" alt="Logo"></p>`, "x"},
		{"emoji drawn as pictures", `<p>Well done <img src="/e.png" alt="🎉"></p>`, "Well done 🎉"},
		{"terms and meanings", `<dl><dt>Gutter</dt><dd>The inner margin.</dd><dt>出血</dt><dd>裁切线外多印的部分。</dd></dl>`,
			"- **Gutter**: The inner margin.\n- **出血**：裁切线外多印的部分。"},
		{"a link around a card", `<a href="/x"><h3>Card</h3><p>About it.</p></a>`, "### [Card](https://example.com/x)\n\nAbout it."},
		{"a card without a heading", `<a href="/x"><div>First line</div><div>Second</div></a>`, "[First line](https://example.com/x)\n\nSecond"},
		{"a card that is only a list", `<a href="/x"><ul><li>Fast</li><li>Small</li></ul></a>`, "- Fast\n- Small\n\n[Fast Small](https://example.com/x)"},
		{"a picture and the title of a card", `<a href="/x"><img src="/p.jpg" alt="Blue vase"><h3>Blue vase</h3></a>`, "### [Blue vase](https://example.com/x)"},
		{"links that go nowhere else", `<p><a href="#top">Up</a> <a href="javascript:void(0)">menu</a> <a href="mailto:a@b.test">mail</a> <a>bare</a></p>`,
			"Up menu mail bare"},
		{"brackets in words and addresses", `<p><a href="/a_(b)?q=x y">[1] The (second)</a></p>`, "[(1) The (second)](https://example.com/a_%28b%29?q=x%20y)"},
		{"a row of names becomes a list", `<div><a href="/1">one</a> · <a href="/2">two</a> · <a href="/3">three</a> · <a href="/4">four</a> · <a href="/5">five</a> · <a href="/6">six</a></div>`,
			"- [one](https://example.com/1)\n- [two](https://example.com/2)\n- [three](https://example.com/3)\n- [four](https://example.com/4)\n- [five](https://example.com/5)\n- [six](https://example.com/6)"},
		{"words that look like Markdown", `<p># not a heading</p><p>&gt; not a quote</p><p>&lt;script&gt;x&lt;/script&gt;</p>`,
			"\\# not a heading\n\n\\> not a quote\n\n\\<script>x</script>"},
		{"a heading that links and marks itself", `<h2 id="a">Setting up<a class="headerlink" href="#a">¶</a></h2><p>x</p>`, "## Setting up\n\nx"},
		{"the heading of the page is there once", `<h1 class="on-phones">Setting up</h1><h1>Setting up</h1><p>x</p>`, "# Setting up\n\nx"},
		{"and it is there when the text has none", `<p><a href="/">Back</a> to the list, where the other notes are kept.</p>`, "[Back](https://example.com/) to the list, where the other notes are kept."},
		{"a heading that folds", `<h3><button>Is it free?</button></h3><div><p>Yes.</p></div>`, "### Is it free?\n\nYes."},
		{"hidden parts", `<p>shown</p><p hidden>a</p><p style="display:none">b</p><p class="sr-only">c</p><p aria-hidden="true">d</p><p class="hidden md:block">wide</p>`,
			"shown\n\nwide"},
		{"menus, forms and side columns", `<nav><a href="/a">Menu</a></nav><aside>Aside words</aside><form><p>Form words</p></form><footer>Foot words</footer><p>The text itself, which is long enough to matter here.</p>`,
			"The text itself, which is long enough to matter here."},
		{"a note to the reader is not a side column", `<article><p>The text itself, which is long enough to matter here.</p><aside class="note"><p>Mind the gap.</p></aside></article>`,
			"The text itself, which is long enough to matter here.\n\nMind the gap."},
		{"class names that only look like chrome", `<div class="commentary"><p>Commentary stays.</p></div><div class="banner"><p>A hero called banner stays.</p></div><section id="related-work"><h2>Related work</h2><p>Earlier systems.</p></section><div class="layout-with-sidebar"><p>So does this.</p></div>`,
			"Commentary stays.\n\nA hero called banner stays.\n\n## Related work\n\nEarlier systems.\n\nSo does this."},
		{"names that only mean something on a wiki", `<p>The text itself, which is long enough to matter here.</p><div class="noprint navbox"><p>Stays.</p></div>`,
			"The text itself, which is long enough to matter here.\n\nStays."},
		{"class words that are chrome", `<p>The text itself, which is long enough to matter here.</p><div class="post-comments"><p>no</p></div><div class="siteNav"><a href="/x">no</a></div><div id="cookie_law"><p>no</p></div><ul class="breadcrumbs"><li>no</li></ul>`,
			"The text itself, which is long enough to matter here."},
		{"what holds most of the page is never dropped", `<div class="sidebar popup newsletter"><p>The whole text of this page sits in a box with unlucky class names, and it must stay.</p></div><p>ok</p>`,
			"The whole text of this page sits in a box with unlucky class names, and it must stay.\n\nok"},
		{"nor is it for being hidden until scripts run", `<div style="display: none"><p>The whole text of this page is hidden until a script shows it, and it must stay.</p></div><p>ok</p>`,
			"The whole text of this page is hidden until a script shows it, and it must stay.\n\nok"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := markdownOf(t, c.html).Text; got != c.want {
				t.Fatalf("html %s\ngot:\n%q\nwant:\n%q", c.html, got, c.want)
			}
		})
	}
}

// A comment thread is the content of a forum page; under an article it is not.
func TestCommentThreads(t *testing.T) {
	post := func(i string) string {
		return `<div class="comment"><p>Reply ` + i + ` says that paper should be stored flat, away from the sun, and never in a garage.</p></div>`
	}
	thread := `<h1>How do you store prints?</h1><div class="comments">` + post("1") + post("2") + post("3") + post("4") + post("5") + `</div>`
	if got := markdownOf(t, thread).Text; !strings.Contains(got, "Reply 1") || !strings.Contains(got, "Reply 5") {
		t.Fatalf("a thread without its replies: %q", got)
	}
	long := `<article><h1>Storing prints</h1><p>` + strings.Repeat("Keep prints flat in a drawer with tissue between them. ", 8) +
		`</p></article><section id="comments">` + strings.Repeat(post("x"), 12) + `</section>`
	if got := markdownOf(t, long).Text; strings.Contains(got, "Reply") || !strings.Contains(got, "tissue") {
		t.Fatalf("replies came along with the article: %q", got)
	}
	// Without an article element, under the text in the same box, and longer than it.
	beside := `<h1>Storing prints</h1><p>` + strings.Repeat("Keep prints flat in a drawer with tissue between them. ", 8) +
		`</p><div id="comments">` + strings.Repeat(post("y"), 12) + `</div>`
	if got := markdownOf(t, beside).Text; strings.Contains(got, "Reply") || !strings.Contains(got, "tissue") {
		t.Fatalf("replies came along with the text: %q", got)
	}
	// Replies under the text with nothing around them.
	loose := `<h1>Storing prints</h1><p>` + strings.Repeat("Keep prints flat in a drawer with tissue between them. ", 8) + `</p>` +
		strings.Repeat(post("w"), 3)
	if got := markdownOf(t, loose).Text; strings.Contains(got, "Reply") {
		t.Fatalf("loose replies came along: %q", got)
	}
	// The same where only the section says what it is and the replies are plain list items.
	plainList := `<h1>Storing prints</h1><p>` + strings.Repeat("Keep prints flat in a drawer with tissue between them. ", 8) +
		`</p><section id="comments"><h2>Answers</h2><ol>` +
		strings.Repeat(`<li><p>Reply z says that paper should be stored flat, away from the sun, and never in a garage.</p></li>`, 12) + `</ol></section>`
	if got := markdownOf(t, plainList).Text; strings.Contains(got, "Reply") || strings.Contains(got, "Answers") {
		t.Fatalf("a plain comment section came along: %q", got)
	}
}

func TestLinks(t *testing.T) {
	w := newWeb(t)
	var many strings.Builder
	for i := range webpage.MaxLinks + 100 {
		many.WriteString(`<li><a href="/item/` + strconv.Itoa(i) + `">Item</a></li>`)
	}
	w.html("shop.test/all", `<header><a href="/home">Home</a></header><main><h1>All</h1><p>
<a href="/a?utm_source=x#frag">First <em>thing</em></a>, <a href="https://other.test/b">second</a>, <a href="http://www.shop.test/c">third</a>,
<a href="/a">first again</a>, <a href="/d" title="Named by its title"><svg></svg></a>, <a href="/e"><img src="/e.png" alt="Named by its picture"></a>,
<a href="/f"></a>, <a href="/long">`+strings.Repeat("很长的名字", 40)+`</a>, <a href="ftp://x.test/">no</a>, <a href="http://127.0.0.1/">no</a></p>
<ul>`+many.String()+`</ul></main><footer><a href="/legal">Legal</a></footer>`)
	p := w.read("http://shop.test/all")
	if len(p.Links) != webpage.MaxLinks {
		t.Fatalf("%d links", len(p.Links))
	}
	want := []webpage.Link{
		{URL: "http://shop.test/a", Text: "First thing", SameSite: true},
		{URL: "https://other.test/b", Text: "second"},
		{URL: "http://www.shop.test/c", Text: "third", SameSite: true},
		{URL: "http://shop.test/d", Text: "Named by its title", SameSite: true},
		{URL: "http://shop.test/e", Text: "Named by its picture", SameSite: true},
		{URL: "http://shop.test/long", Text: string([]rune(strings.Repeat("很长的名字", 40))[:120]), SameSite: true},
	}
	for i, l := range want {
		if p.Links[i] != l {
			t.Errorf("link %d = %+v, want %+v", i, p.Links[i], l)
		}
	}
	// The menu and the footer come after what the page says, and only while there is room.
	w.html("shop.test/few", `<header><a href="/home">Home</a></header><main><h1>Few</h1><p><a href="/a">A</a></p></main><footer><a href="/legal">Legal</a></footer>`)
	p = w.read("http://shop.test/few")
	if len(p.Links) != 3 || p.Links[0].Text != "A" || p.Links[1].Text != "Home" || p.Links[2].Text != "Legal" {
		t.Fatalf("links = %+v", p.Links)
	}
}

func TestTitles(t *testing.T) {
	cases := []struct{ name, head, body, want, site string }{
		{"the tab is the site's name", `<title>Acme</title><meta property="og:title" content="Real title">`, "", "Real title", "acme.test"},
		{"og:title first", `<title>Real title - long tail</title><meta property="og:title" content="Real title">`, "", "Real title", "acme.test"},
		{"a bar", `<title>Real title | Acme Works</title><meta property="og:site_name" content="Acme Works">`, "", "Real title", "Acme Works"},
		{"a hyphen with the site's name", `<title>Real title - Acme</title>`, "", "Real title", "acme.test"},
		{"an underscore", `<title>纸张的选择_印刷笔记</title><meta property="og:site_name" content="印刷笔记">`, "", "纸张的选择", "印刷笔记"},
		{"the site first, inside the site", `<title>Acme - Real title</title>`, "", "Real title", "acme.test"},
		{"the tail beside the heading", `<title>Real title · A magazine about paper</title>`, `<h1>Real title</h1>`, "Real title", "acme.test"},
		{"a hyphen that joins words", `<title>A well-known fact - or two</title>`, "", "A well-known fact - or two", "acme.test"},
		{"only the site name anywhere", `<title>Acme</title><meta property="og:title" content="Acme">`, `<h1>Heading of the page</h1>`, "Heading of the page", "acme.test"},
		{"no title at all", ``, "", "acme.test", "acme.test"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newWeb(t)
			w.html("acme.test/post", `<head>`+c.head+`</head><body><main>`+c.body+`<p>`+prose+`</p></main></body>`)
			if p := w.read("http://acme.test/post"); p.Title != c.want || p.Site != c.site {
				t.Fatalf("title %q, site %q; want %q, %q", p.Title, p.Site, c.want, c.site)
			}
		})
	}
}

func TestDatesIconsAndDescriptions(t *testing.T) {
	dates := map[string]string{
		"in @graph":            `<script type="application/ld+json">{"@graph":[{"@type":"WebSite"},{"@type":"Article","datePublished":"2026-05-06T14:30:00"}]}</script>`,
		"in a list":            `<script type="application/ld+json">[{"@type":"BreadcrumbList"},{"@type":["NewsArticle"],"datePublished":"2026-05-06T14:30"}]</script>`,
		"without a time zone":  `<meta property="article:published_time" content="2026-05-06 14:30:00">`,
		"a time in the text":   `<main><time datetime="2026-05-06T14:30">6 May</time></main>`,
		"written in the basic": `<meta name="date" content="2026/05/06 14:30">`,
	}
	for name, head := range dates {
		w := newWeb(t)
		w.html("acme.test/d", head+`<p>`+prose+`</p>`)
		p := w.read("http://acme.test/d")
		if got := p.Published.Format("2006-01-02 15:04 MST"); got != "2026-05-06 14:30 UTC" {
			t.Errorf("%s: published %v", name, p.Published)
		}
	}
	icons := map[string]struct{ head, want string }{
		"a vector wins":          {`<link rel="icon" href="/a.png" sizes="512x512"><link rel="icon" href="/b.svg" type="image/svg+xml">`, "/b.svg"},
		"the largest PNG":        {`<link rel="icon" href="/16.png" sizes="16x16"><link rel="icon" href="/192.png" sizes="192x192"><link rel="shortcut icon" href="/x.ico">`, "/192.png"},
		"the Apple touch icon":   {`<link rel="icon" href="/x.ico" sizes="48x48"><link rel="apple-touch-icon" href="/touch.png">`, "/touch.png"},
		"none named":             {``, "/favicon.ico"},
		"a mask icon is not one": {`<link rel="mask-icon" href="/mask.svg" color="black"><link rel="icon" href="/x.png">`, "/x.png"},
	}
	for name, c := range icons {
		w := newWeb(t)
		w.html("acme.test/i", c.head+`<p>`+prose+`</p>`)
		if p := w.read("http://acme.test/i"); p.IconURL != "http://acme.test"+c.want {
			t.Errorf("%s: icon %q", name, p.IconURL)
		}
	}
	w := newWeb(t)
	w.html("acme.test/x", "<meta name=\"description\" content=\"First line,\n\n   second line.\"><p>"+prose+"</p>")
	if p := w.read("http://acme.test/x"); p.Description != "First line, second line." {
		t.Errorf("description %q", p.Description)
	}
}
