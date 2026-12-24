package preview

import (
	"bufio"
	"context"
	"encoding/binary"
	"image"
	"io"
	"math"
	"os"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

type meshPoint struct{ x, y, z float32 }

func (a meshPoint) sub(b meshPoint) meshPoint { return meshPoint{a.x - b.x, a.y - b.y, a.z - b.z} }
func (a meshPoint) valid() bool {
	return math.Abs(float64(a.x)) < 1e16 && math.Abs(float64(a.y)) < 1e16 && math.Abs(float64(a.z)) < 1e16
}

type meshFace struct {
	a, b, c meshPoint
	rgb     [3]byte
}

var meshClay = [3]byte{201, 194, 182}

type docMesh struct {
	faces          []meshFace
	facts          *domain.BlobFacts
	stride         int
	missing, large bool
}

func (m *docMesh) add(a, b, c meshPoint, rgb [3]byte) {
	if !a.valid() || !b.valid() || !c.valid() {
		return
	}
	n := m.facts.Triangles
	m.facts.Triangles++
	if n >= 20000000 {
		m.faces = nil
		m.large = true
		return
	}
	if m.stride == 0 {
		m.stride = 1
	}
	if len(m.faces) == 2000000 {
		m.stride *= 2
		for i := range 1000000 {
			m.faces[i] = m.faces[2*i]
		}
		m.faces = m.faces[:1000000]
	}
	if n%m.stride == 0 {
		m.faces = append(m.faces, meshFace{a, b, c, rgb})
	}
}
func docModel(ctx context.Context, _ *Maker, s Source, out *Result) error {
	f, e := os.Open(s.Path)
	if e != nil {
		return e
	}
	defer f.Close()
	m := docMesh{facts: &out.Facts}
	r := bufio.NewReaderSize(f, 65536)
	switch s.Format.ID {
	case "stl":
		h, _ := r.Peek(84)
		stat, e := f.Stat()
		if e != nil {
			return e
		}
		if len(h) == 84 && 84+50*int64(binary.LittleEndian.Uint32(h[80:])) == stat.Size() {
			n := int(binary.LittleEndian.Uint32(h[80:]))
			out.Facts.Vertices = 3 * n
			if n > 20000000 {
				out.Facts.Triangles = n
				out.Note = NoteTooLarge
				return nil
			}
			r.Discard(84)
			var buf [50]byte
			for i := range n {
				if i%8192 == 0 && ctx.Err() != nil {
					return ctx.Err()
				}
				if _, e = io.ReadFull(r, buf[:]); e != nil {
					return e
				}
				m.add(meshXYZ(buf[12:]), meshXYZ(buf[24:]), meshXYZ(buf[36:]), meshClay)
			}
		} else {
			m.lines(ctx, r, true)
		}
	case "obj":
		m.lines(ctx, r, false)
	case "ply":
		m.ply(ctx, r)
	default:
		data, e := io.ReadAll(io.LimitReader(r, MaxInflate+1))
		if e != nil {
			return e
		}
		if len(data) > MaxInflate {
			out.Note = NoteTooLarge
			return nil
		}
		m.gltf(ctx, data)
	}
	if s.Format.ID == "stl" || s.Format.ID == "ply" {
		// Printers and scanners measure height along z; everything else here has y pointing up.
		up := func(p meshPoint) meshPoint { return meshPoint{p.x, p.z, -p.y} }
		for i, f := range m.faces {
			m.faces[i].a, m.faces[i].b, m.faces[i].c = up(f.a), up(f.b), up(f.c)
		}
	}
	switch {
	case m.large:
		out.Note = NoteTooLarge
	case len(m.faces) > 0:
		return m.render(ctx, out)
	case m.missing:
		out.Note = NoteMissingParts
	case s.Format.ID == "ply" && m.facts.Vertices > 0:
		out.Note = NoteUnsupported // a cloud of points has no surface to draw
	default:
		out.Note = NoteDamaged
	}
	return ctx.Err()
}
func meshXYZ(b []byte) meshPoint {
	f := func(i int) float32 { return math.Float32frombits(binary.LittleEndian.Uint32(b[i:])) }
	return meshPoint{f(0), f(4), f(8)}
}
func (m *docMesh) lines(ctx context.Context, r io.Reader, stl bool) {
	scan := bufio.NewScanner(r)
	scan.Buffer(nil, 1<<20)
	var vertices []meshPoint
	materials := map[string]bool{}
	for scan.Scan() && ctx.Err() == nil {
		line, _, _ := strings.Cut(scan.Text(), "#")
		a := strings.Fields(line)
		if len(a) < 2 {
			continue
		}
		if a[0] == "usemtl" && !stl && len(materials) < MaxEntries {
			materials[a[1]] = true
			m.facts.Materials = len(materials)
		}
		if len(a) < 4 {
			continue
		}
		if stl && a[0] == "vertex" || !stl && a[0] == "v" {
			x, e := strconv.ParseFloat(a[1], 32)
			y, e2 := strconv.ParseFloat(a[2], 32)
			z, e3 := strconv.ParseFloat(a[3], 32)
			if e != nil || e2 != nil || e3 != nil {
				return
			}
			vertices = append(vertices, meshPoint{float32(x), float32(y), float32(z)})
			m.facts.Vertices++
			if len(vertices) > 10000000 {
				m.large = true
				return
			}
			if stl && len(vertices) == 3 {
				m.add(vertices[0], vertices[1], vertices[2], meshClay)
				vertices = vertices[:0]
			}
		} else if a[0] == "f" && !stl {
			var first, prev meshPoint
			for j, t := range a[1:] {
				index, _, _ := strings.Cut(t, "/")
				i := docInt(index)
				if i < 0 {
					i += len(vertices) + 1
				}
				if i <= 0 || i > len(vertices) {
					break
				}
				v := vertices[i-1]
				if j == 0 {
					first = v
				} else if j >= 2 {
					m.add(first, prev, v, meshClay)
				}
				prev = v
			}
		}
	}
}
func (m *docMesh) ply(ctx context.Context, r *bufio.Reader) {
	type prop struct{ count, kind, name string }
	type element struct {
		name  string
		n     int
		props []prop
	}
	var elems []element
	var order binary.ByteOrder
	for i := 0; ; i++ {
		line, e := r.ReadSlice('\n')
		if e != nil || i >= 1024 {
			return
		}
		a := strings.Fields(string(line))
		if len(a) == 0 {
			continue
		}
		if a[0] == "end_header" {
			break
		}
		if len(a) < 3 {
			continue
		}
		switch a[0] {
		case "format":
			switch a[1] {
			case "binary_big_endian":
				order = binary.BigEndian
			case "binary_little_endian":
				order = binary.LittleEndian
			case "ascii":
			default:
				return
			}
		case "element":
			n := docInt(a[2])
			if n < 0 || n > 30000000 {
				m.large = true
				return
			}
			elems = append(elems, element{a[1], n, nil})
		case "property":
			if len(elems) == 0 {
				return
			}
			el := &elems[len(elems)-1]
			p := prop{"", a[1], a[2]}
			if len(a) == 5 && a[1] == "list" {
				p = prop{a[2], a[3], a[4]}
			}
			el.props = append(el.props, p)
		}
	}
	scan := bufio.NewScanner(r)
	scan.Split(bufio.ScanWords)
	sizes := map[string]int{"char": 1, "uchar": 1, "int8": 1, "uint8": 1, "short": 2, "ushort": 2, "int16": 2, "uint16": 2, "int": 4, "uint": 4, "int32": 4, "uint32": 4, "float": 4, "float32": 4, "double": 8, "float64": 8}
	good := true
	read := func(kind string) float64 {
		if order == nil {
			if scan.Scan() {
				v, e := strconv.ParseFloat(scan.Text(), 64)
				good = e == nil
				return v
			}
			good = false
			return 0
		}
		n := sizes[kind]
		buf, e := r.Peek(n)
		if n == 0 || e != nil {
			good = false
			return 0
		}
		r.Discard(n)
		switch n {
		case 1:
			return float64(buf[0])
		case 2:
			if kind == "short" || kind == "int16" {
				return float64(int16(order.Uint16(buf)))
			}
			return float64(order.Uint16(buf))
		case 4:
			v := order.Uint32(buf)
			if kind == "float" || kind == "float32" {
				return float64(math.Float32frombits(v))
			}
			if kind == "int" || kind == "int32" {
				return float64(int32(v))
			}
			return float64(v)
		}
		return math.Float64frombits(order.Uint64(buf))
	}
	var vertices []meshPoint
	var paint [][3]byte // colours of a scan, one for each vertex
	for _, el := range elems {
		if len(el.props) == 0 {
			return
		}
		for i := range el.n {
			if i%4096 == 0 && ctx.Err() != nil {
				return
			}
			var v meshPoint
			var ink [3]byte
			inked := false
			for _, p := range el.props {
				if p.count != "" {
					n := int(read(p.count))
					if !good || n < 0 || n > 65536 {
						return
					}
					var first, prev meshPoint
					rgb := meshClay
					for j := range n {
						idx := int(read(p.kind))
						if !good {
							return
						}
						if el.name != "face" || p.name != "vertex_indices" && p.name != "vertex_index" {
							continue
						}
						if idx < 0 || idx >= len(vertices) {
							return
						}
						pt := vertices[idx]
						if j == 0 {
							first = pt
							if idx < len(paint) {
								rgb = paint[idx]
							}
						} else if j >= 2 {
							m.add(first, prev, pt, rgb)
						}
						prev = pt
					}
				} else {
					val := float32(read(p.kind))
					if !good {
						return
					}
					switch p.name {
					case "red", "green", "blue":
						if p.kind == "uchar" || p.kind == "uint8" {
							ink[strings.Index("rgb", p.name[:1])], inked = byte(val), true
						}
					case "x":
						v.x = val
					case "y":
						v.y = val
					case "z":
						v.z = val
					}
				}
			}
			if el.name == "vertex" {
				if len(vertices) >= 10000000 {
					m.large = true
					return
				}
				vertices = append(vertices, v)
				if inked {
					paint = append(paint, ink)
				}
				m.facts.Vertices++
			}
		}
	}
}
func docBlend(_ context.Context, m *Maker, s Source, out *Result) error {
	out.Note = NoteUnsupported
	d, e := docRead(s.Path, 32<<20)
	if e != nil {
		return e
	}
	if len(d) < 12 || string(d[:7]) != "BLENDER" {
		return nil
	}
	var order binary.ByteOrder = binary.LittleEndian
	if d[8] == 'V' {
		order = binary.BigEndian
	}
	hdr := 24
	if d[7] == '_' {
		hdr = 20
	}
	for d = d[12:]; len(d) >= hdr; {
		n := int(order.Uint32(d[4:]))
		tag := string(d[:4])
		d = d[hdr:]
		if n > len(d) {
			break
		}
		if tag == "TEST" && n >= 8 {
			w, h := int(order.Uint32(d)), int(order.Uint32(d[4:]))
			if w < 1 || h < 1 || max(w, h) > DisplayMax || w*h*4 > n-8 || int64(w*h) > m.opt.MaxPixels {
				break
			}
			im := image.NewNRGBA(image.Rect(0, 0, w, h))
			for y := range h {
				copy(im.Pix[y*w*4:(y+1)*w*4], d[8+(h-1-y)*w*4:])
			}
			out.Image, out.By = im, "embedded"
			break
		}
		d = d[n:]
	}
	return nil
}
