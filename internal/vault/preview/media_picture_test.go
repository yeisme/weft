package preview

import (
	"bytes"
	"context"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/vault/format"
	"golang.org/x/image/bmp"
	"golang.org/x/image/tiff"
)

func mediaJoin(parts ...[]byte) []byte { return bytes.Join(parts, nil) }

func mediaZero(n int) []byte { return make([]byte, n) }

func mediaU16(n int) []byte { return mediaBE.AppendUint16(nil, uint16(n)) }

func mediaU32(n int) []byte { return mediaBE.AppendUint32(nil, uint32(n)) }

func mediaU64(n uint64) []byte { return mediaBE.AppendUint64(nil, n) }

func mediaL32(n int) []byte { return mediaLE.AppendUint32(nil, uint32(n)) }

func mediaBox(tag string, parts ...[]byte) []byte {
	data := mediaJoin(parts...)
	return mediaJoin(mediaU32(len(data)+8), []byte(tag), data)
}

func mediaFixture(t *testing.T, id string, data []byte) Source {
	t.Helper()
	f, ok := format.ByID(id)
	if !ok {
		t.Fatal(id)
	}
	path := filepath.Join(t.TempDir(), "object")
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	return Source{Format: f, Path: path, Size: int64(len(data))}
}

func mediaMake(t *testing.T, m *Maker, s Source) Result {
	t.Helper()
	o, err := m.Make(context.Background(), s)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func mediaCheck(t *testing.T, id string, b []byte, badAt int) Result {
	t.Helper()
	m := New(Options{NoTools: true})
	// Exercise the parsers directly as well, so the last-resort recovery in Make cannot hide a panic.
	hostile := bytes.Clone(b)
	for i := badAt; i < min(len(b), badAt+4); i++ {
		hostile[i] = 255
	}
	for _, broken := range [][]byte{b[:min(5, len(b))], hostile} {
		src := mediaFixture(t, id, broken)
		var o Result
		for _, step := range mediaPlans[id] {
			if err := step(t.Context(), m, src, &o); err != nil {
				t.Fatal(err)
			}
			if o.Image != nil {
				break
			}
		}
		if o.Image != nil || len(o.Files) > 0 {
			t.Fatalf("%s accepted broken input at %d: %+v", id, badAt, o)
		}
	}
	return mediaMake(t, m, mediaFixture(t, id, b))
}

func mediaEncoded(t *testing.T, kind string, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	im := image.NewNRGBA(image.Rect(0, 0, w, h))
	im.Set(0, 0, color.White)
	var err error
	switch kind {
	case "jpeg":
		err = jpeg.Encode(&buf, im, nil)
	case "png":
		err = png.Encode(&buf, im)
	case "bmp":
		err = bmp.Encode(&buf, im)
	case "tiff":
		err = tiff.Encode(&buf, im, nil)
	case "gif":
		p := image.NewPaletted(im.Bounds(), color.Palette{color.Black, color.White})
		err = gif.EncodeAll(&buf, &gif.GIF{Image: []*image.Paletted{p, p}, Delay: []int{1, 2}})
	default:
		t.Fatal(kind)
	}
	if err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestMediaPictures(t *testing.T) {
	for id, off := range map[string]int{"bmp": 18, "tiff": 4} {
		o := mediaCheck(t, id, mediaEncoded(t, id, 3000, 3), off)
		if o.By != "native" || o.Width != 3000 || o.Image.Bounds().Dx() != DisplayMax {
			t.Fatal(id, o)
		}
	}
	for _, depth := range []int{24, 32} {
		for _, kind := range []byte{2, 10} {
			b := mediaZero(18)
			b[2], b[12], b[14], b[16] = kind, 2, 1, byte(depth)
			pixel := []byte{21, 54, 72, 99}[:depth/8]
			if kind == 10 {
				b = append(b, 129)
			} else {
				b = append(b, pixel...)
			}
			b = append(b, pixel...)
			o := mediaCheck(t, "tga", b, 12)
			if o.Image == nil || o.Width != 2 {
				t.Fatal(o)
			}
			c := color.NRGBAModel.Convert(o.Image.At(1, 0)).(color.NRGBA)
			if c.R != 72 || c.B != 21 || depth == 32 && c.A != 99 {
				t.Fatal(c)
			}
			if bad := mediaMake(t, New(Options{NoTools: true, MaxPixels: 1}), mediaFixture(t, "tga", b)); bad.Note != NoteTooLarge {
				t.Fatal(bad)
			}
		}
	}
	small, big := mediaEncoded(t, "png", 1, 1), mediaEncoded(t, "png", 3, 2)
	icns := mediaJoin([]byte("icns"), mediaU32(24+len(small)+len(big)), []byte("ic07"), mediaU32(len(small)+8), small, []byte("ic08"), mediaU32(len(big)+8), big)
	if o := mediaCheck(t, "icns", icns, 4); o.Width != 3 || o.Image == nil {
		t.Fatal(o)
	}
	dib := mediaJoin(mediaL32(40), mediaL32(2), mediaL32(2), []byte{1, 0, 32, 0}, mediaZero(24), []byte{0, 0, 255, 100, 0, 255, 0, 255}, mediaZero(4))
	for i, entry := range [][]byte{dib, big} {
		ico := mediaJoin([]byte{0, 0, 1, 0, 2, 0}, mediaZero(8), mediaL32(len(small)), mediaL32(38), mediaZero(8), mediaL32(len(entry)), mediaL32(38+len(small)), small, entry)
		if o := mediaCheck(t, "ico", ico, 2); o.Width != 2+i || o.By != "embedded" {
			t.Fatal(o)
		}
	}
}

func TestMediaArt(t *testing.T) {
	data := mediaEncoded(t, "png", 3, 2)
	for id, path := range map[string]string{"sketch": "previews/preview.png", "fig": "thumbnail.png", "procreate": "QuickLook/Thumbnail.png", "kra": "mergedimage.png", "xd": "preview.png"} {
		file := writeZip(t, map[string][]byte{path: data})
		b, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		o := mediaCheck(t, id, b, len(b)-6)
		if o.Width != 3 || o.By != "embedded" {
			t.Fatal(id, o)
		}
	}
	b := mediaJoin(mediaEncoded(t, "png", 2, 2), data, []byte(mediaPNG))
	o := mediaMake(t, New(Options{NoTools: true}), mediaFixture(t, "affinity", b))
	if o.Width != 3 {
		t.Fatal(o)
	}
	mediaCheck(t, "affinity", data, 16)
}

func TestMediaOrientations(t *testing.T) {
	src := image.NewGray(image.Rect(0, 0, 3, 2))
	copy(src.Pix, "abcdef")
	for i, want := range []string{"abcdef", "cbafed", "fedcba", "defabc", "adbecf", "daebfc", "fcebda", "cfbead"} {
		var o Result
		mediaDraw(&o, src, "native", i+1)
		var got []byte
		for y := range o.Image.Bounds().Dy() {
			for x := range o.Image.Bounds().Dx() {
				r, _, _, _ := o.Image.At(x, y).RGBA()
				got = append(got, byte(r>>8))
			}
		}
		if string(got) != want {
			t.Errorf("%d: %q", i+1, got)
		}
	}
}

type mediaTag struct {
	id, kind int
	data     []byte
}

func mediaIFD(base int, tags ...mediaTag) []byte {
	head := mediaU16(len(tags))
	var tail []byte
	for _, tag := range tags {
		unit := map[int]int{2: 1, 3: 2, 4: 4, 5: 8, 7: 1}[tag.kind]
		head = mediaJoin(head, mediaU16(tag.id), mediaU16(tag.kind), mediaU32(len(tag.data)/unit))
		if len(tag.data) > 4 {
			head = append(head, mediaU32(base+6+12*len(tags)+len(tail))...)
			tail = append(tail, tag.data...)
		} else {
			head = append(head, append(bytes.Clone(tag.data), mediaZero(4-len(tag.data))...)...)
		}
	}
	return mediaJoin(head, mediaZero(4), tail)
}

func mediaTIFF(tags ...mediaTag) []byte {
	return mediaJoin([]byte("MM\x00*"), mediaU32(8), mediaIFD(8, tags...))
}

func mediaExifFixture() []byte {
	return mediaTIFF(mediaTag{0x112, 3, mediaU16(6)}, mediaTag{0x10f, 2, []byte("Canon\x00")}, mediaTag{0x110, 2, []byte("Canon R\x00")}, mediaTag{0x8827, 3, mediaU16(500)}, mediaTag{0x829a, 5, mediaU64(1<<32 | 250)}, mediaTag{0x829d, 5, mediaU64(28<<32 | 10)}, mediaTag{0x920a, 5, mediaU64(50<<32 | 1)}, mediaTag{0xa434, 2, []byte("Prime")}, mediaTag{0x9003, 2, []byte("2024:01:02 03:04:05")}, mediaTag{0x8825, 4, mediaU32(8)})
}

func mediaChunk(name string, data []byte) []byte {
	payload := append([]byte(name), data...)
	return mediaJoin(mediaU32(len(data)), payload, mediaU32(int(crc32.ChecksumIEEE(payload))))
}

func mediaRIFF(tag string, data ...[]byte) []byte {
	b := mediaJoin(data...)
	return mediaJoin([]byte(tag), mediaL32(len(b)), b, mediaZero(len(b)%2))
}

func TestMediaPhotoFacts(t *testing.T) {
	ex := mediaExifFixture()
	jpg := mediaEncoded(t, "jpeg", 3, 2)
	jpg = mediaJoin(jpg[:2], []byte{255, 225}, mediaU16(len(ex)+8), []byte("Exif\x00\x00"), ex, jpg[2:])
	pngData := mediaEncoded(t, "png", 3, 2)
	pngData = mediaJoin(pngData[:33], mediaChunk("eXIf", ex), mediaChunk("acTL", mediaU64(2<<32)), pngData[33:])
	frame := mediaRIFF("ANMF", mediaZero(16))
	webp := mediaRIFF("RIFF", []byte("WEBP"), mediaRIFF("VP8X", []byte{10, 0, 0, 0, 2, 0, 0, 1, 0, 0}), frame, frame, mediaRIFF("EXIF", ex))
	item := mediaJoin(mediaZero(4), ex)
	heif := mediaBox("meta", mediaZero(4), mediaBox("iinf", mediaZero(4), mediaU16(1), mediaBox("infe", []byte{2, 0, 0, 0, 0, 1, 0, 0}, []byte("Exif"))), mediaBox("iloc", []byte{1, 0, 0, 0, 0x44, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1}, mediaZero(4), mediaU32(len(item))), mediaBox("idat", item), mediaBox("iprp", mediaBox("ipco", mediaBox("ispe", mediaZero(4), mediaU32(3), mediaU32(2)))))
	for id, b := range map[string][]byte{"jpeg": jpg, "png": pngData, "webp": webp, "heic": heif, "avif": heif} {
		o := mediaCheck(t, id, b, map[string]int{"jpeg": 4, "png": 33, "webp": 16}[id])
		f := o.Facts
		if o.Width != 2 || o.Height != 3 || f.Camera != "Canon R" || f.ISO != 500 || f.Lens != "Prime" || f.FocalMM != 50 || f.Shutter != "1/250" || f.Aperture != 2.8 || f.TakenAt != "2024:01:02 03:04:05" {
			t.Errorf("%s: %+v", id, o)
		}
		if (id == "png" || id == "webp") && f.Frames != 2 {
			t.Error(id, f)
		}
	}
	if o := mediaCheck(t, "gif", mediaEncoded(t, "gif", 3, 2), 10); o.Facts.Frames != 2 {
		t.Fatal(o)
	}
}

func TestMediaRaw(t *testing.T) {
	jpg := mediaEncoded(t, "jpeg", 5, 3)
	tags := []mediaTag{{0x100, 4, mediaU32(6000)}, {0x101, 4, mediaU32(4000)}, {0x112, 3, mediaU16(6)}}
	sub := mediaIFD(68, mediaTag{0x201, 4, mediaU32(98)}, mediaTag{0x202, 4, mediaU32(len(jpg))})
	raw := mediaJoin(mediaTIFF(append(tags, mediaTag{0x14a, 4, mediaU32(68)})...), mediaZero(6), sub, jpg)
	for _, id := range strings.Fields("dng cr2 nef arw pef srw") {
		o := mediaCheck(t, id, raw, 4)
		if o.Width != 4000 || o.Height != 6000 || o.By != "embedded" || o.Image.Bounds().Dx() != 3 {
			t.Fatal(id, o)
		}
		cycle := bytes.Clone(raw)
		binary.BigEndian.PutUint32(cycle[54:], 8)
		if got := mediaMake(t, New(Options{NoTools: true}), mediaFixture(t, id, cycle)); got.Image != nil {
			t.Fatal(got)
		}
	}
	rw := mediaTIFF(mediaTag{0x2e, 7, jpg})
	note := mediaJoin([]byte("OLYMPUS\x00MM\x00\x03"), mediaIFD(12, mediaTag{0x2020, 4, mediaU32(30)}), mediaIFD(30, mediaTag{0x103, 4, mediaU32(60)}, mediaTag{0x104, 4, mediaU32(len(jpg))}), jpg)
	orf := mediaTIFF(mediaTag{0x927c, 7, note})
	raf := mediaJoin([]byte("FUJIFILMCCD-RAW "), mediaZero(68), mediaU32(112), mediaU32(len(jpg)), mediaU32(100), mediaU32(12), mediaU32(1), mediaU16(256), mediaU16(4), mediaU16(4000), mediaU16(6000), jpg)
	cr3 := mediaBox("uuid", mediaZero(20), mediaBox("PRVW", mediaZero(16), jpg))
	for id, b := range map[string][]byte{"rw2": rw, "orf": orf, "raf": raf, "cr3": cr3} {
		o := mediaCheck(t, id, b, map[string]int{"raf": 84, "orf": 4, "rw2": 4}[id])
		if o.By != "embedded" || o.Image.Bounds().Dx() != 5 || id == "raf" && o.Width != 6000 {
			t.Fatal(id, o)
		}
	}
}

func TestMediaPSD(t *testing.T) {
	record := func(name string, group bool) []byte {
		extra := mediaJoin(mediaZero(8), []byte{3, 'o', 'l', 'd'})
		if name != "" {
			extra = mediaJoin(extra, []byte("8BIMluni"), mediaU32(6), mediaU32(1), mediaU16(int([]rune(name)[0])))
		}
		if group {
			extra = mediaJoin(extra, []byte("8BIMlsct"), mediaU32(4), mediaU32(1))
		}
		return mediaJoin(mediaZero(30), mediaU32(len(extra)), extra)
	}
	info := mediaJoin(mediaU16(3), record("", false), record("层", false), record("组", true))
	for _, version := range []int{1, 2} {
		size := func(n int) []byte {
			if version == 1 {
				return mediaU32(n)
			}
			return mediaU64(uint64(n))
		}
		for _, mode := range []int{1, 3, 4} {
			for _, depth := range []int{8, 16} {
				for _, rle := range []int{0, 1} {
					channels := 4
					if mode == 1 {
						channels = 1
					}
					layer := mediaJoin(size(len(info)), info)
					header := mediaJoin([]byte("8BPS"), mediaU16(version), mediaZero(6), mediaU16(channels), mediaU32(1), mediaU32(2), mediaU16(depth), mediaU16(mode), mediaZero(8), size(len(layer)), layer)
					var table, data []byte
					for c := range channels {
						line := bytes.Repeat([]byte{byte(100 + c)}, depth/4)
						if rle == 1 {
							line = []byte{byte(257 - len(line)), line[0]}
							table = append(table, mediaU32(2)[4-2*version:]...)
						}
						data = append(data, line...)
					}
					b := mediaJoin(header, mediaU16(rle), table, data)
					o := mediaCheck(t, "psd", b, 14)
					if o.By != "native" || !slices.Equal(o.Facts.Layers, []string{"层", "old"}) {
						t.Fatal(version, mode, depth, rle, o)
					}
				}
			}
		}
	}
	thumb := mediaEncoded(t, "jpeg", 2, 1)
	resource := mediaJoin([]byte("8BIM"), mediaU16(1036), mediaZero(2), mediaU32(len(thumb)+28), mediaU32(1), mediaZero(16), mediaU32(len(thumb)), mediaZero(4), thumb, mediaZero(len(thumb)%2))
	b := mediaJoin([]byte("8BPS"), mediaU16(1), mediaZero(6), mediaU16(3), mediaU32(60), mediaU32(70), mediaU16(8), mediaU16(3), mediaZero(4), mediaU32(len(resource)), resource, mediaZero(4))
	if o := mediaMake(t, New(Options{NoTools: true}), mediaFixture(t, "psd", b)); o.By != "embedded" || o.Width != 70 {
		t.Fatal(o)
	}
}

func TestMediaToolPictureHeaders(t *testing.T) {
	for id, tc := range map[string]struct {
		b   []byte
		off int
	}{
		"dds": {mediaJoin([]byte("DDS "), mediaZero(8), mediaL32(8), mediaL32(16)), 12},
		"jp2": {mediaBox("jp2h", mediaBox("ihdr", mediaU32(8), mediaU32(16))), 0},
		"exr": {mediaJoin(mediaL32(20000630), mediaZero(4), []byte("displayWindow\x00box2i\x00"), mediaL32(16), mediaZero(8), mediaL32(15), mediaL32(7)), 32},
		"hdr": {[]byte("#?RADIANCE\n\n-Y 8 +X 16\n"), 15},
		"jxl": {mediaBox("jxlc", []byte{255, 10}, mediaLE.AppendUint64(nil, 1|7<<6)), 0},
	} {
		o := mediaCheck(t, id, tc.b, tc.off)
		if o.Width != 16 || o.Height != 8 || o.Note != NoteNeedsTool {
			t.Errorf("%s: %+v", id, o)
		}
	}
}

func TestMediaNegativeLargerPreviewDamaged(t *testing.T) {
	jpg := mediaEncoded(t, "jpeg", 6, 2)
	broken := mediaEncoded(t, "jpeg", 12, 8)
	broken = broken[:len(broken)-4]
	raw := mediaTIFF(mediaTag{0x2e, 7, jpg}, mediaTag{0x201, 4, mediaU32(50 + len(jpg))}, mediaTag{0x202, 4, mediaU32(len(broken))})
	raw = append(raw, broken...)
	o := mediaMake(t, New(Options{NoTools: true}), mediaFixture(t, "dng", raw))
	if o.Image == nil || o.Image.Bounds().Dx() != 6 {
		t.Fatal(o)
	}
}

func TestPhotoReplacements(t *testing.T) {
	original := mediaEncoded(t, "png", 3, 2)
	for i, corner := range []image.Point{{2, 0}, {2, 1}, {0, 1}, {0, 0}, {1, 0}, {1, 2}, {0, 2}} {
		ex := mediaTIFF(mediaTag{0x112, 3, mediaU16(i + 2)})
		data := mediaJoin(original[:33], mediaChunk("eXIf", ex), original[33:])
		out := mediaMake(t, New(Options{NoTools: true}), mediaFixture(t, "png", data))
		if out.Image == nil || out.Image.Bounds() != image.Rect(0, 0, out.Width, out.Height) {
			t.Fatal(i+2, out)
		}
		if _, _, _, a := out.Image.At(corner.X, corner.Y).RGBA(); a != 65535 {
			t.Error(i+2, corner)
		}
	}
}

func TestMediaCameraOddities(t *testing.T) {
	shot := func(tags ...mediaTag) Result {
		tags = append(tags, mediaTag{0x2e, 7, mediaEncoded(t, "jpeg", 6, 4)})
		return mediaMake(t, New(Options{NoTools: true}), mediaFixture(t, "srw", mediaTIFF(tags...)))
	}
	o := shot(mediaTag{0x10f, 2, []byte("SAMSUNG\x00\x0c\xce\xb0\x07")}, mediaTag{0x110, 2, []byte("NX500\x00J")}, mediaTag{0x829a, 5, mediaU64(1431<<32 | 1000000)})
	if o.Facts.Camera != "SAMSUNG NX500" || o.Facts.Shutter != "1/699" {
		t.Errorf("%q %q", o.Facts.Camera, o.Facts.Shutter)
	}
	if o = shot(mediaTag{0x829a, 5, mediaU64(10<<32 | 13)}); o.Facts.Shutter != "0.8 s" {
		t.Error(o.Facts.Shutter)
	}
	// A slanted sensor: the picture says what the photo looks like.
	if o = shot(mediaTag{0x100, 4, mediaU32(1472)}, mediaTag{0x101, 4, mediaU32(2160)}); o.Width != 6 || o.Height != 4 {
		t.Error(o.Width, o.Height)
	}
	// Half a photo is not handed to the system decoder, which would fill the rest with black.
	cut := mediaJoin(mediaBox("ftyp", []byte("heic")), mediaU32(1000), []byte("mdat"), mediaZero(20))
	m := New(Options{Look: func(name string) (string, error) { t.Error("asked for", name); return "", errNoTool }})
	if o := mediaMake(t, m, mediaFixture(t, "heic", cut)); o.Note != NoteDamaged {
		t.Error(o.Note)
	}
}
