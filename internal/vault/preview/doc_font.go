package preview

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/binary"
	"image"
	"image/color"
	"image/draw"
	"io"
	"math"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"golang.org/x/image/vector"
)

func fontU16(d []byte) int { return int(binary.BigEndian.Uint16(d)) }
func fontU32(d []byte) int { return int(binary.BigEndian.Uint32(d)) }

func docWOFF(d []byte) []byte {
	if len(d) < 44 || string(d[:4]) != "wOFF" {
		return nil
	}
	n := fontU16(d[12:])
	if n < 1 || n > 256 || 44+20*n > len(d) {
		return nil
	}
	out := make([]byte, 12+16*n)
	copy(out, d[4:8])
	copy(out[4:], d[12:14])
	for i := range n {
		entry := d[44+20*i:]
		off, size, raw := fontU32(entry[4:]), fontU32(entry[8:]), fontU32(entry[12:])
		if size > raw || off+size > len(d) || raw+len(out) > 64<<20 {
			return nil
		}
		dest := out[12+16*i:]
		copy(dest, entry[:4])
		copy(dest[4:], entry[16:20])
		binary.BigEndian.PutUint32(dest[8:], uint32(len(out)))
		copy(dest[12:], entry[12:16])
		part := d[off : off+size]
		if size < raw {
			r, e := zlib.NewReader(bytes.NewReader(part))
			if e != nil {
				return nil
			}
			part, e = io.ReadAll(io.LimitReader(r, int64(raw+1)))
			r.Close()
			if e != nil || len(part) != raw {
				return nil
			}
		}
		out = append(out, part...)
		for len(out)%4 != 0 {
			out = append(out, 0)
		}
	}
	return out
}
func docFontNames(d []byte, f *domain.BlobFacts) {
	if len(d) < 6 {
		return
	}
	start := fontU16(d[4:])
	var rank [2]int
	for i := 0; i < min(8192, fontU16(d[2:])) && 18+i*12 <= len(d); i++ {
		a := d[6+i*12:]
		id := fontU16(a[6:])
		score := 1
		if id == 16 || id == 17 {
			score += 4
			id -= 15
		}
		if id < 1 || id > 2 {
			continue
		}
		platform := fontU16(a)
		if platform == 3 && fontU16(a[4:]) == 1033 {
			score += 2
		} else if platform == 0 || platform == 3 {
			score++
		}
		if score <= rank[id-1] {
			continue
		}
		off, n := start+fontU16(a[10:]), fontU16(a[8:])
		if n == 0 || n > 4096 || off+n > len(d) {
			continue
		}
		raw := d[off : off+n]
		if platform == 3 || platform == 0 {
			raw = append([]byte{254, 255}, raw...)
		}
		name := strings.TrimSpace(docDecode(raw))
		if name == "" {
			continue
		}
		if id == 1 {
			f.FontFamily = strings.TrimLeft(name, ".") // macOS hides its own fonts behind a dot
		} else {
			f.FontStyle = name
		}
		rank[id-1] = score
	}
}
func docFont(_ context.Context, _ *Maker, s Source, out *Result) error {
	d, e := docRead(s.Path, 96<<20)
	if e != nil {
		return e
	}
	if s.Format.ID == "woff" {
		d = docWOFF(d)
	}
	out.Note = NoteDamaged
	if len(d) < 12 {
		return nil
	}
	off := 0
	faces := 1
	if string(d[:4]) == "ttcf" {
		faces = fontU32(d[8:])
		if faces < 1 || faces > 1024 || 12+4*faces > len(d) {
			return nil
		}
		off = fontU32(d[12:])
	}
	if off+12 > len(d) {
		return nil
	}
	n := fontU16(d[off+4:])
	if n == 0 || n > 256 || off+12+16*n > len(d) {
		return nil
	}
	out.Facts.Faces = faces
	tables := map[string][]byte{}
	for i := range n {
		a := d[off+12+i*16:]
		pos, size := fontU32(a[8:]), fontU32(a[12:])
		if pos+size > len(d) {
			return nil
		}
		tab := d[pos : pos+size]
		tables[string(a[:4])] = tab
		switch string(a[:4]) {
		case "maxp":
			if size >= 6 {
				out.Facts.Glyphs = fontU16(tab[4:])
			}
		case "name":
			docFontNames(tab, &out.Facts)
		case "fvar":
			if size < 16 {
				continue
			}
			start, count, stride := fontU16(tab[4:]), fontU16(tab[8:]), fontU16(tab[10:])
			if count > 128 || stride < 20 || start+count*stride > size {
				continue
			}
			number := func(v []byte) float64 { return float64(int32(fontU32(v))) / 65536 }
			for j := range count {
				v := tab[start+j*stride:]
				out.Facts.Axes = append(out.Facts.Axes, domain.FontAxis{Tag: string(v[:4]), Min: number(v[4:]), Default: number(v[8:]), Max: number(v[12:])})
			}
		}
	}
	if out.Facts.Glyphs == 0 {
		return nil
	}
	face := docFace{tables: tables, budget: 1000000}
	if data := tables["CFF "]; len(data) > 0 {
		face.cff = readDocCFF(data)
	}
	if pic := face.specimen(out.Facts.FontFamily, out.Facts.Glyphs); pic != nil {
		out.Image, out.By = pic, "glyphs"
	}
	return nil
}

type docFace struct {
	tables map[string][]byte
	cff    *docCFF
	budget int
}
type fontPoint struct{ x, y float32 }
type fontCurve struct {
	op byte
	p  [3]fontPoint
}
type docOutline []fontCurve

func (f *docFace) glyphID(r rune) int {
	d := f.tables["cmap"]
	if len(d) < 4 {
		return 0
	}
	for i := 0; i < min(fontU16(d[2:]), 64) && 12+8*i <= len(d); i++ {
		off := fontU32(d[8+8*i:])
		if off+16 > len(d) {
			continue
		}
		a := d[off:]
		switch fontU16(a) {
		case 4:
			n := fontU16(a[6:]) / 2
			if 16+8*n > len(a) {
				continue
			}
			for j := range n {
				end, start := fontU16(a[14+2*j:]), fontU16(a[16+2*n+2*j:])
				if int(r) > end {
					continue
				}
				if int(r) < start {
					break
				}
				delta := fontU16(a[16+4*n+2*j:])
				pos := 16 + 6*n + 2*j
				idx := int(r)
				if shift := fontU16(a[pos:]); shift != 0 {
					pos += shift + 2*(int(r)-start)
					if pos+2 > len(a) {
						break
					}
					idx = fontU16(a[pos:])
					if idx == 0 {
						break
					}
				}
				return (idx + delta) & 65535
			}
		case 12:
			n := fontU32(a[12:])
			if n > 100000 || 16+12*n > len(a) {
				continue
			}
			for j := range n {
				v := a[16+12*j:]
				if int(r) < fontU32(v) {
					break
				}
				if int(r) <= fontU32(v[4:]) {
					return fontU32(v[8:]) + int(r) - fontU32(v)
				}
			}
		}
	}
	return 0
}

func (f *docFace) outline(id, depth int) docOutline {
	if id <= 0 || depth > 10 || f.budget <= 0 {
		return nil
	}
	f.budget -= 32
	if f.cff != nil {
		return f.cff.outline(id, &f.budget)
	}
	loc, g, head := f.tables["loca"], f.tables["glyf"], f.tables["head"]
	if len(head) < 54 || id > 65535 {
		return nil
	}
	var start, end int
	if fontU16(head[50:]) == 0 {
		if (id+2)*2 > len(loc) {
			return nil
		}
		start, end = 2*fontU16(loc[id*2:]), 2*fontU16(loc[id*2+2:])
	} else {
		if (id+2)*4 > len(loc) {
			return nil
		}
		start, end = fontU32(loc[id*4:]), fontU32(loc[id*4+4:])
	}
	if end > len(g) || start+10 > end {
		return nil
	}
	d := g[start:end]
	n := int(int16(fontU16(d)))
	d = d[10:]
	var out docOutline
	if n < 0 {
		for i := 0; i < 64 && len(d) >= 6; i++ {
			flags, part := fontU16(d), fontU16(d[2:])
			d = d[4:]
			if flags&2 == 0 {
				return nil
			}
			var tx, ty float32
			if flags&1 != 0 {
				tx, ty = float32(int16(fontU16(d))), float32(int16(fontU16(d[2:])))
				d = d[4:]
			} else {
				tx, ty = float32(int8(d[0])), float32(int8(d[1]))
				d = d[2:]
			}
			a, b, c, h := float32(1), float32(0), float32(0), float32(1)
			read := func() float32 {
				if len(d) < 2 {
					return 0
				}
				v := float32(int16(fontU16(d))) / 16384
				d = d[2:]
				return v
			}
			switch {
			case flags&8 != 0:
				a = read()
				h = a
			case flags&64 != 0:
				a, h = read(), read()
			case flags&128 != 0:
				a, b, c, h = read(), read(), read(), read()
			}
			for _, seg := range f.outline(part, depth+1) {
				for k, p := range seg.p {
					seg.p[k] = fontPoint{p.x*a + p.y*c + tx, p.x*b + p.y*h + ty}
				}
				out = append(out, seg)
			}
			if flags&32 == 0 {
				break
			}
		}
		return out
	}
	if n == 0 || n > 4096 || 2*n+2 > len(d) {
		return nil
	}
	ends := d[:2*n]
	size := fontU16(ends[len(ends)-2:]) + 1
	skip := 2*n + 2 + fontU16(d[2*n:])
	if skip > len(d) || size > 20000 || size > f.budget {
		return nil
	}
	f.budget -= size
	d = d[skip:]
	flags := make([]byte, 0, size)
	for len(flags) < size {
		if len(d) == 0 {
			return nil
		}
		flag := d[0]
		d = d[1:]
		repeat := 1
		if flag&8 != 0 {
			if len(d) == 0 {
				return nil
			}
			repeat += int(d[0])
			d = d[1:]
		}
		if len(flags)+repeat > size {
			return nil
		}
		for range repeat {
			flags = append(flags, flag)
		}
	}
	pts := make([]fontPoint, size)
	for axis := range 2 {
		v := 0
		for i, flag := range flags {
			same := flag&(16<<axis) != 0
			if flag&(2<<axis) != 0 {
				if len(d) < 1 {
					return nil
				}
				if same {
					v += int(d[0])
				} else {
					v -= int(d[0])
				}
				d = d[1:]
			} else if !same {
				if len(d) < 2 {
					return nil
				}
				v += int(int16(fontU16(d)))
				d = d[2:]
			}
			if axis == 0 {
				pts[i].x = float32(v)
			} else {
				pts[i].y = float32(v)
			}
		}
	}
	first := 0
	mid := func(a, b fontPoint) fontPoint { return fontPoint{(a.x + b.x) / 2, (a.y + b.y) / 2} }
	for j := range n {
		last := fontU16(ends[j*2:])
		if last < first || last >= size {
			return nil
		}
		origin := pts[first]
		from, to := first, last
		if flags[first]&1 != 0 {
			from++
		} else if flags[last]&1 != 0 {
			origin = pts[last]
			to--
		} else {
			origin = mid(pts[last], pts[first])
		}
		out = append(out, fontCurve{'M', [3]fontPoint{origin}})
		var control fontPoint
		pending := false
		for i := from; i <= to+1; i++ {
			p, on := origin, true
			if i <= to {
				p, on = pts[i], flags[i]&1 != 0
			}
			if pending {
				end := p
				if !on {
					end = mid(control, p)
				}
				out = append(out, fontCurve{'Q', [3]fontPoint{control, end}})
			} else if on {
				out = append(out, fontCurve{'L', [3]fontPoint{p}})
			}
			pending = !on
			control = p
		}
		first = last + 1
	}
	return out
}

func (f *docFace) specimen(name string, count int) *image.RGBA {
	im := image.NewRGBA(image.Rect(0, 0, 1200, 800))
	ink := image.NewUniform(color.RGBA{22, 22, 21, 255})
	draw.Draw(im, im.Bounds(), image.NewUniform(color.RGBA{250, 249, 245, 255}), image.Point{}, draw.Src)
	paint := func(path docOutline, box image.Rectangle) bool {
		if len(path) == 0 {
			return false
		}
		lo, hi := fontPoint{1e20, 1e20}, fontPoint{-1e20, -1e20}
		for _, s := range path {
			n := 1
			if s.op == 'Q' {
				n = 2
			} else if s.op == 'C' {
				n = 3
			}
			for _, p := range s.p[:n] {
				lo.x = min(lo.x, p.x)
				lo.y = min(lo.y, p.y)
				hi.x = max(hi.x, p.x)
				hi.y = max(hi.y, p.y)
			}
		}
		w, h := hi.x-lo.x, hi.y-lo.y
		if w <= 0 || h <= 0 || math.IsInf(float64(w+h), 0) {
			return false
		}
		scale := min(float32(box.Dx())/w, float32(box.Dy())/h)
		rast := vector.NewRasterizer(box.Dx(), box.Dy())
		for _, s := range path {
			pt := func(i int) (float32, float32) {
				return float32(box.Dx())/2 + (s.p[i].x-lo.x-w/2)*scale, float32(box.Dy())/2 - (s.p[i].y-lo.y-h/2)*scale
			}
			x, y := pt(0)
			u, v := pt(1)
			a, c := pt(2)
			switch s.op {
			case 'M':
				rast.ClosePath()
				rast.MoveTo(x, y)
			case 'L':
				rast.LineTo(x, y)
			case 'Q':
				rast.QuadTo(x, y, u, v)
			case 'C':
				rast.CubeTo(x, y, u, v, a, c)
			}
		}
		rast.ClosePath()
		rast.Draw(im, box, ink, image.Point{})
		return true
	}
	line := func(s string, box image.Rectangle) bool {
		if len(s) > 128 {
			return false
		}
		var path docOutline
		metric, hmtx := f.tables["hhea"], f.tables["hmtx"]
		if len(metric) < 36 {
			return false
		}
		x := float32(0)
		for _, r := range s {
			id := f.glyphID(r)
			if id == 0 {
				return false
			}
			glyph := f.outline(id, 0)
			if len(glyph) == 0 && r != ' ' {
				return false
			}
			for _, seg := range glyph {
				for i := range seg.p {
					seg.p[i].x += x
				}
				path = append(path, seg)
			}
			off := min(id, fontU16(metric[34:])-1) * 4
			if off < 0 || off+2 > len(hmtx) {
				return false
			}
			x += float32(fontU16(hmtx[off:]))
		}
		return paint(path, box)
	}
	cjk := f.glyphID('永') > 0
	box := image.Rect(90, 64, 1110, 474)
	if cjk {
		box = image.Rect(70, 110, 710, 565)
	}
	if line("Aa", box) {
		if cjk {
			line("永", image.Rect(790, 165, 1130, 505))
		} else {
			line("Hamburgefonstiv", image.Rect(96, 535, 1104, 646))
		}
	} else if !line("永", image.Rect(100, 65, 1100, 645)) {
		var paths []docOutline
		for i := 1; i < min(512, count) && len(paths) < 12; i++ {
			if p := f.outline(i, 0); len(p) > 0 {
				paths = append(paths, p)
			}
		}
		if len(paths) == 0 {
			return nil
		}
		cols := min(4, len(paths))
		rows := (len(paths) + cols - 1) / cols
		for i, path := range paths {
			x := 600 - 132*min(cols, len(paths)-i/cols*cols) + 264*(i%cols) + 32
			y := 400 - 101*rows + 202*(i/cols) + 22
			if !paint(path, image.Rect(x, y, x+200, y+158)) {
				return nil
			}
		}
	}
	line(name, image.Rect(90, 708, 1110, 738))
	return im
}
