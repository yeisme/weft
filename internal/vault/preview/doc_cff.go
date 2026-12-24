package preview

// CFF stores cubic outlines as Type 2 charstrings, with shared subroutines.
type docCFF struct{ glyphs, global, local [][]byte }

func docCFFIndex(d []byte) ([][]byte, []byte) {
	if len(d) < 2 {
		return nil, nil
	}
	n := fontU16(d)
	d = d[2:]
	if n == 0 {
		return nil, d
	}
	if len(d) == 0 {
		return nil, nil
	}
	width := int(d[0])
	d = d[1:]
	start := (n + 1) * width
	if width < 1 || width > 4 || start > len(d) {
		return nil, nil
	}
	parts := make([][]byte, 0, n)
	prev := 0
	for i := 0; i <= n; i++ {
		end := 0
		for _, b := range d[i*width : (i+1)*width] {
			end = end*256 + int(b)
		}
		end--
		if end < prev || start+end > len(d) {
			return nil, nil
		}
		if i > 0 {
			parts = append(parts, d[start+prev:start+end])
		}
		prev = end
	}
	return parts, d[start+prev:]
}
func docCFFNumber(d []byte, dict bool) (float32, int) {
	b := int(d[0])
	switch {
	case b >= 32 && b <= 246:
		return float32(b - 139), 1
	case b >= 247 && b < 255 && len(d) >= 2:
		if b < 251 {
			return float32((b-247)*256 + 108 + int(d[1])), 2
		}
		return -float32((b-251)*256 + 108 + int(d[1])), 2
	case b == 28 && len(d) >= 3:
		return float32(int16(fontU16(d[1:]))), 3
	case b == 29 && dict && len(d) >= 5:
		return float32(int32(fontU32(d[1:]))), 5
	case b == 255 && !dict && len(d) >= 5:
		return float32(int32(fontU32(d[1:]))) / 65536, 5
	case b == 30 && dict:
		for j := 1; j < len(d); j++ {
			if d[j]&15 == 15 || d[j]>>4 == 15 {
				return 0, j + 1
			}
		}
	}
	return 0, 0
}
func docCFFDict(d []byte, key byte) []int {
	var stack []int
	for len(d) > 0 && len(stack) < 64 {
		v, n := docCFFNumber(d, true)
		if n > 0 {
			stack = append(stack, int(v))
			d = d[n:]
			continue
		}
		if d[0] == key {
			return stack
		}
		if d[0] == 12 && len(d) > 1 {
			d = d[1:]
		}
		d = d[1:]
		stack = stack[:0]
	}
	return nil
}
func readDocCFF(d []byte) *docCFF {
	if len(d) < 4 || d[0] != 1 || int(d[2]) > len(d) {
		return nil
	}
	_, rest := docCFFIndex(d[d[2]:])
	top, rest := docCFFIndex(rest)
	if len(top) == 0 {
		return nil
	}
	_, rest = docCFFIndex(rest)
	c := &docCFF{}
	c.global, _ = docCFFIndex(rest)
	ptr := docCFFDict(top[0], 17)
	if len(ptr) != 1 || ptr[0] < 0 || ptr[0] >= len(d) {
		return nil
	}
	c.glyphs, _ = docCFFIndex(d[ptr[0]:])
	priv := docCFFDict(top[0], 18)
	if len(priv) == 2 && priv[0] > 0 && priv[1] >= 0 && priv[1] <= len(d) && priv[0] <= len(d)-priv[1] {
		p := d[priv[1]:]
		local := docCFFDict(p[:priv[0]], 19)
		if len(local) == 1 && local[0] >= 0 && local[0] < len(p) {
			c.local, _ = docCFFIndex(p[local[0]:])
		}
	}
	return c
}
func (c *docCFF) outline(id int, budget *int) docOutline {
	if id >= len(c.glyphs) {
		return nil
	}
	var out docOutline
	var args []float32
	var cur fontPoint
	delta := func(x, y float32) fontPoint { cur.x += x; cur.y += y; return cur }
	line := func(x, y float32) { out = append(out, fontCurve{'L', [3]fontPoint{delta(x, y)}}) }
	curve := func(a, b, h, k, x, y float32) {
		out = append(out, fontCurve{'C', [3]fontPoint{delta(a, b), delta(h, k), delta(x, y)}})
	}
	stems := 0
	var run func([]byte, int) bool
	run = func(d []byte, depth int) bool {
		if depth > 10 {
			return false
		}
		for len(d) > 0 {
			*budget--
			if *budget <= 0 || len(args) > 48 || len(out) > 20000 {
				return false
			}
			v, n := docCFFNumber(d, false)
			if n > 0 {
				args = append(args, v)
				d = d[n:]
				continue
			}
			op := d[0]
			d = d[1:]
			a := args
			switch op {
			case 1, 3, 18, 23, 19, 20:
				stems += len(a) / 2
				if op == 19 || op == 20 {
					skip := (stems + 7) / 8
					if skip > len(d) {
						return false
					}
					d = d[skip:]
				}
			case 4, 21, 22:
				if len(a) == 0 {
					return false
				}
				x, y := float32(0), float32(0)
				if op == 4 {
					y = a[len(a)-1]
				} else if op == 22 {
					x = a[len(a)-1]
				} else if len(a) >= 2 {
					x, y = a[len(a)-2], a[len(a)-1]
				}
				out = append(out, fontCurve{'M', [3]fontPoint{delta(x, y)}})
			case 5, 25:
				for len(a) >= 2 && (op == 5 || len(a) > 6) {
					line(a[0], a[1])
					a = a[2:]
				}
				if op == 25 && len(a) == 6 {
					curve(a[0], a[1], a[2], a[3], a[4], a[5])
				}
			case 6, 7:
				for i, x := range a {
					if (i%2 == 0) == (op == 6) {
						line(x, 0)
					} else {
						line(0, x)
					}
				}
			case 8, 24:
				for len(a) >= 6 {
					curve(a[0], a[1], a[2], a[3], a[4], a[5])
					a = a[6:]
				}
				if op == 24 && len(a) == 2 {
					line(a[0], a[1])
				}
			case 26, 27:
				extra := float32(0)
				if len(a)%2 != 0 {
					extra = a[0]
					a = a[1:]
				}
				for len(a) >= 4 {
					if op == 26 {
						curve(extra, a[0], a[1], a[2], 0, a[3])
					} else {
						curve(a[0], extra, a[1], a[2], a[3], 0)
					}
					extra = 0
					a = a[4:]
				}
			case 30, 31:
				horizontal := op == 31
				for len(a) >= 4 {
					extra := float32(0)
					if len(a) == 5 {
						extra = a[4]
					}
					if horizontal {
						curve(a[0], 0, a[1], a[2], extra, a[3])
					} else {
						curve(0, a[0], a[1], a[2], a[3], extra)
					}
					horizontal = !horizontal
					a = a[4:]
				}
			case 10, 29:
				if len(a) == 0 {
					return false
				}
				subs := c.local
				if op == 29 {
					subs = c.global
				}
				bias := 107
				if len(subs) >= 33900 {
					bias = 32768
				} else if len(subs) >= 1240 {
					bias = 1131
				}
				idx := int(a[len(a)-1]) + bias
				args = a[:len(a)-1]
				if idx < 0 || idx >= len(subs) || !run(subs[idx], depth+1) {
					return false
				}
				continue
			case 11, 14:
				return true
			default:
				return false
			}
			args = args[:0]
		}
		return true
	}
	if !run(c.glyphs[id], 0) {
		return nil
	}
	return out
}
