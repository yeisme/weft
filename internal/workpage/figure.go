package workpage

import (
	"encoding/json"
	"fmt"
	"html"
	"maps"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// A block an Agent has drawn into a document is JSON. In the Studio it is a part one can use; here it is the same facts as
// a list, a table or a row of bars. A kind this does not know is left out: nobody wants to read JSON.

type fields map[string]any

func (f fields) first(keys ...string) any {
	for _, key := range keys {
		if v := f[key]; v != nil {
			return v
		}
	}
	return nil
}

func (f fields) list(keys ...string) []any {
	items, _ := f.first(keys...).([]any)
	return items[:min(len(items), 30)]
}

func (f fields) text(keys ...string) string { return words(f.first(keys...)) }

func words(v any) string {
	switch v := v.(type) {
	case string:
		return strings.TrimSpace(v)
	case float64:
		return strconv.FormatFloat(math.Round(v*100)/100, 'f', -1, 64)
	case bool:
		if v {
			return "✓"
		}
		return "—"
	}
	return ""
}

func fieldsOf(v any, alone string) fields {
	if f, ok := v.(map[string]any); ok {
		return f
	}
	return fields{alone: v}
}

var numberRe = regexp.MustCompile(`-?\d[\d,]*(?:\.\d+)?`)

func number(v any) (float64, bool) {
	if n, ok := v.(float64); ok {
		return n, true
	}
	s, _ := v.(string)
	n, err := strconv.ParseFloat(strings.ReplaceAll(numberRe.FindString(s), ",", ""), 64)
	return n, err == nil
}

var nothingRe = regexp.MustCompile(`^0(\.0+)?\s*%?$`)

// change says which way a number went where its words do not, and marks no change at all, so that a lone 0 is not read as
// a part of the number.
func change(m fields) string {
	delta := m.text("delta", "change")
	switch first, _ := utf8.DecodeRuneInString(delta); {
	case nothingRe.MatchString(delta):
		return "±" + delta
	case delta == "" || strings.ContainsRune("+-−±↑↓▲▼", first):
	case m.text("trend") == "up":
		return "↑ " + delta
	case m.text("trend") == "down":
		return "↓ " + delta
	}
	return delta
}

// withUnit sets a space before a unit that is a word, and none before a sign or a lone letter.
func withUnit(n, unit string) string {
	if first, size := utf8.DecodeRuneInString(unit); unicode.IsLetter(first) && (len(unit) > 1 || size > 1) {
		return n + " " + unit
	}
	return n + unit
}

func (p *prose) figure(raw string) {
	var one map[string]any
	if json.Unmarshal([]byte(raw), &one) != nil {
		var many []map[string]any
		if json.Unmarshal([]byte(raw), &many) != nil {
			return
		}
		for _, spec := range many {
			p.spec(spec)
		}
		return
	}
	p.spec(one)
}

func (p *prose) spec(f fields) {
	var b strings.Builder
	say := func(tag, text string) {
		if text != "" {
			b.WriteString("<" + tag + ">" + inline(text) + "</" + tag + ">")
		}
	}
	switch strings.ToLower(f.text("type", "kind", "component")) {
	case "metrics", "metric", "kpi", "kpis", "stats", "stat":
		for _, item := range f.list("items", "metrics", "data", "stats") {
			m := fieldsOf(item, "label")
			b.WriteString("<div>")
			say("dt", m.text("label", "name", "title"))
			b.WriteString("<dd>" + inline(m.text("value", "amount", "number")))
			say("small", change(m))
			b.WriteString("</dd>")
			if hint := m.text("hint", "note", "description"); hint != "" {
				b.WriteString(`<dd class="hint">` + inline(hint) + "</dd>")
			}
			b.WriteString("</div>")
		}
		p.titled(f, "dl", "figures", b.String())
	case "bar-chart", "barchart", "bar", "chart":
		p.titled(f, "div", "bars", bars(f))
	case "comparison", "compare", "table":
		p.titled(f, "div", "wide", comparison(f))
	case "asset-compare":
		p.titled(f, "div", "wide", p.assets(f))
	case "select-list", "select", "dropdown", "options", "choices":
		// Only what was chosen. The others stay with whoever wrote it.
		options := f.list("options", "items", "choices", "data")
		for i, option := range options {
			o := fieldsOf(option, "label")
			if chosen, _ := o.first("selected", "default").(bool); !chosen && i > 0 {
				continue
			}
			b.Reset()
			b.WriteString("<li>")
			say("b", o.text("label", "title", "name"))
			say("p", o.text("description", "hint", "note"))
			b.WriteString("</li>")
		}
		p.titled(f, "ul", "steps", b.String())
	case "timeline", "steps", "roadmap":
		for _, step := range f.list("steps", "items", "events", "milestones") {
			s := fieldsOf(step, "title")
			b.WriteString("<li>")
			say("b", s.text("title", "label", "name"))
			say("time", s.text("date", "time", "when"))
			say("p", s.text("description", "body", "detail"))
			b.WriteString("</li>")
		}
		p.titled(f, "ol", "steps", b.String())
	case "cards", "card", "list":
		for _, card := range f.list("items", "cards", "data") {
			c := fieldsOf(card, "title")
			b.WriteString("<li>")
			say("b", c.text("title", "label", "name"))
			say("p", c.text("body", "description", "text"))
			b.WriteString("</li>")
		}
		p.titled(f, "ul", "steps", b.String())
	case "checklist", "todo", "tasks":
		for _, item := range f.list("items", "tasks", "steps", "data") {
			c := fieldsOf(item, "label")
			state := " data-open"
			if done, _ := c.first("checked", "done", "completed").(bool); done {
				state = " data-done"
			}
			b.WriteString("<li" + state + ">" + inline(c.text("label", "title", "text", "name")) + "</li>")
		}
		p.titled(f, "ul", "ticks", b.String())
	case "callout":
		p.out.WriteString(`<aside data-kind="note">`)
		if title := f.text("title"); title != "" {
			p.out.WriteString("<b>" + inline(title) + "</b>")
		}
		p.out.WriteString("<p>" + inline(f.text("body", "text", "message", "description")) + "</p></aside>")
	}
}

func comparison(f fields) string {
	type row struct {
		name   string
		values []any
	}
	var rows []row
	for _, raw := range f.list("rows", "features", "items") {
		if cells, ok := raw.([]any); ok && len(cells) > 0 {
			rows = append(rows, row{words(cells[0]), cells[1:]})
			continue
		}
		r := fieldsOf(raw, "label")
		rows = append(rows, row{r.text("label", "name", "feature"), r.list("values", "cells", "data")})
	}
	var heads []string
	for _, column := range f.list("columns", "options", "headers") {
		heads = append(heads, fieldsOf(column, "label").text("label", "name", "title"))
	}
	// Some tables are written with a head for the names of the rows as well. It belongs in the corner, otherwise every
	// value stands under the wrong name.
	corner := ""
	if len(heads) > 1 && len(rows) > 0 && !slices.ContainsFunc(rows, func(r row) bool { return len(r.values) != len(heads)-1 }) {
		corner, heads = heads[0], heads[1:]
	}
	var b strings.Builder
	b.WriteString("<table><thead><tr><th>" + inline(corner) + "</th>")
	for _, head := range heads {
		b.WriteString("<th>" + inline(head) + "</th>")
	}
	b.WriteString("</tr></thead><tbody>")
	for _, r := range rows {
		b.WriteString("<tr><th>" + inline(r.name) + "</th>")
		for _, value := range r.values {
			b.WriteString("<td>" + inline(words(value)) + "</td>")
		}
		b.WriteString("</tr>")
	}
	b.WriteString("</tbody></table>")
	return b.String()
}

var (
	mediaNames = map[string]Text{"image": {"图片", "Picture"}, "audio": {"音频", "Audio"}, "video": {"视频", "Video"}, "document": {"文档", "Document"}, "interactive": {"网页", "Web page"}}
	stageNames = map[string]Text{"spark": {"收集箱", "Spark"}, "curated": {"已整理", "Curated"}, "building": {"实现中", "Building"}, "realized": {"已定稿", "Ready"}, "monetized": {"已交付", "Shipped"}}
)

// assets sets two assets side by side: what each is, and nothing where neither says anything.
func (p *prose) assets(f fields) string {
	items := f.list("items")
	if len(items) < 2 {
		return ""
	}
	pair := [2]fields{fieldsOf(items[0], "title"), fieldsOf(items[1], "title")}
	in := func(t Text) string {
		if p.zh {
			return t.ZH
		}
		return t.EN
	}
	only, _ := f.first("differencesOnly").(bool)
	var b strings.Builder
	row := func(name Text, read func(fields) string) {
		left, right := read(pair[0]), read(pair[1])
		if left == "" && right == "" || only && left == right {
			return
		}
		b.WriteString("<tr><th>" + in(name) + "</th><td>" + left + "</td><td>" + right + "</td></tr>")
	}
	row(Text{"类型", "Type"}, func(a fields) string { return in(mediaNames[a.text("media")]) })
	row(Text{"尺寸", "Dimensions"}, func(a fields) string {
		width, height := a.text("width"), a.text("height")
		if width == "" || height == "" {
			return ""
		}
		return html.EscapeString(width + " × " + height)
	})
	row(Text{"文件大小", "Size"}, func(a fields) string {
		if size, ok := a.first("size").(float64); ok && size > 0 {
			return Bytes(int64(size))
		}
		return ""
	})
	row(Text{"评分", "Rating"}, func(a fields) string {
		if stars, ok := a.first("rating").(float64); ok && stars > 0 {
			return fmt.Sprintf("%.0f / 5", stars)
		}
		return ""
	})
	row(Text{"阶段", "Stage"}, func(a fields) string { return in(stageNames[a.text("stage")]) })
	row(Text{"颜色", "Colours"}, func(a fields) string {
		var dots strings.Builder
		for _, colour := range a.list("colors") {
			if hex, _ := colour.(string); colourRe.MatchString(hex) {
				dots.WriteString(`<i style="background-color:` + hex + `"></i>`)
			}
		}
		if dots.Len() == 0 {
			return ""
		}
		return `<span class="dots">` + dots.String() + "</span>"
	})
	row(Text{"标签", "Tags"}, func(a fields) string {
		var tags []string
		for _, tag := range a.list("tags") {
			tags = append(tags, html.EscapeString(words(tag)))
		}
		return strings.Join(tags, in(Text{"、", ", "}))
	})
	if b.Len() == 0 {
		return ""
	}
	return "<table><thead><tr><th></th><th>" + inline(pair[0].text("title")) + "</th><th>" + inline(pair[1].text("title")) + "</th></tr></thead><tbody>" + b.String() + "</tbody></table>"
}

func (p *prose) titled(f fields, tag, class, body string) {
	if body == "" {
		return
	}
	p.out.WriteString("<figure>")
	if title := f.text("title"); title != "" {
		p.out.WriteString("<figcaption>" + inline(title) + "</figcaption>")
	}
	p.out.WriteString("<" + tag + ` class="` + class + `">` + body + "</" + tag + "></figure>")
}

func bars(f fields) string {
	type bar struct {
		label, value string
		n            float64
	}
	var all []bar
	labels, most := f.list("labels"), 0.0
	source := f.first("data", "items", "bars", "values", "series")
	if named, ok := source.(map[string]any); ok {
		source = nil
		for i, label := range slices.Sorted(maps.Keys(named)) {
			if i == 24 {
				break
			}
			value := named[label]
			if n, ok := number(value); ok {
				all, most = append(all, bar{label, words(value), n}), max(most, n)
			}
		}
	}
	rows, _ := source.([]any)
	for i, raw := range rows[:min(len(rows), 24)] {
		entry := fieldsOf(raw, "value")
		if pair, ok := raw.([]any); ok && len(pair) == 2 {
			entry = fields{"label": pair[0], "value": pair[1]}
		}
		value := entry.first("value", "y", "count", "amount")
		n, ok := number(value)
		if !ok {
			continue
		}
		label := entry.text("label", "name", "x", "category")
		if label == "" && i < len(labels) {
			label = words(labels[i])
		}
		shown := entry.text("display", "text")
		if shown == "" {
			shown = withUnit(words(value), f.text("unit"))
		}
		all, most = append(all, bar{label, shown, n}), max(most, n)
	}
	var b strings.Builder
	for _, one := range all {
		share := 0.0
		if most > 0 {
			share = max(0, one.n/most*100)
		}
		b.WriteString(fmt.Sprintf(`<div><span>%s</span><i style="width:%.1f%%"></i><b>%s</b></div>`, inline(one.label), share, html.EscapeString(one.value)))
	}
	return b.String()
}
