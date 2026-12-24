package preview

import (
	"bytes"
	"compress/zlib"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"

	"golang.org/x/image/font/gofont/goregular"
	"golang.org/x/image/vector"
)

func docTestWOFF() []byte {
	d := goregular.TTF
	n := fontU16(d[4:])
	out := make([]byte, 44+20*n)
	copy(out, "wOFF")
	copy(out[4:], d[:4])
	copy(out[12:], d[4:6])
	for i := range n {
		src := d[12+i*16:]
		dst := out[44+i*20:]
		pos, size := fontU32(src[8:]), fontU32(src[12:])
		part := d[pos : pos+size]
		var z bytes.Buffer
		w := zlib.NewWriter(&z)
		w.Write(part)
		w.Close()
		if z.Len() < size {
			part = z.Bytes()
		}
		copy(dst, src[:4])
		binary.BigEndian.PutUint32(dst[4:], uint32(len(out)))
		binary.BigEndian.PutUint32(dst[8:], uint32(len(part)))
		copy(dst[12:], src[12:16])
		copy(dst[16:], src[4:8])
		out = append(out, part...)
		for len(out)%4 != 0 {
			out = append(out, 0)
		}
	}
	binary.BigEndian.PutUint32(out[8:], uint32(len(out)))
	binary.BigEndian.PutUint32(out[16:], uint32(len(d)))
	return out
}
func docTestTTC() []byte {
	d := append([]byte("ttcf\x00\x01\x00\x00\x00\x00\x00\x02\x00\x00\x00\x14\x00\x00\x00\x14"), goregular.TTF...)
	for i := range fontU16(d[24:]) {
		entry := d[40+i*16:]
		binary.BigEndian.PutUint32(entry, uint32(fontU32(entry)+20))
	}
	return d
}
func docTestCFF(t *testing.T) []byte {
	fn := runtime.FuncForPC(reflect.ValueOf(vector.NewRasterizer).Pointer())
	file, _ := fn.FileLine(fn.Entry())
	data, e := os.ReadFile(filepath.Join(filepath.Dir(file), "../font/testdata/CFFTest.otf"))
	if e != nil {
		t.Fatal(e)
	}
	return data
}
func TestDocumentFonts(t *testing.T) {
	for id, d := range map[string][]byte{"ttf": goregular.TTF, "woff": docTestWOFF(), "ttc": docTestTTC(), "otf": docTestCFF(t)} {
		out := testDoc(t, id, d)
		if out.By != "glyphs" || out.Image.Bounds().Dx() != 1200 || out.Image.Bounds().Dy() != 800 || out.Facts.Glyphs == 0 || id != "otf" && out.Facts.FontFamily != "Go" || id == "ttc" && out.Facts.Faces != 2 {
			t.Errorf("%s %+v", id, out)
			continue
		}
		ink := 0
		for y := 0; y < 800; y += 3 {
			for x := 0; x < 1200; x += 3 {
				r, _, _, _ := out.Image.At(x, y).RGBA()
				if r < 10000 {
					ink++
				}
			}
		}
		if ink < 100 {
			t.Error(id, ink)
		}
	}
}
func docTestShape() []byte {
	var b strings.Builder
	const n = 32
	for j := 0; j <= 16; j++ {
		angle := float64(j) * math.Pi / 16
		for i := range n {
			t := float64(i) * 2 * math.Pi / n
			r := math.Sin(angle) * (1 + .14*math.Cos(t*3)*math.Sin(angle))
			fmt.Fprintf(&b, "v %f %f %f\n", r*math.Cos(t), math.Cos(angle), r*math.Sin(t))
		}
	}
	for j := range 16 {
		for i := range n {
			a, c := 1+j*n+i, 1+j*n+(i+1)%n
			fmt.Fprintf(&b, "f %d %d %d %d\n", a, c, c+n, a+n)
		}
	}
	return []byte(b.String())
}
func TestDocumentLighting(t *testing.T) {
	o := testDoc(t, "obj", docTestShape())
	if o.By != "mesh" || o.Facts.Triangles != 1024 || o.Facts.Vertices != 544 || o.Image.Bounds().Dx() != 1200 || o.Image.Bounds().Dy() != 900 {
		t.Fatal(o.Note, o.Facts)
	}
	left, right, top, bottom := 1200, 0, 900, 0
	var light, count [2]int64
	shadow := 0
	for y := range 900 {
		for x := range 1200 {
			r, _, _, a := o.Image.At(x, y).RGBA()
			if a == 65535 {
				left = min(left, x)
				right = max(right, x)
				top = min(top, y)
				bottom = max(bottom, y)
				count[x/600]++
				light[x/600] += int64(r)
			} else if a > 2000 && y > bottom {
				shadow++
			}
		}
	}
	// The axis is in the middle, so a shape that is heavier on one side may lean that way. It stands low in the picture.
	if absDoc(left+right-1200) > 100 || bottom < 700 || bottom > 860 || top < 60 || bottom-top < 540 || light[0]/count[0] <= light[1]/count[1] || shadow < 500 {
		t.Fatal(left, right, top, bottom, light, count, shadow)
	}
	turn, e := png.Decode(bytes.NewReader(o.Files[FileTurntable]))
	if e != nil || turn.Bounds().Dx() != 400*TurnCols || turn.Bounds().Dy() != 300*TurnFrames/TurnCols {
		t.Fatal(e)
	}
	seen := map[string]bool{}
	for frame := range TurnFrames {
		var pixels []byte
		for y := 0; y < 300; y += 10 {
			for x := 0; x < 400; x += 10 {
				r, _, _, _ := turn.At(frame%TurnCols*400+x, frame/TurnCols*300+y).RGBA()
				pixels = append(pixels, byte(r>>8))
			}
		}
		seen[string(pixels)] = true
	}
	if len(seen) != TurnFrames {
		t.Fatal(len(seen))
	}
	// The first view covers the same ground as the cover, so that one can take the other's place.
	apart := 0
	for y := 0; y < 300; y += 6 {
		for x := 0; x < 400; x += 6 {
			_, _, _, cover := o.Image.At(3*x+1, 3*y+1).RGBA()
			_, _, _, view := turn.At(x, y).RGBA()
			if cover == 65535 && view < 0x8000 || cover == 0 && view > 0x2000 {
				apart++
			}
		}
	}
	if apart > 25 {
		t.Fatal("the first view and the cover differ at", apart, "points")
	}
}
func absDoc(n int) int { return max(n, -n) }
func docTestGeometry(order binary.ByteOrder) []byte {
	var b bytes.Buffer
	binary.Write(&b, order, []float32{0, 0, 0, 1, 0, 0, 0, 1, 0})
	return b.Bytes()
}
func docTestGLTF(binaryFile bool, off int) []byte {
	buf := append(docTestGeometry(binary.LittleEndian), 0, 1, 2, 0)
	uri := ""
	if !binaryFile {
		uri = `,"uri":"data:application/octet-stream;base64,` + base64.StdEncoding.EncodeToString(buf) + `"`
	}
	s := fmt.Sprintf(`{"asset":{"version":"2.0"},"buffers":[{"byteLength":40%s}],"bufferViews":[{"buffer":0,"byteLength":36},{"buffer":0,"byteOffset":36,"byteLength":3}],"accessors":[{"componentType":5126,"count":3,"type":"VEC3","bufferView":0,"byteOffset":%d},{"componentType":5121,"count":3,"type":"SCALAR","bufferView":1}],"nodes":[{"children":[1],"translation":[2,0,0]},{"mesh":0,"scale":[2,1,1]}],"meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1,"material":0}]}],"materials":[{"pbrMetallicRoughness":{"baseColorFactor":[1,0,0,1]}}],"animations":[{}]}`, uri, off)
	if !binaryFile {
		return []byte(s)
	}
	for len(s)%4 != 0 {
		s += " "
	}
	var b bytes.Buffer
	binary.Write(&b, binary.LittleEndian, []uint32{0x46546c67, 2, uint32(28 + len(s) + len(buf)), uint32(len(s)), 0x4e4f534a})
	b.WriteString(s)
	binary.Write(&b, binary.LittleEndian, []uint32{uint32(len(buf)), 0x004e4942})
	b.Write(buf)
	return b.Bytes()
}
func TestDocumentMeshes(t *testing.T) {
	stl := make([]byte, 134)
	stl[80] = 1
	copy(stl[96:], docTestGeometry(binary.LittleEndian))
	cases := map[string][]byte{"obj": []byte("v 0 0 0\nv 1 0 0\nv 0 1 0\nf -3 -2 -1"), "stl": stl, "stl/text": []byte("solid\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendsolid"), "glb": docTestGLTF(true, 0), "gltf": docTestGLTF(false, 0)}
	for format, order := range map[string]binary.ByteOrder{"ascii": nil, "binary_big_endian": binary.BigEndian, "binary_little_endian": binary.LittleEndian} {
		d := []byte("ply\nformat " + format + " 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n")
		if order == nil {
			d = append(d, "0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n"...)
		} else {
			d = append(d, docTestGeometry(order)...)
			d = append(d, 3)
			for i := range 3 {
				d = order.(binary.AppendByteOrder).AppendUint32(d, uint32(i))
			}
		}
		cases["ply/"+format] = d
	}
	for name, d := range cases {
		id, _, _ := strings.Cut(name, "/")
		out := testDoc(t, id, d)
		if out.By != "mesh" || out.Facts.Vertices != 3 || out.Facts.Triangles != 1 {
			t.Fatal(name, out.Note, out.Facts)
		}
		if strings.HasPrefix(id, "gl") {
			if out.Facts.Materials != 1 || out.Facts.Animations != 1 {
				t.Fatal(out.Facts)
			}
			var m docMesh
			m.facts = &out.Facts
			m.gltf(t.Context(), d)
			if m.faces[0].b.x != 4 || m.faces[0].rgb != [3]byte{255, 0, 0} {
				t.Fatal(m.faces)
			}
		}
	}
	d := make([]byte, 48)
	copy(d, "BLENDER-v300TEST")
	d[16] = 12
	d[36] = 1
	d[40] = 1
	d[44] = 255
	d[47] = 255
	if o := testDoc(t, "blend", d); o.By != "embedded" {
		t.Fatal(o)
	}
}

// A long box keeps its height through the whole turn, whichever side it shows.
func TestDocumentTurnKeepsItsScale(t *testing.T) {
	var b strings.Builder
	for i := range 8 {
		fmt.Fprintf(&b, "v %d %d %d\n", (i&1)*6, i>>1&1, i>>2)
	}
	for _, c := range [][4]int{{1, 2, 4, 3}, {5, 6, 8, 7}, {1, 2, 6, 5}, {3, 4, 8, 7}, {1, 3, 7, 5}, {2, 4, 8, 6}} {
		fmt.Fprintf(&b, "f %d %d %d %d\n", c[0], c[1], c[2], c[3])
	}
	o := testDoc(t, "obj", []byte(b.String()))
	turn, e := png.Decode(bytes.NewReader(o.Files[FileTurntable]))
	if e != nil {
		t.Fatal(e)
	}
	low, high := 300, 0
	for frame := range TurnFrames {
		n := 0
		for y := range 300 {
			if _, _, _, a := turn.At(frame%TurnCols*400+200, frame/TurnCols*300+y).RGBA(); a == 65535 {
				n++
			}
		}
		low, high = min(low, n), max(high, n)
	}
	if low < 10 || high > 3*low {
		t.Fatalf("between %d and %d pixels tall", low, high)
	}
}

// Printed and scanned models have z pointing up: a tall box must stand.
func TestDocumentModelsStandUp(t *testing.T) {
	var points, faces, ply strings.Builder
	for i := range 8 {
		fmt.Fprintf(&points, "%d %d %d 200 20 20\n", i&1, i>>1&1, (i>>2)*4)
	}
	corners := [][4]int{{0, 1, 3, 2}, {4, 5, 7, 6}, {0, 1, 5, 4}, {2, 3, 7, 6}, {0, 2, 6, 4}, {1, 3, 7, 5}}
	for _, c := range corners {
		fmt.Fprintf(&faces, "4 %d %d %d %d\n", c[0], c[1], c[2], c[3])
	}
	head := "ply\nformat ascii 1.0\nelement vertex 8\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\n"
	ply.WriteString(head + "element face 6\nproperty list uchar int vertex_indices\nend_header\n" + points.String() + faces.String())
	o := testDoc(t, "ply", []byte(ply.String()))
	if o.By != "mesh" || o.Facts.Triangles != 12 {
		t.Fatal(o.Note, o.Facts)
	}
	left, right, top, bottom, red := 1200, 0, 900, 0, 0
	for y := range 900 {
		for x := range 1200 {
			r, g, _, a := o.Image.At(x, y).RGBA()
			if a == 65535 {
				left, right, top, bottom = min(left, x), max(right, x), min(top, y), max(bottom, y)
				if r > 3*g {
					red++
				}
			}
		}
	}
	if bottom-top < 2*(right-left) || red < 10000 {
		t.Fatalf("%d wide, %d tall, %d red", right-left, bottom-top, red)
	}
	if o = testDoc(t, "ply", []byte(head+"end_header\n"+points.String())); o.Note != NoteUnsupported || o.Facts.Vertices != 8 {
		t.Fatal("points without a surface", o.Note, o.Facts)
	}
}

func TestDocumentVariableFont(t *testing.T) {
	d := bytes.Clone(goregular.TTF)
	be := binary.BigEndian
	for i := range fontU16(d[4:]) {
		entry := d[12+16*i:]
		if string(entry[:4]) != "post" {
			continue
		}
		copy(entry, "fvar")
		be.PutUint32(entry[8:], uint32(len(d)))
		be.PutUint32(entry[12:], 36)
		axis := make([]byte, 36)
		be.PutUint16(axis[0:], 1)
		be.PutUint16(axis[4:], 16)
		be.PutUint16(axis[8:], 1)
		be.PutUint16(axis[10:], 20)
		copy(axis[16:], "wght")
		be.PutUint32(axis[20:], 100<<16)
		be.PutUint32(axis[24:], 400<<16)
		be.PutUint32(axis[28:], 900<<16)
		d = append(d, axis...)
		break
	}
	out := testDoc(t, "ttf", d)
	if len(out.Facts.Axes) != 1 {
		t.Fatal(out.Facts)
	}
	a := out.Facts.Axes[0]
	if a.Tag != "wght" || a.Min != 100 || a.Default != 400 || a.Max != 900 {
		t.Fatal(a)
	}
}

func TestBlendWithoutCover(t *testing.T) {
	if out := testDoc(t, "blend", []byte("BLENDER-v300")); out.Note != NoteUnsupported {
		t.Fatal(out.Note)
	}
}
