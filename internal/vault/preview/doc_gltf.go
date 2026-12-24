package preview

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"math"
	"strings"
)

type meshMatrix [16]float32

var meshIdentity = meshMatrix{1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1}

func (a meshMatrix) mul(b meshMatrix) (c meshMatrix) {
	for i := range 16 {
		for j := range 4 {
			c[i] += a[i%4+4*j] * b[i/4*4+j]
		}
	}
	return
}
func (a meshMatrix) point(p meshPoint) meshPoint {
	f := func(i int) float32 { return a[i]*p.x + a[i+4]*p.y + a[i+8]*p.z + a[i+12] }
	return meshPoint{f(0), f(1), f(2)}
}

type gltfNode struct {
	Mesh               *int
	Children           []int
	Matrix             *meshMatrix
	Translation, Scale *[3]float32
	Rotation           *[4]float32
}

func (n gltfNode) transform() meshMatrix {
	if n.Matrix != nil {
		return *n.Matrix
	}
	a := meshIdentity
	if n.Rotation != nil {
		x, y, z, w := n.Rotation[0], n.Rotation[1], n.Rotation[2], n.Rotation[3]
		a = meshMatrix{1 - 2*(y*y+z*z), 2 * (x*y + z*w), 2 * (x*z - y*w), 0, 2 * (x*y - z*w), 1 - 2*(x*x+z*z), 2 * (y*z + x*w), 0, 2 * (x*z + y*w), 2 * (y*z - x*w), 1 - 2*(x*x+y*y), 0, 0, 0, 0, 1}
	}
	if n.Scale != nil {
		for i := range 12 {
			a[i] *= n.Scale[i/4]
		}
	}
	if n.Translation != nil {
		copy(a[12:], n.Translation[:])
	}
	return a
}

type gltfFile struct {
	Scene  int
	Scenes []struct{ Nodes []int }
	Nodes  []gltfNode
	Meshes []struct {
		Primitives []struct {
			Attributes              map[string]int
			Indices, Material, Mode *int
		}
	}
	Materials []struct {
		PBRMetallicRoughness struct{ BaseColorFactor *[4]float64 }
	}
	Animations []json.RawMessage
	Accessors  []struct {
		BufferView, ByteOffset, ComponentType, Count int
		Type                                         string
	}
	BufferViews []struct{ Buffer, ByteLength, ByteOffset, ByteStride int }
	Buffers     []struct {
		URI        string
		ByteLength int
	}
	data [][]byte
}
type gltfSpan struct {
	data                 []byte
	count, stride, width int
}

func (g *gltfFile) span(i int, position bool) (s gltfSpan) {
	if i < 0 || i >= len(g.Accessors) {
		return
	}
	a := g.Accessors[i]
	if a.BufferView < 0 || a.BufferView >= len(g.BufferViews) || a.Count <= 0 || a.Count > 100000000 {
		return
	}
	v := g.BufferViews[a.BufferView]
	if v.Buffer < 0 || v.Buffer >= len(g.data) || v.ByteLength <= 0 || v.ByteLength > MaxInflate || v.ByteOffset < 0 || v.ByteOffset > MaxInflate || a.ByteOffset < 0 || a.ByteOffset >= v.ByteLength {
		return
	}
	width := map[int]int{5121: 1, 5123: 2, 5125: 4}[a.ComponentType]
	if position {
		if a.ComponentType != 5126 || a.Type != "VEC3" {
			return
		}
		width = 12
	} else if width == 0 || a.Type != "SCALAR" {
		return
	}
	stride := v.ByteStride
	if stride == 0 {
		stride = width
	}
	if stride < width || stride > 252 || int64(a.Count-1)*int64(stride)+int64(width) > int64(v.ByteLength-a.ByteOffset) {
		return
	}
	end := v.ByteOffset + v.ByteLength
	if end > g.Buffers[v.Buffer].ByteLength {
		return
	}
	s = gltfSpan{nil, a.Count, stride, width}
	if end <= len(g.data[v.Buffer]) {
		s.data = g.data[v.Buffer][v.ByteOffset+a.ByteOffset : end]
	}
	return
}
func (m *docMesh) gltf(ctx context.Context, data []byte) {
	le := binary.LittleEndian
	var bin []byte
	if len(data) >= 12 && string(data[:4]) == "glTF" {
		if le.Uint32(data[4:]) != 2 || int(le.Uint32(data[8:])) > len(data) {
			return
		}
		chunks := data[12:]
		data = nil
		for len(chunks) >= 8 {
			n := int(le.Uint32(chunks))
			if n > len(chunks)-8 {
				return
			}
			switch string(chunks[4:8]) {
			case "JSON":
				data = chunks[8 : 8+n]
			case "BIN\x00":
				bin = chunks[8 : 8+n]
			}
			chunks = chunks[8+n:]
		}
	}
	var g gltfFile
	if bytes.Count(data, []byte(",")) > 500000 || bytes.Count(data, []byte("{")) > 100000 {
		m.large = true
		return
	}
	if json.Unmarshal(data, &g) != nil {
		return
	}
	m.facts.Materials = len(g.Materials)
	m.facts.Animations = len(g.Animations)
	for i, b := range g.Buffers {
		var buf []byte
		if b.ByteLength > 0 && b.ByteLength <= MaxInflate {
			if b.URI == "" && i == 0 {
				buf = bin
			} else if strings.HasPrefix(b.URI, "data:") {
				if enc, payload, ok := strings.Cut(b.URI, ","); ok && strings.HasSuffix(enc, ";base64") {
					buf, _ = base64.StdEncoding.DecodeString(payload)
				}
			}
		}
		g.data = append(g.data, buf)
	}
	seen := make(map[int]bool)
	work := 0
	remaining := 20000000
	draw := func(id int, a meshMatrix) {
		if id < 0 || id >= len(g.Meshes) {
			return
		}
		for _, p := range g.Meshes[id].Primitives {
			work++
			if work > 500000 {
				return
			}
			pos, ok := p.Attributes["POSITION"]
			if !ok {
				continue
			}
			vertices := g.span(pos, true)
			mode := 4
			if p.Mode != nil {
				mode = *p.Mode
			}
			if mode < 4 || mode > 6 || vertices.count == 0 {
				continue
			}
			var indices gltfSpan
			n := vertices.count
			if p.Indices != nil {
				indices = g.span(*p.Indices, false)
				n = indices.count
			}
			if n < 3 {
				continue
			}
			count := n / 3
			if mode != 4 {
				count = n - 2
			}
			m.facts.Vertices += vertices.count
			if vertices.data == nil || p.Indices != nil && indices.data == nil {
				m.missing = true
				m.facts.Triangles += count
				continue
			}
			if count > remaining || m.facts.Triangles+count > 20000000 {
				m.large = true
				m.facts.Triangles += count
				m.faces = nil
				continue
			}
			remaining -= count
			rgb := meshClay
			if p.Material != nil && *p.Material >= 0 && *p.Material < len(g.Materials) {
				if c := g.Materials[*p.Material].PBRMetallicRoughness.BaseColorFactor; c != nil {
					for i := range 3 {
						rgb[i] = byte(255*math.Pow(min(1, max(0, c[i])), 1/2.2) + 0.5)
					}
				}
			}
			point := func(j int) meshPoint {
				if indices.data != nil {
					b := indices.data[j*indices.stride:]
					switch indices.width {
					case 1:
						j = int(b[0])
					case 2:
						j = int(le.Uint16(b))
					case 4:
						j = int(le.Uint32(b))
					}
				}
				if j >= vertices.count {
					return meshPoint{x: float32(math.NaN())}
				}
				return a.point(meshXYZ(vertices.data[j*vertices.stride:]))
			}
			for j := range count {
				if j%8192 == 0 && ctx.Err() != nil {
					return
				}
				x, y, z := 3*j, 3*j+1, 3*j+2
				if mode == 5 {
					x, y, z = j, j+1, j+2
				} else if mode == 6 {
					x, y, z = 0, j+1, j+2
				}
				m.add(point(x), point(y), point(z), rgb)
			}
		}
	}
	var walk func(int, meshMatrix, int)
	walk = func(i int, a meshMatrix, depth int) {
		if i < 0 || i >= len(g.Nodes) || seen[i] || depth > 96 || ctx.Err() != nil {
			return
		}
		seen[i] = true
		n := g.Nodes[i]
		a = a.mul(n.transform())
		if n.Mesh != nil {
			draw(*n.Mesh, a)
		}
		for _, child := range n.Children {
			walk(child, a, depth+1)
		}
	}
	if len(g.Nodes) == 0 {
		for i := range g.Meshes {
			draw(i, meshIdentity)
		}
		return
	}
	if g.Scene >= 0 && g.Scene < len(g.Scenes) {
		for _, i := range g.Scenes[g.Scene].Nodes {
			walk(i, meshIdentity, 0)
		}
		return
	}
	child := map[int]bool{}
	for _, n := range g.Nodes {
		for _, c := range n.Children {
			child[c] = true
		}
	}
	for i := range g.Nodes {
		if !child[i] {
			walk(i, meshIdentity, 0)
		}
	}
}
