package webpage

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

func (r *renderer) list(c *collector, n *html.Node) {
	number := 1
	if start, err := strconv.Atoi(attr(n, "start")); err == nil {
		number = start
	}
	var items []string
	for child := n.FirstChild; child != nil; child = child.NextSibling {
		if child.Type != html.ElementNode || r.sift.drop(child) || r.written > MaxText {
			continue
		}
		if (child.DataAtom == atom.Ul || child.DataAtom == atom.Ol) && len(items) > 0 {
			// A list right inside a list belongs to the item before it.
			if nested := r.itemText(child); nested != "" {
				items[len(items)-1] += "\n" + indent(nested, 2, true)
			}
			continue
		}
		if v, err := strconv.Atoi(attr(child, "value")); err == nil {
			number = v
		}
		text := r.itemText(child)
		if text == "" {
			continue
		}
		marker := "- "
		if n.DataAtom == atom.Ol {
			marker = fmt.Sprintf("%d. ", number)
			number++
		}
		items = append(items, marker+indent(text, len(marker), false))
	}
	if len(items) > 0 {
		c.add(block{md: strings.Join(items, "\n"), kind: listBlock})
	}
}

// itemText is one entry of a list: its paragraphs on lines of their own, and the lists inside it.
func (r *renderer) itemText(n *html.Node) string {
	var sub collector
	if n.DataAtom == atom.Ul || n.DataAtom == atom.Ol {
		r.list(&sub, n)
	} else {
		if box := find(n, func(e *html.Node) bool { return e.DataAtom == atom.Input && attr(e, "type") == "checkbox" }); box != nil {
			mark := "[ ]"
			for _, a := range box.Attr {
				if a.Key == "checked" {
					mark = "[x]"
				}
			}
			sub.line.mark(mark)
			sub.line.space = true
		}
		r.children(&sub, n)
	}
	sub.flush()
	var b strings.Builder
	for i, part := range sub.blocks {
		sub.blocks[i] = asEmphasis(part)
		part = sub.blocks[i]
		switch {
		case i == 0:
		case part.kind == listBlock:
			b.WriteString("\n")
		case part.kind == codeBlock || part.kind == otherBlock || sub.blocks[i-1].kind != paragraph:
			b.WriteString("\n\n")
		default:
			b.WriteString("  \n")
		}
		b.WriteString(part.md)
	}
	return b.String()
}

// indent moves every line but the first to the right; with first, the first too.
func indent(s string, width int, first bool) string {
	pad := strings.Repeat(" ", width)
	lines := strings.Split(s, "\n")
	for i, line := range lines {
		if line != "" && (i > 0 || first) {
			lines[i] = pad + line
		}
	}
	return strings.Join(lines, "\n")
}

func (r *renderer) definitions(c *collector, n *html.Node) {
	var items []string
	var visit func(*html.Node)
	visit = func(n *html.Node) {
		for child := n.FirstChild; child != nil; child = child.NextSibling {
			if child.Type != html.ElementNode || r.sift.drop(child) {
				continue
			}
			switch child.DataAtom {
			case atom.Dt:
				if term := r.itemText(child); term != "" {
					items = append(items, "- **"+strings.Trim(term, "*")+"**")
				}
			case atom.Dd:
				text := r.itemText(child)
				switch {
				case text == "":
				case len(items) == 0:
					items = append(items, "- "+indent(text, 2, false))
				case strings.HasSuffix(items[len(items)-1], "**"):
					term := strings.TrimSuffix(strings.TrimPrefix(items[len(items)-1], "- **"), "**")
					items[len(items)-1] = "- " + defined(term, indent(text, 2, false))
				default:
					items[len(items)-1] += "  \n  " + indent(text, 2, false)
				}
			default: // many pages wrap each pair in a div
				visit(child)
			}
		}
	}
	visit(n)
	if len(items) > 0 {
		c.add(block{md: strings.Join(items, "\n"), kind: listBlock})
	}
}

// defined writes a name and what is said about it, with the colon of the language the name is in.
func defined(name, said string) string {
	if endsWithHan(name) {
		return "**" + name + "**：" + said
	}
	return "**" + name + "**: " + said
}

func endsWithHan(s string) bool {
	r, _ := utf8.DecodeLastRuneInString(s)
	return unicode.Is(unicode.Han, r)
}

func (r *renderer) pre(c *collector, n *html.Node) {
	code := verbatim(n)
	if strings.TrimSpace(code) == "" {
		return
	}
	r.written += utf8.RuneCountInString(code)
	fence := strings.Repeat("`", max(3, longestRun(code, '`')+1))
	c.add(block{md: fence + codeLanguage(n) + "\n" + code + "\n" + fence, kind: codeBlock})
}

var lineNumberWords = wordSet("linenos lineno gutter")

// verbatim is the text of a block of code, line by line as it is written.
func verbatim(n *html.Node) string {
	var b strings.Builder
	newLine := func() {
		if b.Len() > 0 && !strings.HasSuffix(b.String(), "\n") {
			b.WriteByte('\n')
		}
	}
	var visit func(*html.Node)
	visit = func(n *html.Node) {
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			switch {
			case c.Type == html.TextNode:
				b.WriteString(c.Data)
			case c.DataAtom == atom.Br:
				b.WriteByte('\n')
			case c.DataAtom == atom.Button || neverText(c) || isHidden(c) || hasWord(classWords(c), lineNumberWords):
			case c.DataAtom == atom.Div || c.DataAtom == atom.Li || c.DataAtom == atom.P || c.DataAtom == atom.Tr:
				newLine()
				visit(c)
				newLine()
			default:
				visit(c)
			}
		}
	}
	visit(n)
	code := strings.ReplaceAll(strings.ReplaceAll(b.String(), "\r\n", "\n"), "\u00a0", " ")
	return strings.TrimRight(strings.TrimLeft(code, "\n"), " \n\t")
}

var languageClass = regexp.MustCompile(`(?:^|\s)(?:language-|lang-|highlight-source-|brush:\s*)([A-Za-z0-9+#-]+)`)

// knownLanguages are the names kept on a block of code. Others are left out: Weft runs some languages as live parts of a
// document, which words from the web must never do.
var knownLanguages = wordSet("bash c clojure console cpp c++ cs csharp css dart diff dockerfile elixir erlang glsl go graphql " +
	"haskell html ini java javascript js json jsx kotlin less lua makefile markdown md objc perl php powershell python py r " +
	"ruby rb rust rs scala scss sh shell sql swift toml ts tsx typescript vue svelte wgsl xml yaml yml zsh")

func codeLanguage(pre *html.Node) string {
	places := []*html.Node{pre}
	if code := find(pre, func(n *html.Node) bool { return n.DataAtom == atom.Code }); code != nil {
		places = append(places, code)
	}
	for n, i := pre.Parent, 0; n != nil && i < 2; n, i = n.Parent, i+1 {
		places = append(places, n)
	}
	for _, n := range places {
		name := attr(n, "data-lang") + attr(n, "data-language")
		if m := languageClass.FindStringSubmatch(attr(n, "class")); m != nil && name == "" {
			name = m[1]
		}
		if name = strings.ToLower(name); knownLanguages[name] {
			return name
		}
	}
	return ""
}

func (r *renderer) quote(c *collector, n *html.Node) {
	var sub collector
	r.children(&sub, n)
	sub.flush()
	if len(sub.blocks) == 0 {
		return
	}
	var parts []string
	for _, b := range sub.blocks {
		parts = append(parts, b.md)
	}
	lines := strings.Split(strings.Join(parts, "\n\n"), "\n")
	for i, line := range lines {
		lines[i] = strings.TrimSuffix("> "+line, " ")
		if strings.HasSuffix(line, "  ") {
			lines[i] = "> " + line
		}
	}
	c.add(block{md: strings.Join(lines, "\n"), kind: otherBlock})
}

// asEmphasis writes a heading that stands inside a list or a table as bold words: there it starts no chapter.
func asEmphasis(b block) block {
	if b.kind != headingBlock {
		return b
	}
	return block{md: "**" + strings.TrimSpace(b.md[b.level:]) + "**"}
}
