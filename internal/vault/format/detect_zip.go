package format

import (
	"compress/flate"
	"encoding/binary"
	"io"
	"strings"
)

var le = binary.LittleEndian

// Read a prefix of the central directory directly. zip.NewReader allocates
// metadata for every entry before the caller can enforce an entry budget.
func zipID(r io.ReaderAt, size int64, hint string) string {
	tail := readAt(r, max(0, size-65557), min(size, 65557))
	i := strings.LastIndex(tail, "PK\x05\x06")
	if i < 0 || i+22 > len(tail) {
		return "zip"
	}
	off := int64(le.Uint32([]byte(tail[i+16:])))
	if off == 0xffffffff && i >= 20 {
		pos := int64(le.Uint64([]byte(tail[i-12:])))
		z := []byte(readAt(r, pos, 56))
		if len(z) != 56 || string(z[:4]) != "PK\x06\x06" {
			return "zip"
		}
		off = int64(le.Uint64(z[48:]))
	}
	seen := map[string]bool{}
	for n := 0; n < 384 && off >= 0 && off < size; n++ {
		c := []byte(readAt(r, off, 46))
		if len(c) != 46 || string(c[:4]) != "PK\x01\x02" {
			break
		}
		length := int64(le.Uint16(c[28:]))
		name := readAt(r, off+46, min(length, 512))
		off += 46 + length + int64(le.Uint16(c[30:])) + int64(le.Uint16(c[32:]))
		if length > 512 {
			continue
		}
		if n == 0 && (strings.HasSuffix(name, ".usd") || strings.HasSuffix(name, ".usda") || strings.HasSuffix(name, ".usdc")) {
			return "usdz"
		}
		seen[name] = true
		prefix, _, _ := strings.Cut(name, "/")
		if strings.Contains(name, "/") {
			seen[prefix+"/"] = true
		}
		switch name {
		case "canvas.fig":
			return "fig"
		case "Index/Document.iwa":
			if hint == "numbers" || hint == "pages" {
				return hint
			}
			return "key"
		case "mimetype":
			m := zipMime(r, c)
			switch m {
			case "application/x-krita", "image/openraster":
				return "kra"
			case "application/vnd.adobe.sparkler.project+dcx", "application/vnd.adobe.xd":
				return "xd"
			case "application/vnd.adobe.indesign-idml-package":
				return "indd"
			}
			for _, id := range []string{"epub", "odt", "ods", "odp"} {
				if m == byID[id].MIME {
					return id
				}
			}
		}
	}
	if seen["[Content_Types].xml"] {
		switch {
		case seen["word/"]:
			return "docx"
		case seen["xl/"]:
			return "xlsx"
		case seen["ppt/"]:
			return "pptx"
		}
	}
	if seen["document.json"] && seen["pages/"] {
		return "sketch"
	}
	if seen["Document.archive"] && seen["QuickLook/"] {
		return "procreate"
	}
	return "zip"
}

func zipMime(r io.ReaderAt, c []byte) string {
	off := int64(le.Uint32(c[42:]))
	local := []byte(readAt(r, off, 30))
	if len(local) != 30 || string(local[:4]) != "PK\x03\x04" {
		return ""
	}
	off += 30 + int64(le.Uint16(local[26:])) + int64(le.Uint16(local[28:]))
	var stream io.Reader = io.NewSectionReader(r, off, min(1024, int64(le.Uint32(c[20:]))))
	switch le.Uint16(c[10:]) {
	case 0:
	case 8:
		rc := flate.NewReader(stream)
		defer rc.Close()
		stream = rc
	default:
		return ""
	}
	b, err := io.ReadAll(io.LimitReader(stream, 256))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}
