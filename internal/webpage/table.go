package webpage

import (
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

const (
	maxColumns = 24
	maxRows    = 400
)

// table writes a table of data as one, and the cells of a table used for layout as ordinary paragraphs.
func (r *renderer) table(c *collector, n *html.Node) {
	var caption *html.Node
	var rows []*html.Node
	var visit func(*html.Node)
	visit = func(n *html.Node) {
		for child := n.FirstChild; child != nil; child = child.NextSibling {
			switch child.DataAtom {
			case atom.Tr:
				if !r.sift.drop(child) {
					rows = append(rows, child)
				}
			case atom.Thead, atom.Tbody, atom.Tfoot:
				visit(child)
			case atom.Caption:
				caption = child
			}
		}
	}
	visit(n)
	if isFactBox(n, rows) {
		r.factBox(c, caption, rows)
		return
	}
	if !isDataTable(n, rows) {
		c.flush()
		for _, row := range rows {
			r.node(c, row)
		}
		c.flush()
		return
	}
	if caption != nil {
		r.node(c, caption)
	}
	var grid [][]string
	var spanning [maxColumns]int // rows a cell from above still covers, by column
	for _, row := range rows[:min(len(rows), maxRows)] {
		var line []string
		fill := func() {
			for len(line) < maxColumns && spanning[len(line)] > 0 {
				spanning[len(line)]--
				line = append(line, "")
			}
		}
		for cell := row.FirstChild; cell != nil; cell = cell.NextSibling {
			if cell.DataAtom != atom.Td && cell.DataAtom != atom.Th || r.sift.drop(cell) {
				continue
			}
			fill()
			if len(line) >= maxColumns {
				break
			}
			wide, tall := span(cell, "colspan"), span(cell, "rowspan")
			text := r.cellText(cell)
			for i := 0; i < wide && len(line) < maxColumns; i++ {
				spanning[len(line)] = tall - 1
				line = append(line, text)
				text = ""
			}
		}
		fill()
		if strings.Join(line, "") != "" {
			grid = append(grid, line)
		}
	}
	if len(grid) == 0 {
		return
	}
	width := 0
	for _, line := range grid {
		width = max(width, len(line))
	}
	var b strings.Builder
	for i, line := range grid {
		b.WriteString("|")
		for col := range width {
			cell := ""
			if col < len(line) {
				cell = line[col]
			}
			b.WriteString(" " + cell + " |")
		}
		b.WriteString("\n")
		if i == 0 {
			b.WriteString("|" + strings.Repeat(" --- |", width) + "\n")
		}
	}
	r.cut = r.cut || len(rows) > maxRows
	c.add(block{md: strings.TrimRight(b.String(), "\n"), kind: otherBlock})
}

// isFactBox says that a table names something in each row and says one thing about it, as the box at the top of a wiki's
// article does. A row of a single cell, such as a picture, may stand between them.
func isFactBox(table *html.Node, rows []*html.Node) bool {
	if find(table, func(n *html.Node) bool { return n != table && n.DataAtom == atom.Table }) != nil {
		return false
	}
	pairs := 0
	for _, row := range rows {
		switch cells := cellsOf(row); {
		case len(cells) == 2 && cells[0].DataAtom == atom.Th && cells[1].DataAtom == atom.Td:
			pairs++
		case len(cells) > 1:
			return false
		}
	}
	return pairs >= 2 && pairs*2 >= len(rows)
}

func cellsOf(row *html.Node) []*html.Node {
	var cells []*html.Node
	for cell := row.FirstChild; cell != nil; cell = cell.NextSibling {
		if cell.DataAtom == atom.Td || cell.DataAtom == atom.Th {
			cells = append(cells, cell)
		}
	}
	return cells
}

// factBox writes such a table as a list of names and what is said about each.
func (r *renderer) factBox(c *collector, caption *html.Node, rows []*html.Node) {
	c.flush()
	title := ""
	if r.sift.heading != nil {
		title = headingWords(r.sift.heading)
	}
	if caption != nil && !strings.EqualFold(textOf(caption), title) {
		r.node(c, caption)
	}
	var facts []string
	add := func() {
		if len(facts) > 0 {
			c.add(block{md: strings.Join(facts, "\n"), kind: listBlock})
			facts = nil
		}
	}
	for _, row := range rows {
		cells := cellsOf(row)
		if len(cells) < 2 {
			if !strings.EqualFold(textOf(row), title) { // the box often begins with the name of the article again
				add()
				r.node(c, row)
				c.flush()
			}
			continue
		}
		name, value := strings.TrimRight(PlainText(r.oneRow(cells[0])), ":： "), r.oneRow(cells[1])
		switch {
		case r.sift.drop(row) || name == "" && value == "":
		case name == "":
			facts = append(facts, "- "+value)
		case value == "":
			facts = append(facts, "- **"+name+"**")
		default:
			facts = append(facts, "- "+defined(name, value))
		}
	}
	add()
}

// oneRow is what a cell says on one line. The entries of a list in it stand beside each other.
func (r *renderer) oneRow(cell *html.Node) string {
	if r.sift.drop(cell) {
		return ""
	}
	sub := collector{}
	r.children(&sub, cell)
	sub.flush()
	var parts []string
	for _, b := range sub.blocks {
		if b.kind != listBlock {
			parts = append(parts, asEmphasis(b).md)
			continue
		}
		var entries []string
		for _, line := range strings.Split(b.md, "\n") {
			entries = append(entries, strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(line), "- ")))
		}
		parts = append(parts, strings.Join(entries, " · "))
	}
	return oneLine(strings.ReplaceAll(strings.Join(parts, " "), "  \n", " · "))
}

func span(cell *html.Node, name string) int {
	n, err := strconv.Atoi(attr(cell, name))
	if err != nil || n < 1 {
		return 1
	}
	return min(n, maxColumns)
}

func (r *renderer) cellText(cell *html.Node) string {
	sub := collector{flat: true}
	r.children(&sub, cell)
	sub.flush()
	var parts []string
	for _, b := range sub.blocks {
		parts = append(parts, asEmphasis(b).md)
	}
	text := oneLine(strings.ReplaceAll(strings.Join(parts, " "), "  \n", " "))
	return strings.ReplaceAll(text, "|", `\|`)
}

// isDataTable tells a grid of facts from a table that only places things on the page.
func isDataTable(table *html.Node, rows []*html.Node) bool {
	role := attr(table, "role")
	if role == "presentation" || role == "none" || len(rows) < 2 || find(table, func(n *html.Node) bool { return n != table && n.DataAtom == atom.Table }) != nil {
		return false
	}
	columns, headed := 0, false
	for _, row := range rows {
		n := 0
		for cell := row.FirstChild; cell != nil; cell = cell.NextSibling {
			if cell.DataAtom == atom.Td || cell.DataAtom == atom.Th {
				n += span(cell, "colspan")
				headed = headed || cell.DataAtom == atom.Th
			}
		}
		columns = max(columns, n)
	}
	if columns < 2 {
		return false
	}
	structure := find(table, func(n *html.Node) bool {
		switch n.DataAtom {
		case atom.H1, atom.H2, atom.H3, atom.H4, atom.Pre, atom.Ul, atom.Ol, atom.Blockquote, atom.Form:
			return true
		}
		return false
	})
	if structure != nil {
		return false
	}
	if headed || find(table, func(n *html.Node) bool { return n.DataAtom == atom.Thead }) != nil {
		return true
	}
	// Without headings, only a grid of short cells is taken for data.
	for _, row := range rows {
		for cell := row.FirstChild; cell != nil; cell = cell.NextSibling {
			if utf8.RuneCountInString(textOf(cell)) > 200 {
				return false
			}
		}
	}
	return true
}
