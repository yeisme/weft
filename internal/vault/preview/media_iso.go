package preview

import (
	"context"
	"math"
)

type mediaBoxes int

func (left *mediaBoxes) walk(v mediaView, fn func(string, mediaView)) {
	for v.n >= 8 && *left > 0 {
		*left--
		n, head := v.be(0, 4), int64(8)
		if n == 1 {
			n, head = v.be(8, 8), 16
		} else if n == 0 {
			n = v.n
		}
		if n < head || n > v.n {
			return
		}
		fn(string(v.get(4, 4)), v.part(head, n-head))
		v = v.after(n)
	}
}

// isoWhole says whether every box at the top is there to its end. The system decoder turns the missing half of a picture
// black instead of refusing it.
func isoWhole(v mediaView) bool {
	for range MaxEntries {
		if v.n < 8 {
			return v.n == 0
		}
		n := v.be(0, 4)
		if n == 1 {
			n = v.be(8, 8)
		} else if n == 0 {
			return true
		}
		if n < 8 || n > v.n {
			return false
		}
		v = v.after(n)
	}
	return true
}

func isoPhoto(ctx context.Context, m *Maker, s Source, o *Result, v mediaView) error {
	orientation := 1
	if !isoWhole(v) {
		o.Note = NoteDamaged
		return nil
	}
	left := mediaBoxes(MaxEntries)
	left.walk(v, func(tag string, b mediaView) {
		if tag != "meta" {
			return
		}
		var loc, idat mediaView
		var id int64 = -1
		var rotation int
		left.walk(b.after(4), func(tag string, d mediaView) {
			switch tag {
			case "iloc":
				loc = d
			case "idat":
				idat = d
			case "iinf":
				p := int64(6)
				if d.be(0, 1) > 0 {
					p = 8
				}
				left.walk(d.after(p), func(tag string, e mediaView) {
					if tag != "infe" {
						return
					}
					width := 2
					if e.be(0, 1) == 3 {
						width = 4
					}
					if string(e.get(6+int64(width), 4)) == "Exif" {
						id = e.be(4, width)
					}
				})
			case "iprp":
				left.walk(d, func(tag string, a mediaView) {
					if tag == "ipco" {
						left.walk(a, func(tag string, t mediaView) {
							switch tag {
							case "ispe":
								mediaDimensions(o, t.be(4, 4), t.be(8, 4))
							case "irot":
								rotation = [...]int{1, 8, 3, 6}[t.be(0, 1)%4]
							}
						})
					}
				})
			}
		})
		if id >= 0 {
			item := isoItem(v, idat, loc, id)
			if item.n >= 4 {
				off := 4 + item.be(0, 4)
				if string(item.get(0, 4)) == "Exif" {
					off = 0
				}
				orientation = exifRead(item.after(off), o, nil)
			}
		}
		if rotation != 0 {
			orientation = rotation
		}
		if orientation >= 5 {
			o.Width, o.Height = o.Height, o.Width
		}
	})
	return mediaOrientedTool("sips", orientation)(ctx, m, s, o)
}

func isoItem(file, idat, d mediaView, id int64) mediaView {
	ver := d.be(0, 1)
	if ver > 2 {
		return mediaView{}
	}
	offset, length, base, index := int(d.be(4, 1)>>4), int(d.be(4, 1)&15), int(d.be(5, 1)>>4), 0
	if ver > 0 {
		index = int(d.be(5, 1) & 15)
	}
	for _, n := range []int{offset, length, base, index} {
		if n != 0 && n != 4 && n != 8 {
			return mediaView{}
		}
	}
	p := int64(6)
	read := func(n int) int64 { x := d.be(p, n); p += int64(n); return x }
	width := 2
	if ver == 2 {
		width = 4
	}
	for range min(read(width), MaxEntries) {
		if p >= d.n {
			break
		}
		item := read(width)
		method := int64(0)
		if ver > 0 {
			method = read(2) & 15
		}
		ref := read(2)
		start := read(base)
		count := read(2)
		if item != id {
			p += count * int64(index+offset+length)
			continue
		}
		if method == 1 {
			file = idat
		}
		if method > 1 || ref != 0 || count > 256 || start < 0 || start > file.n {
			break
		}
		var data []byte
		for range count {
			p += int64(index)
			off, n := read(offset), read(length)
			if p > d.n || off < 0 || off > file.n-start || n <= 0 || n > 4<<20-int64(len(data)) {
				return mediaView{}
			}
			piece := file.get(start+off, n)
			if piece == nil {
				return mediaView{}
			}
			data = append(data, piece...)
		}
		return mediaBytes(data)
	}
	return mediaView{}
}

type isoTrack struct {
	kind, codec         string
	w, h, sw, sh        int64
	rotated             bool
	seconds, fps        float64
	offset, size, count int64
}

func isoSeconds(b mediaView) float64 {
	p, size := int64(12), 4
	if b.be(0, 1) == 1 {
		p, size = 20, 8
	}
	scale, d := b.be(p, 4), b.be(p+4, size)
	if scale <= 0 || d <= 0 || d == math.MaxUint32 {
		return 0
	}
	return float64(d) / float64(scale)
}

func (left *mediaBoxes) track(v mediaView, t *isoTrack, depth int) {
	if depth > 4 {
		return
	}
	left.walk(v, func(tag string, b mediaView) {
		switch tag {
		case "mdia", "minf", "stbl":
			left.track(b, t, depth+1)
		case "tkhd":
			p := int64(40)
			if b.be(0, 1) == 1 {
				p = 52
			}
			t.rotated = b.be(p, 4) == 0 && b.be(p+4, 4) != 0
			t.w, t.h = b.be(p+36, 2), b.be(p+40, 2)
		case "hdlr":
			if kind := string(b.get(8, 4)); kind == "vide" || kind == "soun" {
				t.kind = kind
			}
		case "mdhd":
			t.seconds = isoSeconds(b)
		case "stsd":
			if b.be(4, 4) > 0 {
				t.codec = string(b.get(12, 4))
				t.sw, t.sh = b.be(40, 2), b.be(42, 2)
			}
		case "stco", "co64":
			size := 4
			if tag == "co64" {
				size = 8
			}
			if b.be(4, 4) > 0 {
				t.offset = b.be(8, size)
			}
		case "stsz":
			t.size, t.count = b.be(4, 4), b.be(8, 4)
			if t.size == 0 {
				t.size = b.be(12, 4)
			}
		case "stts":
			var count float64
			n := b.be(4, 4)
			if n <= MaxEntries && n <= (b.n-8)/8 {
				if int(n) > int(*left) {
					return
				}
				*left -= mediaBoxes(n)
				for i := range n {
					count += float64(b.be(8+i*8, 4))
				}
				t.fps = count
			}
		}
	})
}

func mediaISO(v mediaView, o *Result, j *rawJPEGs) int {
	left := mediaBoxes(MaxEntries)
	orientation := 1
	first := true
	var walk func(mediaView, int)
	walk = func(d mediaView, depth int) {
		if depth > 6 {
			return
		}
		left.walk(d, func(tag string, b mediaView) {
			switch tag {
			case "moov":
				walk(b, depth+1)
			case "mvhd":
				if j == nil {
					mediaDuration(o, isoSeconds(b))
				}
			case "trak":
				var t isoTrack
				left.track(b, &t, 0)
				if j != nil && first && t.offset > 0 {
					j.add(v.part(t.offset, t.size))
				}
				first = false
				if j == nil && o.DurationMS == 0 {
					mediaDuration(o, t.seconds)
				}
				switch t.kind {
				case "vide":
					if j != nil && t.codec == "CRAW" {
						mediaDimensions(o, t.sw, t.sh)
					}
					if t.w == 0 || t.h == 0 {
						t.w, t.h = t.sw, t.sh
					}
					if t.rotated {
						t.w, t.h = t.h, t.w
					}
					if j != nil || o.Width == 0 {
						mediaDimensions(o, t.w, t.h)
						if j == nil {
							o.Facts.VideoCodec = mediaCodec(t.codec)
							if t.seconds > 0 {
								if t.fps == 0 {
									t.fps = float64(t.count)
								}
								o.Facts.FPS = t.fps / t.seconds
							}
						}
					}
				case "soun":
					if o.Facts.AudioCodec == "" {
						o.Facts.AudioCodec = mediaCodec(t.codec)
					}
				}
			case "uuid":
				if j != nil {
					walk(b.after(16), depth+1)
					if string(b.get(24, 4)) == "PRVW" {
						walk(b.after(20), depth+1)
					}
				}
			case "CMT1", "CMT2":
				if j != nil {
					if x := exifRead(b, o, j); x > 1 {
						orientation = x
					}
				}
			case "PRVW":
				if j != nil {
					for _, p := range []int64{16, 12, 0, 8, 20, 24} {
						j.add(b.after(p))
					}
				}
			}
		})
	}
	walk(v, 0)
	return orientation
}
