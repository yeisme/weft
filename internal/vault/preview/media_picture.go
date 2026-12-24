package preview

import (
	"bufio"
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"image"
	"io"
	"math"
	"slices"
	"strconv"
	"strings"
)

// SVG is served directly. Only inspect the root element for its intrinsic size.
func svgSize(_ context.Context, _ *Maker, _ Source, o *Result, v mediaView) error {
	decoder := xml.NewDecoder(io.LimitReader(v.reader(), 65536))
	dimension := func(raw string) int {
		value, err := strconv.ParseFloat(strings.TrimSuffix(strings.TrimSpace(raw), "px"), 64)
		if err != nil || !(value > 0 && value <= math.MaxInt32) {
			return 0
		}
		return int(math.Round(value))
	}
	for {
		token, err := decoder.Token()
		if err != nil {
			return nil
		}
		root, ok := token.(xml.StartElement)
		if !ok {
			continue
		}
		if root.Name.Local != "svg" {
			return nil
		}
		var box []string
		for _, attr := range root.Attr {
			switch attr.Name.Local {
			case "width":
				o.Width = dimension(attr.Value)
			case "height":
				o.Height = dimension(attr.Value)
			case "viewBox":
				box = strings.Fields(strings.ReplaceAll(attr.Value, ",", " "))
			}
		}
		if (o.Width == 0 || o.Height == 0) && len(box) == 4 {
			o.Width, o.Height = dimension(box[2]), dimension(box[3])
		}
		return nil
	}
}

func mediaPicture(_ context.Context, m *Maker, s Source, o *Result, v mediaView) error {
	var im image.Image
	orientation := 1
	by := "native"
	switch s.Format.ID {
	case "tga":
		im, o.Note = m.tgaImage(v)
	case "icns", "ico":
		im, o.Note = m.iconImage(v, s.Format.ID == "icns")
		by = "embedded"
	default:
		if s.Format.ID == "tiff" {
			orientation = exifRead(v, o, nil)
		}
		im, o.Note = m.mediaDecode(v, s.Format.ID)
	}
	if im == nil && orientation >= 5 {
		o.Width, o.Height = o.Height, o.Width
	}
	if im != nil {
		o.Width, o.Height = im.Bounds().Dx(), im.Bounds().Dy()
		if orientation >= 5 {
			o.Width, o.Height = o.Height, o.Width
		}
		mediaDraw(o, im, by, orientation)
	}
	return nil
}

func (m *Maker) tgaImage(v mediaView) (image.Image, string) {
	b := v.get(0, 18)
	if b == nil || b[1] != 0 || b[2] != 2 && b[2] != 10 || b[16] != 24 && b[16] != 32 {
		return nil, NoteDamaged
	}
	w, h := int(mediaLE.Uint16(b[12:])), int(mediaLE.Uint16(b[14:]))
	if !m.mediaFits(w, h) {
		return nil, NoteTooLarge
	}
	size := int(b[16] / 8)
	body := v.after(18 + int64(b[0]))
	if b[2] == 2 && body.n < int64(w*h*size) || body.n < int64((w*h+127)/128*(size+1)) {
		return nil, NoteDamaged
	}
	r := bufio.NewReader(body.reader())
	im := image.NewNRGBA(image.Rect(0, 0, w, h))
	pixel := [4]byte{3: 255}
	for i := 0; i < w*h; {
		count, repeat := 1, false
		if b[2] == 10 {
			code, err := r.ReadByte()
			if err != nil {
				return nil, NoteDamaged
			}
			count, repeat = int(code&127)+1, code >= 128
			if count > w*h-i {
				return nil, NoteDamaged
			}
		}
		for j := range count {
			if !repeat || j == 0 {
				if _, err := io.ReadFull(r, pixel[:size]); err != nil {
					return nil, NoteDamaged
				}
			}
			x, y := i%w, i/w
			if b[17]&32 == 0 {
				y = h - 1 - y
			}
			if b[17]&16 != 0 {
				x = w - 1 - x
			}
			p := im.Pix[(y*w+x)*4:]
			p[0], p[1], p[2], p[3] = pixel[2], pixel[1], pixel[0], pixel[3]
			i++
		}
	}
	return im, ""
}

const mediaPNG = "\x89PNG\r\n\x1a\n"

func (m *Maker) iconImage(v mediaView, mac bool) (image.Image, string) {
	type entry struct {
		src  mediaView
		area int
		png  bool
	}
	var entries []entry
	add := func(s mediaView) {
		if string(s.get(0, 8)) == mediaPNG {
			w, h := int(s.be(16, 4)), int(s.be(20, 4))
			if m.mediaFits(w, h) {
				entries = append(entries, entry{s, w * h, true})
			}
		} else if !mac && s.le(0, 4) >= 40 {
			w, h := int(s.le(4, 4)), int(s.le(8, 4)/2)
			if w <= 1024 && h <= 1024 && m.mediaFits(w, h) {
				entries = append(entries, entry{s, w * h, false})
			}
		}
	}
	if mac {
		if string(v.get(0, 4)) != "icns" {
			return nil, NoteDamaged
		}
		v = v.part(0, v.be(4, 4))
		for p, i := int64(8), 0; p+8 <= v.n && i < 1024; i++ {
			n := v.be(p+4, 4)
			if n < 8 || n > v.n-p {
				return nil, NoteDamaged
			}
			add(v.part(p+8, n-8))
			p += n
		}
		if len(entries) == 0 && v.n > 8 {
			return nil, NoteNeedsTool
		}
	} else {
		if v.le(0, 2) != 0 || v.le(2, 2) != 1 && v.le(2, 2) != 2 {
			return nil, NoteDamaged
		}
		for i := range min(v.le(4, 2), 1024) {
			p := 6 + 16*i
			add(v.part(v.le(p+12, 4), v.le(p+8, 4)))
		}
	}
	slices.SortFunc(entries, func(a, b entry) int { return b.area - a.area })
	for _, e := range entries[:min(len(entries), 32)] {
		if e.png {
			if im, _ := m.mediaDecode(e.src, "png"); im != nil {
				return im, ""
			}
		} else if im := m.iconDIB(e.src); im != nil {
			return im, ""
		}
	}
	return nil, NoteDamaged
}

// In a DIB icon the height includes a second, one-bit transparency mask.
func (m *Maker) iconDIB(s mediaView) image.Image {
	header, w, h, depth := int(s.le(0, 4)), int(s.le(4, 4)), int(s.le(8, 4)/2), int(s.le(14, 2))
	if header != 40 && header != 108 && header != 124 || s.le(16, 4) != 0 {
		return nil
	}
	palette := 0
	switch depth {
	case 1, 4, 8:
		palette = int(s.le(32, 4))
		if palette == 0 {
			palette = 1 << depth
		}
		if palette > 1<<depth {
			return nil
		}
	case 24, 32:
	default:
		return nil
	}
	start := header + 4*palette
	stride, mask := (w*depth+31)/32*4, (w+31)/32*4
	data := s.get(0, int64(start+stride*h))
	if data == nil {
		return nil
	}
	alpha := s.get(int64(len(data)), int64(mask*h))
	im := image.NewNRGBA(image.Rect(0, 0, w, h))
	hasAlpha := false
	for y := range h {
		row := data[start+y*stride:]
		for x := range w {
			var rgb []byte
			if depth <= 8 {
				index := int(row[x*depth/8]>>(8-depth-x*depth%8)) & ((1 << depth) - 1)
				if index >= palette {
					return nil
				}
				rgb = data[header+index*4:]
			} else {
				rgb = row[x*(depth/8):]
			}
			p := im.Pix[((h-y-1)*w+x)*4:]
			p[0], p[1], p[2], p[3] = rgb[2], rgb[1], rgb[0], 255
			if depth == 32 {
				p[3] = rgb[3]
				hasAlpha = hasAlpha || rgb[3] != 0
			}
		}
	}
	if !hasAlpha {
		for y := range h {
			for x := range w {
				a := byte(255)
				if alpha != nil && alpha[y*mask+x/8]&(128>>(x%8)) != 0 {
					a = 0
				}
				im.Pix[((h-y-1)*w+x)*4+3] = a
			}
		}
	}
	return im
}

func mediaArchive(_ context.Context, m *Maker, s Source, o *Result) error {
	b, err := openBag(s.Path)
	if err != nil {
		o.Note = NoteDamaged
		return nil
	}
	defer b.close()
	paths := map[string][]string{"sketch": {"previews/preview.png"}, "fig": {"thumbnail.png"}, "procreate": {"QuickLook/Thumbnail.png"}, "kra": {"mergedimage.png", "preview.png"}, "xd": {"preview.png", "thumbnail.png"}}
	for _, path := range paths[s.Format.ID] {
		data, err := b.read(path, 64<<20)
		if err != nil {
			switch {
			case errors.Is(err, errTooMuch):
				o.Note = NoteTooLarge
			case errors.Is(err, errEncrypted):
				o.Note = NoteEncrypted
			default:
				o.Note = NoteDamaged
			}
			continue
		}
		if data == nil {
			continue
		}
		if mediaEmbedded(m, o, mediaBytes(data), "png") {
			break
		}
	}
	return nil
}

func mediaEmbedded(m *Maker, o *Result, v mediaView, kind string) bool {
	im, note := m.mediaDecode(v, kind)
	o.Note = note
	if im == nil {
		return false
	}
	if o.Width == 0 {
		o.Width, o.Height = im.Bounds().Dx(), im.Bounds().Dy()
	}
	mediaDraw(o, im, "embedded", 1)
	return true
}

func affinityPicture(_ context.Context, m *Maker, _ Source, o *Result, v mediaView) error {
	b := v.get(max(0, v.n-32<<20), min(v.n, 32<<20))
	for range 64 {
		i := bytes.LastIndex(b, []byte(mediaPNG))
		if i < 0 {
			break
		}
		if mediaEmbedded(m, o, mediaBytes(b[i:]), "png") {
			break
		}
		b = b[:i]
	}
	return nil
}

// sips resamples even small inputs, so its output bounds cannot tell us the original size.
func mediaPhotoSize(_ context.Context, _ *Maker, s Source, o *Result, v mediaView) error {
	switch s.Format.ID {
	case "dds":
		if string(v.get(0, 4)) == "DDS " {
			mediaDimensions(o, v.le(16, 4), v.le(12, 4))
		}
	case "jp2":
		if v.be(0, 4) == 0xff4fff51 {
			mediaDimensions(o, v.be(8, 4)-v.be(16, 4), v.be(12, 4)-v.be(20, 4))
		}
		left := mediaBoxes(512)
		left.walk(v, func(tag string, b mediaView) {
			if tag == "jp2h" {
				left.walk(b, func(key string, d mediaView) {
					if key == "ihdr" {
						mediaDimensions(o, d.be(4, 4), d.be(0, 4))
					}
				})
			}
		})
	case "exr":
		if v.le(0, 4) != 20000630 {
			break
		}
		data := v.get(0, min(v.n, 1<<20))
		for _, key := range []string{"displayWindow", "dataWindow"} {
			marker := []byte(key + "\x00box2i\x00\x10\x00\x00\x00")
			if p := bytes.Index(data, marker); p >= 0 && p+len(marker)+16 <= len(data) {
				d := mediaBytes(data[p+len(marker):])
				coord := func(pos int64) int64 { return int64(int32(d.le(pos, 4))) }
				mediaDimensions(o, 1+coord(8)-coord(0), 1+coord(12)-coord(4))
				break
			}
		}
	case "hdr":
		for _, line := range bytes.Split(v.get(0, min(v.n, 65536)), []byte{'\n'}) {
			fields := bytes.Fields(line)
			if len(fields) == 4 && len(fields[0]) == 2 && fields[0][1] == 'Y' && len(fields[2]) == 2 && fields[2][1] == 'X' {
				h, _ := strconv.Atoi(string(fields[1]))
				w, _ := strconv.Atoi(string(fields[3]))
				mediaDimensions(o, int64(w), int64(h))
				break
			}
		}
	case "jxl":
		if v.be(0, 2) != 0xff0a {
			left := mediaBoxes(512)
			left.walk(v, func(tag string, b mediaView) {
				if tag == "jxlc" {
					v = b
				} else if tag == "jxlp" && b.be(0, 4)&0x7fffffff == 0 {
					v = b.after(4)
				}
			})
		}
		if v.be(0, 2) == 0xff0a && v.n >= 10 {
			bits := uint64(v.le(2, 8))
			read := func(n uint64) uint64 { a := bits & ((1 << n) - 1); bits >>= n; return a }
			small := read(1) != 0
			side := func() int64 {
				if small {
					return 8 * int64(read(5)+1)
				}
				return int64(1 + read(9+4*read(2)))
			}
			h := side()
			ratio := read(3)
			var w int64
			if ratio == 0 {
				w = side()
			} else {
				r := [...][2]int64{{}, {1, 1}, {12, 10}, {4, 3}, {3, 2}, {16, 9}, {5, 4}, {2, 1}}[ratio]
				w = h * r[0] / r[1]
			}
			mediaDimensions(o, w, h)
		}
	}
	return nil
}
