package cas

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"

	"github.com/yeisme/weft/internal/vault/format"
)

func IsRaster(m string) bool {
	return m == "image/png" || m == "image/gif" || m == "image/jpeg" || m == "image/webp"
}

func MediaKind(m string) string {
	for _, f := range format.All() {
		if f.MIME == m {
			return f.Kind
		}
	}
	return format.Unknown.Kind
}

var extLang = map[string]string{
	".go": "go", ".ts": "typescript", ".tsx": "tsx", ".js": "javascript", ".mjs": "javascript", ".jsx": "jsx",
	".py": "python", ".rs": "rust", ".css": "css", ".scss": "css", ".sql": "sql", ".sh": "shell", ".zsh": "shell",
	".bash": "shell", ".yaml": "yaml", ".yml": "yaml", ".toml": "toml", ".json": "json", ".html": "html",
	".htm": "html", ".md": "markdown", ".markdown": "markdown", ".txt": "text",
}

func LanguageForFilename(name string) string { return extLang[strings.ToLower(filepath.Ext(name))] }

func wavDuration(f *os.File, size int64) int64 {
	var hdr [12]byte
	var rate, sizePCM int64
	for off, chunks := int64(12), 0; off+8 <= size && chunks < 1024; chunks++ {
		if _, e := f.ReadAt(hdr[:8], off); e != nil {
			return 0
		}
		length := int64(binary.LittleEndian.Uint32(hdr[4:8]))
		if off+8+length > size {
			return 0
		}
		switch string(hdr[:4]) {
		case "fmt ":
			if length >= 12 {
				if _, e := f.ReadAt(hdr[:4], off+16); e != nil {
					return 0
				}
				rate = int64(binary.LittleEndian.Uint32(hdr[:4]))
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
