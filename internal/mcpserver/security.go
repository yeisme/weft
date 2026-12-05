// Package mcpserver implements Weft's closed 6-tool pure-stdio JSON-RPC 2.0
// MCP server for Asset Vault and Render Evidence operations. It NEVER opens
// network ports, NEVER proxies or duplicates template-registry tools, NEVER
// deletes assets, NEVER executes providers, and NEVER leaks host absolute paths.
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
	// MaxBase64IngestBytes caps decoded base64 image ingest at 20 MiB.
	MaxBase64IngestBytes = 20 << 20
	// MaxSearchLimit strictly caps weft_asset_search results at 50 items.
	MaxSearchLimit = 50
	// DefaultSearchLimit is used when limit is omitted in weft_asset_search.
	DefaultSearchLimit = 20
	// MaxThumbDim caps weft_asset_get inline thumbnail dimensions at 256px.
	MaxThumbDim = 256
)

var (
	unixHostPathRe = regexp.MustCompile("(?m)(^|[\\s\"'(=:,\\[])(/(?:Users|home|private|tmp|var|etc|opt|usr|Library|Applications|System|Volumes|run|root|proc|sys|dev|mnt|srv|bin|sbin)(?:/[^\\s\"'`)\\]}:;,\\x60]*)?)")
	winDrivePathRe = regexp.MustCompile("(?i)(^|[\\s\"'(=:,\\[])([A-Z]:[\\\\/][^\\s\"'`)\\]}:;,\\x60]*)")
	winUNCPathRe   = regexp.MustCompile("(^|[\\s\"'(=:,\\[])(\\\\\\\\[A-Za-z0-9._-]+\\\\[^\\s\"'`)\\]}:;,\\x60]*)")
)

// ContainsHostAbsolutePath reports whether s contains a Unix or Windows host
// absolute filesystem path.
func ContainsHostAbsolutePath(s string) bool {
	if s == "" {
		return false
	}
	return unixHostPathRe.MatchString(s) ||
		winDrivePathRe.MatchString(s) ||
		winUNCPathRe.MatchString(s)
}

// SanitizeString scrubs any host absolute filesystem paths from s.
func SanitizeString(s string) string {
	if s == "" {
		return s
	}
	out := unixHostPathRe.ReplaceAllString(s, `${1}<redacted-path>`)
	out = winDrivePathRe.ReplaceAllString(out, `${1}<redacted-path>`)
	out = winUNCPathRe.ReplaceAllString(out, `${1}<redacted-path>`)
	return out
}

// SanitizeMap recursively strips forbidden path keys and scrubs host absolute
// paths from all nested string values.
func SanitizeMap(m map[string]any) map[string]any {
	if len(m) == 0 {
		return nil
	}
	out := make(map[string]any, len(m))
	for k, v := range m {
		if isForbiddenPathKey(k) {
			continue
		}
		out[SanitizeString(k)] = SanitizeValue(v)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// SanitizeValue recursively scrubs host absolute paths from arbitrary JSON-like
// values and structs.
func SanitizeValue(v any) any {
	switch tv := v.(type) {
	case nil, bool,
		int, int8, int16, int32, int64,
		uint, uint8, uint16, uint32, uint64,
		float32, float64, json.Number:
		return tv
	case string:
		return SanitizeString(tv)
	case []string:
		out := make([]string, len(tv))
		for i, item := range tv {
			out[i] = SanitizeString(item)
		}
		return out
	case []any:
		out := make([]any, len(tv))
		for i, item := range tv {
			out[i] = SanitizeValue(item)
		}
		return out
	case map[string]any:
		return SanitizeMap(tv)
	case map[string]string:
		if len(tv) == 0 {
			return nil
		}
		out := make(map[string]any, len(tv))
		for k, item := range tv {
			if isForbiddenPathKey(k) {
				continue
			}
			out[SanitizeString(k)] = SanitizeString(item)
		}
		if len(out) == 0 {
			return nil
		}
		return out
	case json.RawMessage:
		return SanitizeRawJSON(tv)
	default:
		raw, err := json.Marshal(tv)
		if err != nil {
			return nil
		}
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.UseNumber()
		var parsed any
		if err := dec.Decode(&parsed); err != nil {
			return nil
		}
		return SanitizeValue(parsed)
	}
}

// SanitizeRawJSON scrubs host absolute paths and forbidden path keys from raw JSON.
func SanitizeRawJSON(raw json.RawMessage) json.RawMessage {
	if len(bytes.TrimSpace(raw)) == 0 {
		return raw
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var parsed any
	if err := dec.Decode(&parsed); err != nil {
		return json.RawMessage(SanitizeString(string(raw)))
	}
	cleaned := SanitizeValue(parsed)
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(cleaned); err != nil {
		return json.RawMessage(SanitizeString(string(raw)))
	}
	return json.RawMessage(bytes.TrimSuffix(buf.Bytes(), []byte("\n")))
}

func isForbiddenPathKey(k string) bool {
	switch strings.ToLower(strings.TrimSpace(k)) {
	case "root_path", "repo_path", "dir_path", "abs_path",
		"host_path", "local_path", "binary_path", "file_path",
		"remote_path", "fs_path", "full_path", "metadata_path":
		return true
	default:
		return false
	}
}

// IsSensitivePath delegates to phash.IsSensitivePath (mirroring
// lares/desktop/localbridge.go:95-167).
func IsSensitivePath(raw string) bool {
	return phash.IsSensitivePath(raw)
}

// ValidateIngestLocalPath verifies that localPath resolves via EvalSymlinks to
// a regular media file strictly inside canonicalRoots without hitting the
// sensitive path denylist.
func ValidateIngestLocalPath(localPath string, canonicalRoots []string) (string, error) {
	return phash.ValidateAllowedFile(localPath, canonicalRoots)
}

// DecodeBoundedBase64 decodes standard or data-URI base64 payloads while
// enforcing a hard maxBytes limit (20 MiB for weft_asset_ingest) before and
// after decoding.
func DecodeBoundedBase64(raw string, maxBytes int) ([]byte, error) {
	if maxBytes <= 0 {
		maxBytes = MaxBase64IngestBytes
	}
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "data_base64 must not be empty")
	}
	// Optional data URI prefix: data:image/png;base64,...
	if strings.HasPrefix(strings.ToLower(s), "data:") {
		idx := strings.Index(s, ";base64,")
		if idx < 0 {
			return nil, domain.NewError(domain.ErrInvalidArgument, "data URI must use base64 encoding")
		}
		s = s[idx+len(";base64,"):]
	}
	// Strip ASCII whitespace (\r, \n, space, tab) cleanly.
	cleaned := strings.Map(func(r rune) rune {
		if r == '\r' || r == '\n' || r == ' ' || r == '\t' {
			return -1
		}
		return r
	}, s)
	if cleaned == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "data_base64 must not be empty")
	}

	// Fast pre-decode length check to prevent excessive memory allocation.
	maxEncoded := base64.StdEncoding.EncodedLen(maxBytes) + 4
	if len(cleaned) > maxEncoded {
		return nil, domain.NewError(domain.ErrPayloadTooLarge, "base64 payload exceeds 20 MiB maximum limit").
			WithDetails(map[string]any{"max_bytes": maxBytes})
	}

	decoded, err := base64.StdEncoding.DecodeString(cleaned)
	if err != nil {
		// Retry unpadded base64 cleanly.
		decoded, err = base64.RawStdEncoding.DecodeString(cleaned)
		if err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid base64 payload")
		}
	}
	if len(decoded) == 0 {
		return nil, domain.NewError(domain.ErrInvalidArgument, "decoded base64 payload is empty")
	}
	if len(decoded) > maxBytes {
		return nil, domain.NewError(domain.ErrPayloadTooLarge, "decoded payload exceeds 20 MiB maximum limit").
			WithDetails(map[string]any{"max_bytes": maxBytes})
	}
	return decoded, nil
}
