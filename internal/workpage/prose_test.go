package workpage

import (
	"strings"
	"testing"
)

func set(doc string) string { return string(setProse(doc, "Autumn issue", false)) }

func TestProse(t *testing.T) {
	for _, c := range []struct{ name, doc, want string }{
		{"properties and the title are left out", "---\ntitle: x\ntags: [a]\n---\n\n# Autumn issue\n\nWords.", "<p>Words.</p>"},
		{"headings begin under the title of the page", "# One\n\n## Two\n\n### Three", "<h2>One</h2><h3>Two</h3><h4>Three</h4>"},
		{"a document that begins with small ones too", "### One\n\n#### Two", "<h2>One</h2><h3>Two</h3>"},
		{"a sign in code is no heading", "## A\n\n```sh\n# b\n```", "<h2>A</h2><pre># b</pre>"},
		{"marks", "**a** *b* _c_ ~~d~~ ==e== `f*g*` 2*3*4 snake_case_name", "<p><b>a</b> <em>b</em> <em>c</em> <s>d</s> <mark>e</mark> <code>f*g*</code> 2*3*4 snake_case_name</p>"},
		{"signs that were meant", `\*a\* \[b\]`, "<p>*a* [b]</p>"},
		{"a link leads out, one into Weft is its name", "[a](https://a.dev/x?b=1&c=2) @[b](weft://task/t1) [[Notes|c]] ![d](https://a.dev/i.png) [e](javascript:x)",
			`<p><a href="https://a.dev/x?b=1&amp;c=2" target="_blank" rel="noopener noreferrer nofollow">a</a> b c d e</p>`},
		{"a bare address", "see https://a.dev/x, then", `<p>see <a href="https://a.dev/x" target="_blank" rel="noopener noreferrer nofollow">a.dev/x</a>, then</p>`},
		{"lists in lists", "- a\n  - b\n  - c\n- d\n\n1. e\n2. f", "<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul><ol><li>e</li><li>f</li></ol>"},
		{"things to do", "- [ ] a\n- [x] b", `<ul class="ticks"><li data-open>a</li><li data-done>b</li></ul>`},
		{"a table", "| A | B |\n| --- | ---: |\n| 1 | 2 |\n| `x\\|y` | |", `<div class="wide"><table><thead><tr><th>A</th><th class="n">B</th></tr></thead><tbody><tr><td>1</td><td class="n">2</td></tr><tr><td><code>x|y</code></td><td class="n"></td></tr></tbody></table></div>`},
		{"a note", "> [!warning]- Mind\n> the **gap**", `<aside data-kind="warning"><b>Mind</b><p>the <b>gap</b></p></aside>`},
		{"a quote", "> one\n> two", "<blockquote><p>one two</p></blockquote>"},
		{"Chinese lines close up, others do not", "纸张\n和油墨\nand ink\nagain", "<p>纸张和油墨 and ink again</p>"},
		{"footnotes", "a[^1]\n\n[^1]: b", `<p>a<sup>1</sup></p><ol class="notes"><li>b</li></ol>`},
		{"what only the Studio knows", "[toc]\n\n:::columns\n\na\n\n:::\n\n<MetricCard label=\"x\" />\n\n<!-- b -->", "<p>a</p>"},
		{"a formula", "$$\nE = mc^2\n$$\n\n$x$ for $20 or $30", `<p class="formula"><i>E</i> = <i>m</i><i>c</i><sup>2</sup></p><p><span class="formula"><i>x</i></span> for $20 or $30</p>`},
		{"a drawing is a picture", "```weft-svg\n<svg onload=\"x()\"/>\n```", `<img class="drawing" alt="" src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9IngoKSIvPg==">`},
	} {
		if got := set(c.doc); got != c.want {
			t.Errorf("%s:\ngot  %s\nwant %s", c.name, got, c.want)
		}
	}
}

func TestProseTrustsNothing(t *testing.T) {
	for _, doc := range []string{
		"<script>alert(1)</script>", "**<img src=x onerror=alert(1)>**", "[x](javascript:alert(1))", "[a](https://a.dev\"onclick=\"x)",
		"| <script> | b |\n| --- | --- |\n| <iframe> | c |", "> [!note\"><script>] x\n> y", "```html\n<script>x</script>\n```", "- <style>*{}</style>",
		"```weft-ui\n{\"kind\":\"metrics\",\"items\":[{\"label\":\"<script>\",\"value\":\"<b>1</b>\"}]}\n```", "https://a.dev/\"><script>",
		"$<script>$", "[^\"><script>]: x", "\x01" + "0\x02`a`",
	} {
		got := set(doc)
		for _, bad := range []string{"<script", "<img src=x", "<iframe", "<style", "onclick=\"", "javascript:", "\x01"} {
			if strings.Contains(got, bad) {
				t.Errorf("%q lets %q through: %s", doc, bad, got)
			}
		}
	}
}

func TestDrawnBlocksAreReadable(t *testing.T) {
	block := func(json string) string { return "```weft-ui\n" + json + "\n```" }
	for _, c := range []struct{ name, doc, want string }{
		{"figures", block(`{"kind":"metrics","title":"Reach","items":[{"label":"Readers","value":1200,"delta":"+4%"},{"label":"Late","value":3,"delta":0},{"label":"Open","value":9,"delta":"2","trend":"down","hint":"less is *better*"}]}`),
			`<figure><figcaption>Reach</figcaption><dl class="figures"><div><dt>Readers</dt><dd>1200<small>+4%</small></dd></div><div><dt>Late</dt><dd>3<small>±0</small></dd></div><div><dt>Open</dt><dd>9<small>↓ 2</small></dd><dd class="hint">less is <em>better</em></dd></div></dl></figure>`},
		{"bars", block(`{"type":"bar-chart","data":[{"label":"Mon","value":2},{"label":"Tue","value":4}]}`),
			`<figure><div class="bars"><div><span>Mon</span><i style="width:50.0%"></i><b>2</b></div><div><span>Tue</span><i style="width:100.0%"></i><b>4</b></div></div></figure>`},
		{"a unit that is a word stands apart from its number", block(`{"type":"bar-chart","unit":"件","data":[{"label":"Mon","value":2}]}`), `<figure><div class="bars"><div><span>Mon</span><i style="width:100.0%"></i><b>2 件</b></div></div></figure>`},
		{"one that is a sign does not", block(`{"type":"bar-chart","unit":"%","data":[{"label":"Mon","value":2}]}`), `<figure><div class="bars"><div><span>Mon</span><i style="width:100.0%"></i><b>2%</b></div></div></figure>`},
		{"a comparison", block(`{"kind":"comparison","columns":["A",{"label":"B"}],"rows":[{"label":"Price","values":["$0",true]},["Export",false,"x"]]}`),
			`<figure><div class="wide"><table><thead><tr><th></th><th>A</th><th>B</th></tr></thead><tbody><tr><th>Price</th><td>$0</td><td>✓</td></tr><tr><th>Export</th><td>—</td><td>x</td></tr></tbody></table></div></figure>`},
		{"a comparison with a head for the names", block(`{"type":"comparison","columns":["What","A","B"],"rows":[["Price","$0","$9"],["Export",true,false]]}`),
			`<figure><div class="wide"><table><thead><tr><th>What</th><th>A</th><th>B</th></tr></thead><tbody><tr><th>Price</th><td>$0</td><td>$9</td></tr><tr><th>Export</th><td>✓</td><td>—</td></tr></tbody></table></div></figure>`},
		{"two assets", block(`{"type":"asset-compare","title":"Which","items":[{"title":"One","media":"image","stage":"curated","width":1600,"height":1200,"colors":["#f4efe6","red;x"],"tags":["a","<b>"]},{"title":"Two","media":"image","stage":"spark","size":2048}]}`),
			`<figure><figcaption>Which</figcaption><div class="wide"><table><thead><tr><th></th><th>One</th><th>Two</th></tr></thead><tbody><tr><th>Type</th><td>Picture</td><td>Picture</td></tr><tr><th>Dimensions</th><td>1600 × 1200</td><td></td></tr><tr><th>Size</th><td></td><td>2 KB</td></tr><tr><th>Stage</th><td>Curated</td><td>Spark</td></tr><tr><th>Colours</th><td><span class="dots"><i style="background-color:#f4efe6"></i></span></td><td></td></tr><tr><th>Tags</th><td>a, &lt;b&gt;</td><td></td></tr></tbody></table></div></figure>`},
		{"a choice", block(`{"type":"select-list","options":[{"label":"Web"},{"label":"Print","selected":true,"description":"On paper"},{"label":"Both"}]}`),
			`<figure><ul class="steps"><li><b>Print</b><p>On paper</p></li></ul></figure>`},
		{"steps", block(`{"kind":"timeline","steps":[{"title":"Print","date":"May","description":"On paper"},"Bind"]}`),
			`<figure><ol class="steps"><li><b>Print</b><time>May</time><p>On paper</p></li><li><b>Bind</b></li></ol></figure>`},
		{"things to do", block(`{"kind":"checklist","items":[{"label":"a","done":true},"b"]}`), `<figure><ul class="ticks"><li data-done>a</li><li data-open>b</li></ul></figure>`},
		{"one this does not know", block(`{"kind":"orbit","items":[]}`), ""},
		{"no JSON at all", block(`{"kind":`), ""},
	} {
		if got := set(c.doc); got != c.want {
			t.Errorf("%s:\ngot  %s\nwant %s", c.name, got, c.want)
		}
	}
}

func TestFormulasAreReadable(t *testing.T) {
	for src, want := range map[string]string{
		`\pi r^2`:                              "π <i>r</i><sup>2</sup>",
		`x_{i+1} \leq \alpha`:                  "<i>x</i><sub><i>i</i>+1</sub> ≤ α",
		`\frac{a+b}{c}`:                        "(<i>a</i>+<i>b</i>)/<i>c</i>",
		`\sqrt{x}`:                             "√<i>x</i>",
		`\sin\theta`:                           "sin θ",
		`\text{size} < 3`:                      "size &lt; 3",
		`\unknown{x}`:                          "unknown<i>x</i>",
		`\sum_{i=1}^{n} i`:                     "∑<sub><i>i</i>=1</sub><sup><i>n</i></sup> <i>i</i>",
		`{a`:                                   "<i>a</i>",
		`x^`:                                   "<i>x</i><sup></sup>",
		`\`:                                    "",
		`\begin{aligned} a &= b \end{aligned}`: "<i>a</i> = <i>b</i>",
	} {
		if got := setFormula(src); got != want {
			t.Errorf("%s: got %s, want %s", src, got, want)
		}
	}
}
