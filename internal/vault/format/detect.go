package format

import (
	"encoding/binary"
	"encoding/json"
	"io"
	"strings"
)

var signatures = []struct{ magic, id string }{
	{"MZ", "other"}, {"\x7fELF", "other"}, {"\xfe\xed\xfa\xce", "other"}, {"\xfe\xed\xfa\xcf", "other"}, {"\xce\xfa\xed\xfe", "other"}, {"\xcf\xfa\xed\xfe", "other"}, {"\xca\xfe\xba\xbe", "other"}, {"\xbe\xba\xfe\xca", "other"}, {"\xca\xfe\xba\xbf", "other"}, {"\xbf\xba\xfe\xca", "other"},
	{"\xff\xd8\xff", "jpeg"}, {"\x89PNG\r\n\x1a\n", "png"}, {"GIF87a", "gif"}, {"GIF89a", "gif"}, {"BM", "bmp"}, {"\x00\x00\x01\x00", "ico"}, {"\x00\x00\x02\x00", "ico"},
	{"\xff\x0a", "jxl"}, {"\x00\x00\x00\x0cJXL \r\n\x87\n", "jxl"}, {"\x00\x00\x00\x0cjP  \r\n\x87\n", "jp2"}, {"\xff\x4f\xff\x51", "jp2"},
	{"icns", "icns"}, {"v/1\x01", "exr"}, {"#?RADIANCE", "hdr"}, {"#?RGBE", "hdr"}, {"DDS ", "dds"}, {"FUJIFILMCCD-RAW", "raf"}, {"IIRO", "orf"}, {"IIRS", "orf"}, {"MMOR", "orf"}, {"IIU\x00", "rw2"},
	{"8BPS", "psd"}, {"fig-kiwi", "fig"}, {"\x00\xffK\x01", "affinity"}, {"\x06\x06\xed\xf5\xd8\x1d\x46\xe5", "indd"}, {"\xc5\xd0\xd3\xc6", "eps"},
	{"\x00\x00\x01\xba", "mpeg"}, {"\x00\x00\x01\xb3", "mpeg"}, {"FLV\x01", "flv"}, {"ID3", "mp3"}, {"RIFF", "other"},
	{"fLaC", "flac"}, {"OggS", "ogg"}, {"caff", "caf"}, {"MThd", "midi"}, {"ADIF", "aac"},
	{"\x00\x01\x00\x00", "ttf"}, {"OTTO", "otf"}, {"wOFF", "woff"}, {"wOF2", "woff2"}, {"ttcf", "ttc"},
	{"glTF", "glb"}, {"ply\n", "ply"}, {"ply\r\n", "ply"}, {"Kaydara FBX Binary", "fbx"}, {"BLENDER", "blend"},
	{"{\\rtf", "rtf"}, {"7z\xbc\xaf\x27\x1c", "7z"}, {"Rar!\x1a\x07", "rar"}, {"\x1f\x8b", "gz"},
}

func readAt(r io.ReaderAt, off int64, n int64) string {
	if n <= 0 || off < 0 {
		return ""
	}
	b := make([]byte, n)
	count, _ := r.ReadAt(b, off)
	return string(b[:count])
}

// Detect uses the name only for ambiguous containers and formats without signatures.
func Detect(r io.ReaderAt, size int64, name string) Format {
	if size <= 0 || r == nil {
		return Unknown
	}
	hint, _ := ForName(name)
	return byID[identify(r, size, readAt(r, 0, min(size, 65536)), hint)]
}

func control(b byte) bool { return b == 127 || b < 32 && !strings.ContainsRune("\t\r\n\f", rune(b)) }

func identify(r io.ReaderAt, size int64, h string, hint Format) string {
	if len(h) == 0 {
		return "other"
	}
	id := hint.ID
	has := func(s string) bool { return strings.HasPrefix(h, s) }
	if has("\xff\xfe") || has("\xfe\xff") {
		if hint.Text && hint.Browser == Yes && id != "pdf" {
			return id
		}
		return "txt"
	}
	binaryHead := false
	for i := range len(h) {
		if control(h[i]) {
			binaryHead = true
			break
		}
	}
	syncBytes := func(start, step int) bool {
		return binaryHead && len(h) > start+step && h[start] == 'G' && h[start+step] == 'G' && (len(h) <= start+2*step || h[start+2*step] == 'G')
	}
	if has("#!") {
		return "code"
	}
	if binaryHead && has("RIFF") && len(h) >= 12 {
		switch h[8:12] {
		case "WEBP":
			return "webp"
		case "WAVE":
			return "wav"
		case "AVI ":
			return "avi"
		}
	}
	if binaryHead && has("FORM") && len(h) >= 12 && (h[8:12] == "AIFF" || h[8:12] == "AIFC") {
		return "aiff"
	}
	// Uncompressed true-colour TGA and a Windows cursor can share four initial bytes.
	if id == "tga" && has("\x00\x00\x02\x00") && len(h) >= 18 && (h[16] == 16 || h[16] == 24 || h[16] == 32) {
		return id
	}
	if id == "blend" && (has("\x28\xb5\x2f\xfd") || has("\x1f\x8b")) {
		return "blend"
	}
	for _, s := range signatures {
		if !has(s.magic) {
			continue
		}
		switch s.id {
		case "hdr", "rtf", "ply":
			return s.id
		}
		if binaryHead || strings.IndexFunc(s.magic, func(r rune) bool { return r < 32 || r > 126 }) >= 0 {
			return s.id
		}
	}
	switch {
	case has("%PDF-"), has("%!PS"):
		if id == "ai" {
			return id
		}
		if has("%PDF-") {
			return "pdf"
		}
		return "eps"
	case has("PK\x03\x04"), has("PK\x05\x06"):
		return zipID(r, size, id)
	case has("II*\x00"), has("MM\x00*"), has("II+\x00"), has("MM\x00+"):
		return tiffID(r, h, hint)
	case has("\x1aE\xdf\xa3"):
		// The DocType element precedes the segment. Do not search the payload for a codec name.
		doc := h[4:]
		if i := strings.Index(doc, "\x42\x82"); i >= 0 && i+3 <= len(doc) {
			n := int(doc[i+2] & 0x7f)
			if i+3+n > len(doc) {
				return "other"
			}
			doc = doc[i+3 : i+3+n]
		}
		if strings.HasPrefix(doc, "webm") {
			if id == "weba" {
				return id
			}
			return "webm"
		}
		if strings.HasPrefix(doc, "matroska") {
			return "mkv"
		}
		return "other"
	case has("\x30\x26\xb2\x75\x8e\x66\xcf\x11"):
		if id == "wma" {
			return id
		}
		return "wmv"
	case has("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
		switch id {
		case "xls", "ppt", "doc":
			return id
		}
		return "other"
	case binaryHead && len(h) >= 12 && h[4:8] == "ftyp":
		return isoID(r, size, h)
	case binaryHead && len(h) >= 262 && h[257:262] == "ustar":
		return "tar"
	case has("MM") && len(h) >= 6 && int64(binary.LittleEndian.Uint32([]byte(h[2:6]))) == size:
		return "3ds"
	case len(h) >= 2 && h[0] == 255 && h[1]&0xf6 == 0xf0:
		return "aac"
	case len(h) >= 3 && h[0] == 255 && h[1]&0xe6 == 0xe2 && h[1]&0x18 != 8:
		return "mp3"
	case syncBytes(0, 188), syncBytes(4, 192):
		return "mts"
	case id == "stl" && len(h) >= 84 && size == 84+50*int64(binary.LittleEndian.Uint32([]byte(h[80:84]))):
		return id

	}
	controls := 0
	for i := range len(h) {
		if control(h[i]) {
			if id == "tga" && len(h) >= 18 {
				return id
			}
			controls++
			if h[i] == 0 || controls*100 > len(h) {
				return "other"
			}
		}
	}
	switch id {
	case "code", "txt", "md", "csv", "tsv", "json", "html", "mhtml", "svg", "obj", "gltf", "stl", "fbx":
		return id
	}
	s := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(h, "\ufeff")))
	switch {
	case strings.HasPrefix(s, "<svg"), strings.HasPrefix(s, "<?xml") && strings.Contains(s, "<svg"):
		return "svg"
	case strings.HasPrefix(s, "<!doctype html"), strings.HasPrefix(s, "<html"):
		return "html"
	case json.Valid([]byte(h)):
		return "json"
	}
	return "txt"
}

func isoID(r io.ReaderAt, size int64, h string) string {
	end := min(len(h), int(binary.BigEndian.Uint32([]byte(h[:4]))))
	if end < 12 {
		end = 12
	}
	fallback := "mp4"
	for i := 8; i+4 <= end; i += 4 {
		if i == 12 {
			continue
		}
		b := h[i : i+4]
		switch b {
		case "avif", "avis":
			return "avif"
		case "heic", "heix", "hevc", "mif1", "msf1":
			fallback = "heic"
		case "crx ":
			return "cr3"
		case "qt  ":
			return "mov"
		case "M4A ", "M4B ":
			if hasLosslessTrack(r, size) {
				return "alac"
			}
			return "m4a"
		default:
			if strings.HasPrefix(b, "3gp") || strings.HasPrefix(b, "3g2") {
				return "3gp"
			}
		}
	}
	return fallback
}

func tiffID(r io.ReaderAt, h string, hint Format) string {
	if len(h) >= 10 && h[8:10] == "CR" {
		return "cr2"
	}
	var order binary.ByteOrder = binary.LittleEndian
	if h[:2] == "MM" {
		order = binary.BigEndian
	}
	makeName := ""
	if len(h) >= 8 {
		off := int64(order.Uint32([]byte(h[4:8])))
		b := []byte(readAt(r, off, 2+512*12))
		if len(b) >= 2 {
			for i := 0; i < min(int(order.Uint16(b)), (len(b)-2)/12); i++ {
				entry := b[2+i*12:]
				if order.Uint16(entry) == 271 && order.Uint16(entry[2:]) == 2 {
					n := min(int64(order.Uint32(entry[4:])), 64)
					if n > 4 {
						makeName = strings.ToUpper(readAt(r, int64(order.Uint32(entry[8:])), n))
					}
				}
				if order.Uint16(entry) == 50706 {
					return "dng"
				}
			}
		}
	}
	if hint.Family == Raw && hint.ID != "dng" {
		for _, camera := range []struct{ make, id string }{{"NIKON", "nef"}, {"SONY", "arw"}, {"PENTAX", "pef"}, {"SAMSUNG", "srw"}, {"OLYMPUS", "orf"}, {"PANASONIC", "rw2"}, {"CANON", "cr2"}} {
			if strings.HasPrefix(makeName, camera.make) {
				return camera.id
			}
		}
	}
	if hint.Family == Raw && hint.ID != "raf" && hint.ID != "cr3" {
		return hint.ID
	}
	return "tiff"
}

// ShowsOriginal reports whether every browser can use the original at this size.
func ShowsOriginal(f Format, width, height int) bool {
	return f.Browser == Yes && !(f.Kind == "image" && height > 0 && int64(width) > 50000000/int64(height))
}

// Walk only the sample-description path. A title or a payload can also contain "alac".
func hasLosslessTrack(r io.ReaderAt, size int64) bool {
	budget := 512
	path := []string{"moov", "trak", "mdia", "minf", "stbl", "stsd", "alac"}
	var walk func(int64, int64, int) bool
	walk = func(off, end int64, depth int) bool {
		for end-off >= 8 && budget > 0 {
			budget--
			header := []byte(readAt(r, off, 8))
			if len(header) != 8 {
				return false
			}
			length := int64(binary.BigEndian.Uint32(header))
			start := off + 8
			if length == 1 {
				large := []byte(readAt(r, start, 8))
				if len(large) != 8 {
					return false
				}
				length = int64(binary.BigEndian.Uint64(large))
				start += 8
			} else if length == 0 {
				length = end - off
			}
			if length < start-off || length > end-off {
				return false
			}
			if string(header[4:]) == path[depth] {
				if depth == len(path)-1 {
					return true
				}
				if path[depth] == "stsd" {
					start += 8
				}
				if walk(start, off+length, depth+1) {
					return true
				}
			}
			off += length
		}
		return false
	}
	return walk(0, size, 0)
}
