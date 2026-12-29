package workpage

import (
	"encoding/json"
	"fmt"
	"html"
	"math"
	"regexp"
	"strconv"
	"strings"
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
	switch strings.ToLower(f.text("kind", "type")) {
	case "metrics", "metric", "kpi", "kpis", "stats", "stat":
		for _, item := range f.list("items", "metrics", "data", "stats") {
			m := fieldsOf(item, "label")
			b.WriteString("<div>")
			say("dt", m.text("label", "name", "title"))
			b.WriteString("<dd>" + inline(m.text("value", "amount", "number")))
			say("small", m.text("delta", "change"))
			b.WriteString("</dd></div>")
		}
		p.titled(f, "dl", "figures", b.String())
	case "bar-chart", "barchart", "bar", "chart":
		p.titled(f, "div", "bars", bars(f))
	case "comparison", "compare", "table":
		b.WriteString("<table><thead><tr><th></th>")
		for _, column := range f.list("columns", "options", "headers") {
			b.WriteString("<th>" + inline(fieldsOf(column, "label").text("label", "name", "title")) + "</th>")
		}
		b.WriteString("</tr></thead><tbody>")
		for _, row := range f.list("rows", "features", "items") {
			name, values := "", []any(nil)
			if cells, ok := row.([]any); ok && len(cells) > 0 {
				name, values = words(cells[0]), cells[1:]
			} else {
				r := fieldsOf(row, "label")
				name, values = r.text("label", "name", "feature"), r.list("values", "cells", "data")
			}
			b.WriteString("<tr><th>" + inline(name) + "</th>")
			for _, value := range values {
				b.WriteString("<td>" + inline(words(value)) + "</td>")
			}
			b.WriteString("</tr>")
		}
		b.WriteString("</tbody></table>")
		p.titled(f, "div", "wide", b.String())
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
		for label, value := range named {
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
			shown = words(value) + f.text("unit")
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
