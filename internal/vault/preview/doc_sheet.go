package preview

import (
	"encoding/csv"
	"encoding/json"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
)

type docBook struct {
	SheetData
	text            strings.Builder
	out             *Result
	head            *SheetHead
	bytes, row, col int
}

func (b *docBook) start(name string) {
	if b.head != nil {
		b.finishSheet()
	}
	b.head = &SheetHead{Name: clipUTF8(name, 512), Cells: [][]string{}}
	b.row, b.col = 0, 0
}
func (b *docBook) cell(r, c int, v, f string) {
	h := b.head
	if h == nil || r < 1 || r > 1048576 || c < 1 || c > 16384 {
		return
	}
	h.Rows = max(h.Rows, r)
	h.Cols = max(h.Cols, c)
	if v == "" && f != "" {
		v = "=" + clipUTF8(f, 8192)
	}
	if b.text.Len() < MaxText {
		if r != b.row {
			if b.text.Len() > 0 {
				b.text.WriteByte('\n')
			}
			b.col = 0
		}
		b.text.WriteString(strings.Repeat("\t", max(0, c-max(1, b.col))))
		b.text.WriteString(clipUTF8(v, MaxText-min(MaxText, b.text.Len())))
		b.row, b.col = r, c
	}
	if r > 200 || c > 40 || len(b.Sheets) >= 12 || b.bytes >= 8<<20 {
		return
	}
	v, f = clipUTF8(v, 32768), clipUTF8(f, 8192)
	b.bytes += len(v) + len(f)
	for len(h.Cells) < r {
		h.Cells = append(h.Cells, nil)
	}
	for len(h.Cells[r-1]) < c {
		h.Cells[r-1] = append(h.Cells[r-1], "")
	}
	h.Cells[r-1][c-1] = v
	if f != "" {
		if h.Formulas == nil {
			h.Formulas = map[string]string{}
		}
		key := string(rune('A' + (c-1)%26))
		if c > 26 {
			key = "A" + key
		}
		h.Formulas[key+strconv.Itoa(r)] = f
	}
}
func (b *docBook) finishSheet() {
	h := b.head
	facts := &b.out.Facts
	facts.Sheets = append(facts.Sheets, domain.SheetFact{Name: h.Name, Rows: h.Rows, Cols: h.Cols})
	if len(b.Sheets) < 12 {
		b.Sheets = append(b.Sheets, *h)
	}
	if len(facts.Grid) == 0 {
		for _, row := range h.Cells[:min(6, len(h.Cells))] {
			line := []string{}
			for _, s := range row[:min(5, len(row))] {
				if utf8.RuneCountInString(s) > 24 {
					s = string([]rune(s)[:24])
				}
				line = append(line, s)
			}
			facts.Grid = append(facts.Grid, line)
		}
	}
}
func (b *docBook) save() {
	if b.head == nil {
		return
	}
	b.finishSheet()
	b.out.Text = b.text.String()
	data, _ := json.Marshal(b.SheetData)
	b.out.Files = map[string][]byte{FileSheet: data}
}
func docCSV(s, id string, out *Result) {
	sep := ','
	if id == "tsv" {
		sep = '\t'
	}
	best := 0
	for _, c := range []rune{sep, ',', ';', '\t'} {
		r := csv.NewReader(strings.NewReader(clipUTF8(s, 65536)))
		r.Comma = c
		score := 0
		for range 12 {
			row, e := r.Read()
			if e != nil {
				break
			}
			score += len(row) - 1
		}
		if score > best {
			best, sep = score, c
		}
	}
	quoted, fields := false, 1
	for _, ch := range s {
		switch {
		case ch == '"':
			quoted = !quoted
		case !quoted && ch == sep:
			fields++
			if fields > 16384 {
				out.Note = NoteTooLarge
				return
			}
		case !quoted && ch == '\n':
			fields = 1
		}
	}
	r := csv.NewReader(strings.NewReader(s))
	r.Comma = sep
	r.FieldsPerRecord = -1
	r.ReuseRecord = true
	b := docBook{out: out}
	b.start("")
	for n := 1; n <= 1048576; n++ {
		row, e := r.Read()
		if e != nil {
			break
		}
		for j, v := range row[:min(len(row), 16384)] {
			b.cell(n, j+1, v, "")
		}
	}
	b.save()
}
func docNumber(raw, style string, date1904 bool) string {
	n, e := strconv.ParseFloat(raw, 64)
	if e != nil {
		return raw
	}
	style = strings.ToLower(strings.SplitN(style, ";", 2)[0])
	if strings.ContainsAny(style, "ydh") && n >= 0 && n < 3e6 {
		base := time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC)
		if date1904 {
			base = time.Date(1904, 1, 1, 0, 0, 0, 0, time.UTC)
		} else if n < 60 {
			n++
		}
		d := base.AddDate(0, 0, int(n)).Add(time.Duration((n-float64(int(n)))*86400+0.5) * time.Second)
		layout := "2006-01-02"
		if !strings.ContainsAny(style, "yd") {
			layout = ""
		}
		if strings.Contains(style, "h") {
			layout += " 15:04"
			if strings.Contains(style, "ss") {
				layout += ":05"
			}
		}
		return strings.TrimSpace(d.Format(layout))
	}
	if !strings.ContainsAny(style, "0#%") {
		return strconv.FormatFloat(n, 'f', -1, 64)
	}
	suffix := ""
	if strings.Contains(style, "%") {
		n *= 100
		suffix = "%"
	}
	places, required := 0, 0
	if _, after, ok := strings.Cut(style, "."); ok {
		required = min(15, strings.Count(after, "0"))
		places = min(15, required+strings.Count(after, "#"))
	}
	sign := ""
	if n < 0 {
		n = -n
		sign = "-"
	}
	v := strconv.FormatFloat(n, 'f', places, 64)
	if places > required {
		for places > required && strings.HasSuffix(v, "0") {
			v = v[:len(v)-1]
			places--
		}
		v = strings.TrimSuffix(v, ".")
	}
	if strings.Contains(style, ",") {
		whole, _, _ := strings.Cut(v, ".")
		for i := len(whole) - 3; i > 0; i -= 3 {
			v = v[:i] + "," + v[i:]
		}
	}
	return sign + v + suffix
}
func docTables(p docParts, id string) {
	b := docBook{out: p.out}
	defer b.save()
	if id == "ods" {
		b.ods(p.get("content.xml"))
		return
	}
	rel := docRelations(p, "xl", "workbook.xml")
	var shared, styles []string
	var value strings.Builder
	docXML(p.get("xl/sharedStrings.xml"), func(t docTag) {
		if len(shared) >= 500000 {
			return
		}
		if t.name == "si" && t.end {
			shared = append(shared, value.String())
			value.Reset()
		}
		if t.name == "t" {
			value.WriteString(t.text)
		}
	})
	formats := map[int]string{1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 14: "yyyy-mm-dd", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm", 19: "h:mm:ss", 20: "h:mm", 21: "h:mm:ss", 22: "yyyy-mm-dd h:mm"}
	xf := false
	docXML(p.get("xl/styles.xml"), func(t docTag) {
		switch t.name {
		case "cellXfs":
			xf = !t.end
		case "numFmt":
			if !t.end && len(formats) < 65536 {
				formats[docInt(t.attr("numFmtId"))] = clipUTF8(t.attr("formatCode"), 256)
			}
		case "xf":
			if xf && !t.end && len(styles) < 65536 {
				styles = append(styles, formats[docInt(t.attr("numFmtId"))])
			}
		}
	})
	date1904 := false
	docXML(p.get("xl/workbook.xml"), func(t docTag) {
		if t.name == "workbookPr" && !t.end {
			date1904, _ = strconv.ParseBool(t.attr("date1904"))
		}
		if t.name != "sheet" || t.end || len(b.out.Facts.Sheets) >= 1024 {
			return
		}
		b.start(t.attr("name"))
		name := rel[t.attr("id")]
		if name == "" {
			name = "xl/worksheets/sheet" + strconv.Itoa(len(b.out.Facts.Sheets)+1) + ".xml"
		}
		b.xlsx(p.get(name), shared, styles, date1904)
	})
	if b.head == nil && p.has("xl/worksheets/sheet1.xml") {
		b.start("")
		b.xlsx(p.get("xl/worksheets/sheet1.xml"), shared, styles, date1904)
	}
}
func (b *docBook) xlsx(data []byte, shared, styles []string, date1904 bool) {
	var row, col, style int
	var kind string
	var v, f strings.Builder
	docXML(data, func(t docTag) {
		if t.text != "" {
			switch t.name {
			case "v", "t":
				v.WriteString(t.text)
			case "f":
				f.WriteString(t.text)
			}
			return
		}
		if t.name == "row" && !t.end {
			row++
			if t.attr("r") != "" {
				row = docInt(t.attr("r"))
			}
			col = 0
		}
		if t.name != "c" {
			return
		}
		if !t.end {
			col++
			ref := t.attr("r")
			if ref != "" {
				col = 0
				for len(ref) > 0 && ref[0] >= 'A' && ref[0] <= 'Z' && col <= 16384 {
					col = col*26 + int(ref[0]-64)
					ref = ref[1:]
				}
				row = docInt(ref)
			}
			kind, style = t.attr("t"), docInt(t.attr("s"))
			v.Reset()
			f.Reset()
			return
		}
		val := v.String()
		switch kind {
		case "s":
			if i, e := strconv.Atoi(val); e == nil && i >= 0 && i < len(shared) {
				val = shared[i]
			}
		case "b":
			if val == "1" {
				val = "TRUE"
			} else {
				val = "FALSE"
			}
		case "", "n":
			pattern := ""
			if style >= 0 && style < len(styles) {
				pattern = styles[style]
			}
			val = docNumber(val, pattern, date1904)
		}
		b.cell(row, col, val, f.String())
	})
}
func docRepeat(s string, limit int) int {
	if s == "" {
		return 1
	}
	n, e := strconv.Atoi(s)
	if e != nil || n <= 0 || n > limit {
		return limit + 1
	}
	return n
}
func (b *docBook) ods(data []byte) {
	type odsCell struct {
		column, repeat int
		value, formula string
	}
	var cells []odsCell
	var row, col, nr, nc, para int
	var v strings.Builder
	var val, formula string
	active := false
	budget := 500000
	docXML(data, func(t docTag) {
		if t.name == "table" && t.text == "" {
			active = !t.end && len(b.out.Facts.Sheets) < 1024
			if active {
				b.start(t.attr("name"))
				row = 1
			}
			return
		}
		if !active {
			return
		}
		if t.text != "" {
			if para > 0 {
				v.WriteString(t.text)
			}
			return
		}
		switch t.name {
		case "table-row":
			if !t.end {
				cells = cells[:0]
				nr = docRepeat(t.attr("number-rows-repeated"), 1048576)
				col = 1
			} else {
				if len(cells) > 0 {
					for i := 0; i < nr && budget > 0; i++ {
						for _, cell := range cells {
							for j := 0; j < cell.repeat && budget > 0; j++ {
								b.cell(row+i, cell.column+j, cell.value, cell.formula)
								budget--
							}
						}
					}
				}
				row = min(1048577, row+nr)
			}
		case "p":
			if t.end {
				para--
			} else {
				if v.Len() > 0 {
					v.WriteByte('\n')
				}
				para++
			}
		case "table-cell", "covered-table-cell":
			if !t.end {
				nc = docRepeat(t.attr("number-columns-repeated"), 16384)
				v.Reset()
				formula = strings.TrimPrefix(t.attr("formula"), "of:=")
				val = t.attr("value")
				switch t.attr("value-type") {
				case "date":
					val = t.attr("date-value")
				case "boolean":
					val = strings.ToUpper(t.attr("boolean-value"))
				case "percentage":
					val = docNumber(val, "0%", false)
				case "string":
					val = t.attr("string-value")
				}
				return
			}
			if v.Len() > 0 {
				val = v.String()
			}
			if (val != "" || formula != "") && row+nr <= 1048577 && col+nc <= 16385 {
				b.head.Rows = max(b.head.Rows, row+nr-1)
				b.head.Cols = max(b.head.Cols, col+nc-1)
				if budget > 0 {
					cells = append(cells, odsCell{col, nc, val, formula})
				}
			}
			col = min(16385, col+nc)
		}
	})
}
