package cas

import (
	"bytes"
	"encoding/binary"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

func IsRaster(m string) bool {
	switch m {
	case "image/png", "image/gif", "image/jpeg", "image/webp":
		return true
	}
	return false
}

func AllowedMIME(m string) bool {
	if IsRaster(m) {
		return true
	}
	switch m {
	case "image/svg+xml", "video/mp4", "video/webm", "audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4", "audio/webm", "application/pdf", "text/markdown", "text/plain", "text/html", "application/json":
		return true
	}
	return false
}

func MediaKind(m string) string {
	switch {
	case strings.HasPrefix(m, "image/"):
		return "image"
	case strings.HasPrefix(m, "audio/"):
		return "audio"
	case strings.HasPrefix(m, "video/"):
		return "video"
	case m == "text/html":
		return "interactive"
	default:
		return "document"
	}
}

// DetectMedia uses content signatures for binary formats. A filename only refines
// ambiguous containers and text formats. Callers must serve the resulting MIME
// with nosniff and sandbox active formats.
func DetectMedia(head []byte, name string) (string, error) {
	ext := strings.ToLower(filepath.Ext(name))
	if m := detectAllowedImageMIME(head); m != "" {
		return m, nil
	}
	detected, _, _ := strings.Cut(http.DetectContentType(head), ";")
	switch {
	case detected == "application/pdf":
		return detected, nil
	case detected == "video/mp4" || len(head) >= 12 && string(head[4:8]) == "ftyp":
		if ext == ".m4a" || len(head) >= 12 && string(head[8:12]) == "M4A " {
			return "audio/mp4", nil
		}
		return "video/mp4", nil
	case bytes.HasPrefix(head, []byte{0x1a, 0x45, 0xdf, 0xa3}) && bytes.Contains(head, []byte("webm")):
		if ext == ".weba" {
			return "audio/webm", nil
		}
		return "video/webm", nil
	case len(head) >= 12 && string(head[:4]) == "RIFF" && string(head[8:12]) == "WAVE":
		return "audio/wav", nil
	case bytes.HasPrefix(head, []byte("OggS")):
		return "audio/ogg", nil
	case bytes.HasPrefix(head, []byte("ID3")) || len(head) > 2 && head[0] == 0xff && head[1]&0xe0 == 0xe0:
		return "audio/mpeg", nil
	case detected == "text/html":
		return "text/html", nil
	case detected == "text/plain" || detected == "text/xml":
		switch ext {
		case ".svg":
			return "image/svg+xml", nil
		case ".html", ".htm":
			return "text/html", nil
		case ".md", ".markdown":
			return "text/markdown", nil
		case ".json":
			return "application/json", nil
		case ".txt":
			return "text/plain", nil
		}
		if bytes.HasPrefix(bytes.TrimSpace(head), []byte("<svg")) {
			return "image/svg+xml", nil
		}
		if name != "" && detected == "text/plain" {
			return "text/plain", nil
		}
	}
	return "", domain.NewError(domain.ErrUnsupportedMedia, "unsupported web media format")
}

func (s *Store) inspectFile(f *os.File, hint string, allowMedia bool) (string, int, int, error) {
	if !allowMedia {
		return s.inspectImageFile(f)
	}
	var head [512]byte
	n, e := f.ReadAt(head[:], 0)
	if e != nil && e != io.EOF {
		return "", 0, 0, e
	}
	m, e := DetectMedia(head[:n], hint)
	if e != nil {
		return "", 0, 0, e
	}
	if IsRaster(m) {
		return s.inspectImageFile(f)
	}
	return m, 0, 0, nil
}

// wavDuration walks chunk headers without reading PCM samples. Unknown or
// truncated files keep duration zero; the CAS still retains the original bytes.
func wavDuration(f *os.File, size int64) int64 {
	var header [12]byte
	var rate, sizePCM int64
	for off, chunks := int64(12), 0; off+8 <= size && chunks < 1024; chunks++ {
		if _, e := f.ReadAt(header[:8], off); e != nil {
			return 0
		}
		length := int64(binary.LittleEndian.Uint32(header[4:8]))
		if off+8+length > size {
			return 0
		}
		switch string(header[:4]) {
		case "fmt ":
			if length >= 12 {
				if _, e := f.ReadAt(header[:4], off+16); e != nil {
					return 0
				}
				rate = int64(binary.LittleEndian.Uint32(header[:4]))
			}
		case "data":
			sizePCM += length
		}
		off += 8 + length + length%2
	}
	if rate > 0 {
		return sizePCM * 1000 / rate
	}
	return 0
}
