// Package mcpserver implements Weft's pure-stdio & Streamable-HTTP JSON-RPC 2.0 MCP server.
package mcpserver

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/phash"
)

const (
	MaxBase64IngestBytes = 20 << 20
	MaxSearchLimit       = 50
	DefaultSearchLimit   = 20
)

var (
	unixHostPathRe = regexp.MustCompile("(?m)(^|[\\s\"'(=:,\\[])(/(?:Users|home|private|tmp|var|etc|opt|usr|Library|Applications|System|Volumes|run|root|proc|sys|dev|mnt|srv|bin|sbin)(?:/[^\\s\"'`)\\]}:;,\\x60]*)?)")
	winDrivePathRe = regexp.MustCompile("(?i)(^|[\\s\"'(=:,\\[])([A-Z]:[\\\\/][^\\s\"'`)\\]}:;,\\x60]*)")
	winUNCPathRe   = regexp.MustCompile("(^|[\\s\"'(=:,\\[])(\\\\\\\\[A-Za-z0-9._-]+\\\\[^\\s\"'`)\\]}:;,\\x60]*)")
)

func ContainsHostAbsolutePath(s string) bool {
	return s != "" && (unixHostPathRe.MatchString(s) || winDrivePathRe.MatchString(s) || winUNCPathRe.MatchString(s))
}

func SanitizeString(s string) string {
	if s == "" || !strings.ContainsAny(s, "/\\:") {
		return s
	}
	s = unixHostPathRe.ReplaceAllString(s, `${1}<redacted-path>`)
	s = winDrivePathRe.ReplaceAllString(s, `${1}<redacted-path>`)
	return winUNCPathRe.ReplaceAllString(s, `${1}<redacted-path>`)
}

func SanitizeMap(m map[string]any) map[string]any {
	if len(m) == 0 {
		return nil
	}
	out := make(map[string]any, len(m))
	for k, v := range m {
		if !isForbiddenPathKey(k) {
			out[SanitizeString(k)] = SanitizeValue(v)
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func SanitizeValue(v any) any {
	switch tv := v.(type) {
	case nil, bool, int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64, float32, float64, json.Number:
		return tv
	case string:
		return SanitizeString(tv)
	case []string:
		out := make([]string, len(tv))
		for i, s := range tv {
			out[i] = SanitizeString(s)
		}
		return out
	case []any:
		out := make([]any, len(tv))
		for i, it := range tv {
			out[i] = SanitizeValue(it)
		}
		return out
	case map[string]any:
		return SanitizeMap(tv)
	default:
		raw, err := json.Marshal(tv)
		if err != nil {
			return nil
		}
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.UseNumber()
		var parsed any
		if dec.Decode(&parsed) != nil {
			return nil
		}
		return SanitizeValue(parsed)
	}
}

func isForbiddenPathKey(k string) bool {
	switch strings.ToLower(strings.TrimSpace(k)) {
	case "root_path", "repo_path", "dir_path", "abs_path", "host_path", "local_path", "binary_path", "file_path", "remote_path", "fs_path", "full_path", "metadata_path":
		return true
	default:
		return false
	}
}

func IsSensitivePath(raw string) bool { return phash.IsSensitivePath(raw) }
func ValidateIngestLocalPath(localPath string, canonicalRoots []string) (string, error) {
	return phash.ValidateAllowedFile(localPath, canonicalRoots)
}

func DecodeBoundedBase64(raw string, maxBytes int) ([]byte, error) {
	if maxBytes <= 0 {
		maxBytes = MaxBase64IngestBytes
	}
	s := strings.TrimSpace(raw)
	if strings.HasPrefix(strings.ToLower(s), "data:") {
		idx := strings.Index(s, ";base64,")
		if idx < 0 {
			return nil, domain.NewError(domain.ErrInvalidArgument, "data URI must use base64 encoding")
		}
		s = s[idx+len(";base64,"):]
	}
	cleaned := strings.Map(func(r rune) rune {
		if r == '\r' || r == '\n' || r == ' ' || r == '\t' {
			return -1
		}
		return r
	}, s)
	if cleaned == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "data_base64 must not be empty")
	}
	if len(cleaned) > base64.StdEncoding.EncodedLen(maxBytes)+4 {
		return nil, domain.NewError(domain.ErrPayloadTooLarge, "base64 payload exceeds 20 MiB maximum limit")
	}
	decoded, err := base64.StdEncoding.DecodeString(cleaned)
	if err != nil {
		if decoded, err = base64.RawStdEncoding.DecodeString(cleaned); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid base64 payload")
		}
	}
	if len(decoded) == 0 || len(decoded) > maxBytes {
		return nil, domain.NewError(domain.ErrPayloadTooLarge, "invalid decoded base64 payload size")
	}
	return decoded, nil
}
