package preview

import (
	"context"
	"image"
	"image/color"
	"slices"
	"strings"
	"unicode/utf16"
)

func psdPicture(_ context.Context, m *Maker, _ Source, o *Result, v mediaView) error {
	version := v.be(4, 2)
	if v.n < 30 || string(v.get(0, 4)) != "8BPS" || version != 1 && version != 2 {
		o.Note = NoteDamaged
		return nil
	}
	size := int(version * 4)
	channels, depth, mode := int(v.be(12, 2)), int(v.be(22, 2)), int(v.be(24, 2))
	o.Height, o.Width = int(v.be(14, 4)), int(v.be(18, 4))
	rest := v.after(30 + v.be(26, 4))
	if rest.n < 4 || rest.be(0, 4) > rest.n-4 {
		o.Note = NoteDamaged
		return nil
	}
	resources := rest.part(4, rest.be(0, 4))
	rest = rest.after(4 + resources.n)
	var thumb mediaView
	merged := true
	orientation := 1
	for range MaxEntries {
		if resources.n < 12 {
			break
		}
		p := 7 + resources.be(6, 1)
		p += p % 2
		n := resources.be(p, 4)
		b := resources.part(p+4, n)
		switch resources.be(4, 2) {
		case 1036:
			if b.be(0, 4) == 1 {
				thumb = b.part(28, b.be(20, 4))
				if thumb.n == 0 {
					thumb = b.after(28)
				}
			}
		case 1057:
			if b.n >= 5 {
				merged = b.be(4, 1) != 0
			}
		case 1058:
			orientation = exifRead(b, o, nil)
		}
		resources = resources.after(p + 4 + n + n%2)
	}
	n := rest.be(0, size)
	layers := rest.part(int64(size), n)
	if rest.n >= int64(size) && n >= 0 && layers.n == n {
		o.Facts.Layers = psdLayers(layers, size)
		rest = rest.after(int64(size) + n)
	} else {
		rest = mediaView{}
	}
	if merged && rest.n >= 2 {
		im, note := m.psdComposite(rest, o.Width, o.Height, channels, depth, mode, size/2)
		o.Note = note
		mediaDraw(o, im, "native", orientation)
	} else if merged {
		o.Note = NoteDamaged
	}
	if orientation >= 5 {
		o.Width, o.Height = o.Height, o.Width
	}
	if o.Image == nil && thumb.n > 0 && o.Note != NoteNeedsTool {
		im, _ := m.mediaDecode(thumb, "jpeg")
		mediaDraw(o, im, "embedded", orientation)
	}
	return nil
}

func psdLayers(d mediaView, size int) []string {
	n := d.be(0, size)
	b := d.part(int64(size), n)
	if n == 0 {
		d = d.after(int64(size))
		d = d.after(4 + d.be(0, 4))
		for range 512 {
			if d.n < 12 {
				break
			}
			key := string(d.get(4, 4))
			width := 4
			if key == "Lr16" || key == "Layr" {
				width = size
			}
			length := d.be(8, width)
			if length < 0 || length > d.n-8-int64(width) {
				break
			}
			if key == "Lr16" || key == "Layr" {
				b = d.part(8+int64(width), length)
				break
			}
			d = d.after(8 + int64(width) + length + (4-length%4)%4)
		}
	}
	count := int(int16(b.be(0, 2)))
	if count < 0 {
		count = -count
	}
	b = b.after(2)
	var names []string
	budget := MaxEntries
	for range min(count, MaxEntries) {
		if b.n < 34 || budget <= 0 {
			break
		}
		p := 30 + b.be(16, 2)*int64(2+size)
		length := b.be(p, 4)
		extra := b.part(p+4, length)
		b = b.after(p + 4 + length)
		for range 2 {
			extra = extra.after(4 + extra.be(0, 4))
		}
		l := extra.be(0, 1)
		name := psdPascal(extra.get(1, l))
		extra = extra.after((l + 4) &^ 3)
		group := false
		for extra.n >= 12 && budget > 0 {
			budget--
			key := string(extra.get(4, 4))
			length := extra.be(8, 4)
			block := extra.part(12, length)
			switch key {
			case "lsct", "lsdk":
				group = block.be(0, 4) != 0
			case "luni":
				if n := block.be(0, 4); n > 0 && n <= 1024 && 4+n*2 <= block.n {
					units := make([]uint16, n)
					data := block.get(4, n*2)
					for i := range units {
						units[i] = mediaBE.Uint16(data[i*2:])
					}
					name = string(utf16.Decode(units))
				}
			}
			extra = extra.after(12 + length + length%2)
		}
		name = strings.TrimRight(name, "\x00")
		if !group && name != "" {
			names = append(names, name)
		}
	}
	slices.Reverse(names)
	return names[:min(200, len(names))]
}

func (m *Maker) psdComposite(v mediaView, w, h, channels, depth, mode, size int) (image.Image, string) {
	compression := v.be(0, 2)
	if compression > 1 || depth != 8 && depth != 16 || mode != 1 && mode != 3 && mode != 4 {
		return nil, NoteNeedsTool
	}
	if !m.mediaFits(w, h) || w > 300000 || h > 300000 {
		return nil, NoteTooLarge
	}
	planes := map[int]int{1: 1, 3: 3, 4: 4}[mode]
	if channels < planes || channels > 56 {
		return nil, NoteDamaged
	}
	step := depth / 8
	row := w * step
	data := v.after(2)
	var counts mediaView
	if compression == 1 {
		counts = data.part(0, int64(channels*h*size))
		data = data.after(counts.n)
		if counts.n == 0 || data.n < int64(2*((row+127)/128)*h*planes) {
			return nil, NoteDamaged
		}
	} else if data.n < int64(channels*h*row) {
		return nil, NoteDamaged
	}
	im := image.NewNRGBA(image.Rect(0, 0, w, h))
	line := make([]byte, row)
	for c := range min(channels, planes+1, 4) {
		for y := range h {
			n := int64(row)
			if compression == 1 {
				n = counts.be(int64((c*h+y)*size), size)
				if n == 0 || n > int64(row*2+64) || !psdUnpack(line, data.get(0, n)) {
					return nil, NoteDamaged
				}
			} else if _, err := data.r.ReadAt(line, data.base); err != nil {
				return nil, NoteDamaged
			}
			data = data.after(n)
			for x := range w {
				p := im.Pix[(y*w+x)*4:]
				value := line[x*step]
				if c == 0 {
					p[3] = 255
				}
				switch mode {
				case 1:
					if c == 0 {
						p[0], p[1], p[2] = value, value, value
					} else {
						p[3] = value
					}
				case 3:
					p[c] = value
				case 4:
					if c < 3 {
						p[c] = 255 - value
					} else {
						p[0], p[1], p[2] = color.CMYKToRGB(p[0], p[1], p[2], 255-value)
					}
				}
			}
		}
	}
	return im, ""
}

func psdUnpack(dst, src []byte) bool {
	for len(src) > 0 {
		op := int(int8(src[0]))
		src = src[1:]
		switch {
		case op >= 0:
			n := op + 1
			if n > len(src) || n > len(dst) {
				return false
			}
			copy(dst, src[:n])
			dst, src = dst[n:], src[n:]
		case op > -128:
			n := 1 - op
			if len(src) == 0 || n > len(dst) {
				return false
			}
			for i := range n {
				dst[i] = src[0]
			}
			dst, src = dst[n:], src[1:]
		}
	}
	return len(dst) == 0
}

func psdPascal(data []byte) string {
	high := []rune("ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ")
	var name strings.Builder
	for _, b := range data {
		if b < 128 {
			name.WriteByte(b)
		} else {
			name.WriteRune(high[b-128])
		}
	}
	return name.String()
}
