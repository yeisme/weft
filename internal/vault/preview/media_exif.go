package preview

import (
	"context"
	"encoding/binary"
	"fmt"
	"image"
	"math"
	"slices"
	"strconv"
	"strings"
)

func photoFacts(_ context.Context, m *Maker, s Source, o *Result, v mediaView) error {
	orientation := 1
	if c, kind, err := image.DecodeConfig(v.reader()); err == nil && kind == s.Format.ID {
		o.Width, o.Height = c.Width, c.Height
	} else {
		o.Note = NoteDamaged
	}
	switch s.Format.ID {
	case "jpeg":
		orientation = jpegExif(v, o)
	case "gif":
		o.Facts.Frames = gifCount(v)
		if o.Facts.Frames == 0 {
			o.Note = NoteDamaged
		}
	case "png", "webp":
		web := s.Format.ID == "webp"
		p := int64(8)
		if web {
			p = 12
		}
		for range MaxEntries {
			if p+8 > v.n {
				break
			}
			n, tag := v.be(p, 4), string(v.get(p+4, 4))
			if web {
				n, tag = v.le(p+4, 4), string(v.get(p, 4))
			}
			body := v.part(p+8, n)
			if body.n != n {
				o.Note = NoteDamaged
				break
			}
			switch tag {
			case "eXIf", "EXIF":
				orientation = exifRead(body, o, nil)
			case "acTL":
				if n == 8 {
					o.Facts.Frames = int(body.be(0, 4))
				}
			case "ANMF":
				if n >= 16 {
					o.Facts.Frames++
				}
			case "VP8X":
				if n >= 10 {
					b := body.get(4, 6)
					o.Width = 1 + int(b[0]) + int(b[1])<<8 + int(b[2])<<16
					o.Height = 1 + int(b[3]) + int(b[4])<<8 + int(b[5])<<16
					o.Note = ""
				}
			}
			if tag == "IEND" {
				break
			}
			if web {
				p += 8 + n + n%2
			} else {
				p += 12 + n
			}
		}
	}
	if orientation >= 5 {
		o.Width, o.Height = o.Height, o.Width
	}
	if orientation >= 2 && orientation <= 8 {
		im, note := m.mediaDecode(v, s.Format.ID)
		o.Note = note
		mediaDraw(o, im, "native", orientation)
	}
	return nil
}

func gifCount(v mediaView) int {
	if v.n < 13 {
		return 0
	}
	palette := func(p int64) int64 {
		f := v.be(p, 1)
		if f&128 != 0 {
			return 6 << (f & 7)
		}
		return 0
	}
	p := 13 + palette(10)
	frames := 0
	left := 500000
	for left > 0 {
		left--
		switch v.be(p, 1) {
		case 0x3b:
			return frames
		case 0x21:
			p += 2
		case 0x2c:
			p += 11 + palette(p+9)
			frames++
		default:
			return 0
		}
		for p < v.n && left > 0 {
			left--
			n := v.be(p, 1)
			p += 1 + n
			if n == 0 {
				break
			}
			if p > 128<<20 {
				return 0
			}
		}
	}
	return 0
}

func jpegExif(v mediaView, o *Result) int {
	if v.be(0, 2) != 0xffd8 {
		return 1
	}
	p := int64(2)
	for range 1024 {
		if v.be(p, 1) != 255 {
			break
		}
		tag := v.be(p+1, 1)
		if tag == 255 {
			p++
			continue
		}
		if tag == 0xda || tag == 0xd9 {
			break
		}
		n := v.be(p+2, 2)
		if n < 2 || n > v.n-p-2 {
			break
		}
		if tag == 0xe1 && string(v.get(p+4, 6)) == "Exif\x00\x00" {
			return exifRead(v.part(p+4, n-2), o, nil)
		}
		p += 2 + n
	}
	return 1
}

type rawJPEGs []mediaView

func (j *rawJPEGs) add(v mediaView) {
	if j != nil && len(*j) < 256 && v.n > 3 && v.n <= 64<<20 && v.be(0, 2) == 0xffd8 {
		*j = append(*j, v)
	}
}

type exifWalker struct {
	out             *Result
	pictures        *rawJPEGs
	seen            map[int64]bool
	left            int
	makeName, model string
	orientation     int
}

func exifRead(v mediaView, o *Result, j *rawJPEGs) int {
	if string(v.get(0, 6)) == "Exif\x00\x00" {
		v = v.after(6)
	}
	e := exifWalker{out: o, pictures: j, seen: map[int64]bool{}, left: MaxEntries}
	e.tiff(v, 0)
	makeName, model := e.makeName, e.model
	if o.Facts.Camera == "" && (makeName != "" || model != "") {
		if strings.HasPrefix(strings.ToLower(model), strings.ToLower(makeName)) || strings.EqualFold(strings.TrimSuffix(strings.ToUpper(makeName), " CORPORATION"), strings.Split(model, " ")[0]) {
			makeName = ""
		}
		o.Facts.Camera = strings.TrimSpace(makeName + " " + model)
	}
	return max(1, e.orientation)
}

func (e *exifWalker) tiff(v mediaView, depth int) {
	var order binary.ByteOrder
	switch string(v.get(0, 2)) {
	case "II":
		order = mediaLE
	case "MM":
		order = mediaBE
	default:
		return
	}
	e.ifd(v, v.word(4, 4, order), order, depth, false)
}

func (e *exifWalker) ifd(v mediaView, p int64, order binary.ByteOrder, depth int, maker bool) {
	if depth > 32 || len(e.seen) >= 256 || p <= 0 || p > v.n-2 || e.seen[v.base+p] {
		return
	}
	e.seen[v.base+p] = true
	n := v.word(p, 2, order)
	if n > int64(e.left) || n > (v.n-p-2)/12 {
		return
	}
	e.left -= int(n)
	tags := map[int]mediaView{}
	values := map[int][]int64{}
	for i := range n {
		q := p + 2 + 12*i
		tag := int(v.word(q, 2, order))
		// Only follow known fields. In particular, never dereference the GPS directory.
		switch tag {
		case 0x100, 0x101, 0x10f, 0x110, 0x111, 0x112, 0x117, 0x14a, 0x201, 0x202, 0x8769, 0x829a, 0x829d, 0x8827, 0x9003, 0x9004, 0x920a, 0x927c, 0xa002, 0xa003, 0xa434, 0x2e, 0x11, 0x103, 0x104, 0x2001, 0x2020, 0x88, 0x89, 0x3, 0x4, 0x5, 0x6, 0x7, 0x2, 0x144, 0x145:
		default:
			continue
		}
		typ, count := v.word(q+2, 2, order), v.word(q+4, 4, order)
		sizes := [...]int64{0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4}
		if typ < 1 || typ >= int64(len(sizes)) || count == 0 {
			continue
		}
		size := sizes[typ]
		length := size * count
		off := q + 8
		if length > 4 {
			off = v.word(off, 4, order)
		}
		data := v.part(off, length)
		if data.n == 0 {
			continue
		}
		tags[tag] = data
		if typ == 3 || typ == 4 || typ == 13 || typ == 1 || (maker && tag == 0x2020 && typ == 7 && length == 4) {
			if tag == 0x2020 && typ == 7 {
				size = 4
			}
			limit := int64(1)
			if tag == 0x14a || tag == 0x111 || tag == 0x117 || tag == 0x144 || tag == 0x145 {
				limit = 64
			}
			for k := range min(count, limit) {
				values[tag] = append(values[tag], data.word(k*size, int(size), order))
			}
		}
	}
	val := func(tag int) int64 {
		if a := values[tag]; len(a) > 0 {
			return a[0]
		}
		return 0
	}
	str := func(tag int) string {
		d := tags[tag]
		// Some cameras leave rubbish behind the end of the text.
		text, _, _ := strings.Cut(string(d.get(0, min(d.n, 512))), "\x00")
		return strings.TrimSpace(strings.ToValidUTF8(text, ""))
	}
	rational := func(tag int) float64 {
		d := tags[tag]
		if den := d.word(4, 4, order); den > 0 {
			return float64(d.word(0, 4, order)) / float64(den)
		}
		return 0
	}
	o := e.out
	f := &o.Facts
	if !maker {
		if e.makeName == "" {
			e.makeName = str(0x10f)
		}
		if e.model == "" {
			e.model = str(0x110)
		}
		if e.orientation == 0 && val(0x112) <= 8 {
			e.orientation = int(val(0x112))
		}
		if f.Lens == "" {
			f.Lens = str(0xa434)
		}
		if f.TakenAt == "" {
			f.TakenAt = str(0x9003)
			if f.TakenAt == "" {
				f.TakenAt = str(0x9004)
			}
		}
		if f.ISO == 0 {
			f.ISO = int(val(0x8827))
		}
		if f.Aperture == 0 {
			f.Aperture = rational(0x829d)
		}
		if f.FocalMM == 0 {
			f.FocalMM = rational(0x920a)
		}
		if t := rational(0x829a); t > 0 && f.Shutter == "" {
			// The way cameras show it: a fraction below 0.3 s, seconds above.
			if t < 0.3 {
				f.Shutter = fmt.Sprintf("1/%d", int64(math.Round(1/t)))
			} else {
				f.Shutter = strconv.FormatFloat(math.Round(t*10)/10, 'f', -1, 64) + " s"
			}
		}
		if e.pictures != nil || depth == 0 && o.Width == 0 {
			mediaDimensions(o, val(0x100), val(0x101))
			mediaDimensions(o, val(0xa002), val(0xa003))
			if string(v.get(0, 4)) == "IIU\x00" {
				mediaDimensions(o, val(7)-val(5), val(6)-val(4))
			}
		}
	}
	if e.pictures != nil {
		pairs := [][2]int{{0x201, 0x202}, {0x111, 0x117}, {0x144, 0x145}}
		if maker {
			pairs = append(pairs, [2]int{0x103, 0x104}, [2]int{0x88, 0x89}, [2]int{4, 3})
		}
		for _, pair := range pairs {
			for i, off := range values[pair[0]] {
				if sizes := values[pair[1]]; i < len(sizes) {
					e.pictures.add(v.part(off, sizes[i]))
				}
			}
		}
		e.pictures.add(tags[0x2e])
		if maker {
			e.pictures.add(tags[0x100])
			e.pictures.add(tags[0x2001])
		}
		if note := tags[0x927c]; note.n > 8 {
			switch {
			case string(note.get(0, 6)) == "Nikon\x00":
				e.tiff(note.after(10), depth+1)
			case string(note.get(0, 8)) == "OLYMPUS\x00":
				e.ifd(note, 12, order, depth+1, true)
			case string(note.get(0, 5)) == "OLYMP":
				e.ifd(v, note.base-v.base+8, order, depth+1, true)
			case string(note.get(0, 3)) == "AOC":
				e.ifd(v, note.base-v.base+6, order, depth+1, true)
			case string(note.get(0, 6)) == "PENTAX":
				e.ifd(note, 10, order, depth+1, true)
			case string(note.get(0, 4)) == "SONY":
				e.ifd(v, note.base-v.base+12, order, depth+1, true)
			default:
				e.ifd(v, note.base-v.base, order, depth+1, true)
			}
		}
		for _, tag := range []int{0x14a, 0x11, 0x2020} {
			for _, sub := range values[tag] {
				e.ifd(v, sub, order, depth+1, maker)
			}
		}
	}
	e.ifd(v, val(0x8769), order, depth+1, false)
	e.ifd(v, v.word(p+2+12*n, 4, order), order, depth+1, maker)
}

func mediaDimensions(o *Result, w, h int64) {
	if w > 0 && h > 0 && w <= 1000000 && h <= 1000000 && w*h > int64(o.Width)*int64(o.Height) {
		o.Width, o.Height = int(w), int(h)
	}
}

func mediaNegative(ctx context.Context, m *Maker, s Source, o *Result, v mediaView) error {
	var j rawJPEGs
	orientation := 1
	switch s.Format.ID {
	case "raf":
		j.add(v.part(v.be(84, 4), v.be(88, 4)))
		d := v.part(v.be(92, 4), v.be(96, 4))
		p := int64(4)
		for range min(d.be(0, 4), 1024) {
			if p+4 > d.n {
				break
			}
			n := d.be(p+2, 2)
			if d.be(p, 2) == 0x100 && n >= 4 {
				mediaDimensions(o, d.be(p+6, 2), d.be(p+4, 2))
			}
			p += 4 + n
		}
	case "cr3":
		orientation = mediaISO(v, o, &j)
	default:
		orientation = exifRead(v, o, &j)
	}
	type candidate struct {
		v    mediaView
		area int
	}
	var list []candidate
	for _, d := range j {
		if c, k, err := image.DecodeConfig(d.part(0, min(d.n, 2<<20)).reader()); err == nil && k == "jpeg" && m.mediaFits(c.Width, c.Height) {
			list = append(list, candidate{d, c.Width * c.Height})
		}
	}
	slices.SortFunc(list, func(a, b candidate) int { return b.area - a.area })
	budget := int64(MaxInflate)
	for _, c := range list {
		if budget < c.v.n {
			break
		}
		budget -= c.v.n
		im, _ := m.mediaDecode(c.v, "jpeg")
		if im == nil {
			continue
		}
		if ex := jpegExif(c.v, o); orientation == 1 {
			orientation = ex
		}
		// A slanted sensor counts rows that no picture has. The camera's own picture knows its proportions.
		w, h := im.Bounds().Dx(), im.Bounds().Dy()
		if shape := float64(o.Width) * float64(h) / max(1, float64(o.Height)*float64(w)); shape < 0.8 || shape > 1.25 {
			o.Width, o.Height = w, h
		}
		if orientation >= 5 {
			o.Width, o.Height = o.Height, o.Width
		}
		if max(im.Bounds().Dx(), im.Bounds().Dy()) < 1000 {
			if err := mediaOrientedTool("sips", orientation)(ctx, m, s, o); err != nil || o.Image != nil {
				return err
			}
		}
		mediaDraw(o, im, "embedded", orientation)
		return nil
	}
	if orientation >= 5 {
		o.Width, o.Height = o.Height, o.Width
	}
	if len(j) > 0 || v.n < 8 {
		o.Note = NoteDamaged
	}
	return mediaOrientedTool("sips", orientation)(ctx, m, s, o)
}
