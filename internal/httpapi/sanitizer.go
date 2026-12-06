package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

var (
	// Matches common Unix host absolute paths while avoiding URLs and /api/v1 paths.
	homePathPattern     = regexp.MustCompile(`/(?:Users|home)/[^\s"'()<>\]}:,;]*`)
	unixHostPathPattern = regexp.MustCompile("(?m)(^|[\\s\"'(=:,\\[+<>\x60-])(/(?:Users|home|private|tmp|var|etc|opt|usr|Library|Applications|System|Volumes|run|root|proc|sys|dev|mnt|srv|bin|sbin)(?:/[^\\s\"'`)\\]}:;,\\x60]*)?)")

	// Matches Windows drive absolute paths (C:\... or C:/...) and UNC paths (\\host\share).
	winDrivePathPattern = regexp.MustCompile("(?i)(^|[\\s\"'(=:,\\[+<>\x60-])([A-Z]:[\\\\/][^\\s\"'`)\\]}:;,\\x60]*)")
	winUNCPathPattern   = regexp.MustCompile("(^|[\\s\"'(=:,\\[+<>\x60-])(\\\\\\\\[A-Za-z0-9._-]+\\\\[^\\s\"'`)\\]}:;,\\x60]*)")
)

// ContainsHostAbsolutePath reports whether s appears to contain a host-specific
// Unix or Windows absolute filesystem path.
func ContainsHostAbsolutePath(s string) bool {
	if s == "" {
		return false
	}
	return homePathPattern.MatchString(s) || unixHostPathPattern.MatchString(s) ||
		winDrivePathPattern.MatchString(s) ||
		winUNCPathPattern.MatchString(s)
}

// SanitizeString removes any host absolute filesystem paths from s so responses
// and errors never leak local filesystem topology (S8).
func SanitizeString(s string) string {
	if s == "" {
		return s
	}
	out := homePathPattern.ReplaceAllString(s, "<redacted-path>")
	out = unixHostPathPattern.ReplaceAllString(out, `${1}<redacted-path>`)
	out = winDrivePathPattern.ReplaceAllString(out, `${1}<redacted-path>`)
	out = winUNCPathPattern.ReplaceAllString(out, `${1}<redacted-path>`)
	return out
}

// SanitizeMap recursively scrubs host absolute paths from all string keys/values
// inside a structured map.
func SanitizeMap(m map[string]any) map[string]any {
	if m == nil {
		return nil
	}
	out := make(map[string]any, len(m))
	for k, v := range m {
		if isForbiddenPathKey(k) || ContainsHostAbsolutePath(k) {
			continue
		}
		out[k] = sanitizeValue(v)
	}
	return out
}

func sanitizeValue(v any) any {
	switch tv := v.(type) {
	case nil, bool,
		int, int8, int16, int32, int64,
		uint, uint8, uint16, uint32, uint64,
		float32, float64, json.Number:
		return tv
	case string:
		return SanitizeString(tv)
	case []string:
		cp := make([]string, len(tv))
		for i, item := range tv {
			cp[i] = SanitizeString(item)
		}
		return cp
	case []any:
		cp := make([]any, len(tv))
		for i, item := range tv {
			cp[i] = sanitizeValue(item)
		}
		return cp
	case map[string]any:
		return SanitizeMap(tv)
	case map[string]string:
		if len(tv) == 0 {
			return nil
		}
		out := make(map[string]any, len(tv))
		for k, item := range tv {
			if isForbiddenPathKey(k) || ContainsHostAbsolutePath(k) {
				continue
			}
			out[k] = SanitizeString(item)
		}
		if len(out) == 0 {
			return nil
		}
		return out
	case json.RawMessage:
		return sanitizeRawJSON(tv)
	default:
		// Defense-in-depth (S8): JSON round-trip any unknown struct, typed slice,
		// or custom marshaler so nested host paths and forbidden path keys are
		// always scrubbed rather than serialized verbatim.
		encoded, err := json.Marshal(tv)
		if err != nil {
			return nil
		}
		parsed, ok := decodeArbitraryJSON(encoded)
		if !ok {
			return nil
		}
		return sanitizeValue(parsed)
	}
}

func decodeArbitraryJSON(raw []byte) (any, bool) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var parsed any
	if err := dec.Decode(&parsed); err != nil {
		return nil, false
	}
	return parsed, true
}

func sanitizeRawJSON(raw json.RawMessage) json.RawMessage {
	if len(raw) == 0 {
		return raw
	}
	parsed, ok := decodeArbitraryJSON(raw)
	if !ok {
		// Fall back to string scrubbing if raw isn't decodable.
		return json.RawMessage(SanitizeString(string(raw)))
	}
	cleaned := sanitizeValue(parsed)
	encoded, err := json.Marshal(cleaned)
	if err != nil {
		return json.RawMessage(SanitizeString(string(raw)))
	}
	return json.RawMessage(encoded)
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

// WriteJSON encodes payload with standard API headers and no HTML escaping.
func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if w.Header().Get("Cache-Control") == "" {
		w.Header().Set("Cache-Control", "no-store")
	}
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(payload)
}

// WriteError translates any domain, HTTP, or raw OS error into a sanitized
// apitypes.ErrorEnvelope. Raw OS error text and host paths are NEVER echoed.
func WriteError(w http.ResponseWriter, err error) {
	if err == nil {
		return
	}

	var maxBytesErr *http.MaxBytesError
	if errors.As(err, &maxBytesErr) {
		writeErrorEnvelope(w, domain.ErrPayloadTooLarge.HTTPStatus(), apitypes.ErrorDetail{
			Code:      string(domain.ErrPayloadTooLarge),
			Message:   "request body exceeds maximum allowed size",
			Retryable: false,
		})
		return
	}

	if apiErr, ok := domain.AsAPIError(err); ok {
		code := apiErr.Code
		if code == "" {
			code = domain.ErrInternal
		}
		msg := SanitizeString(apiErr.Message)
		if msg == "" {
			msg = defaultMessageForCode(code)
		}
		writeErrorEnvelope(w, code.HTTPStatus(), apitypes.ErrorDetail{
			Code:      string(code),
			Message:   msg,
			Details:   SanitizeMap(apiErr.Details),
			Retryable: apiErr.Retryable,
		})
		return
	}

	if errors.Is(err, context.DeadlineExceeded) {
		writeErrorEnvelope(w, domain.ErrRepoBusy.HTTPStatus(), apitypes.ErrorDetail{
			Code:      string(domain.ErrRepoBusy),
			Message:   "operation timed out",
			Retryable: true,
		})
		return
	}

	if errors.Is(err, os.ErrNotExist) {
		writeErrorEnvelope(w, domain.ErrNotFound.HTTPStatus(), apitypes.ErrorDetail{
			Code:      string(domain.ErrNotFound),
			Message:   "resource not found",
			Retryable: false,
		})
		return
	}

	if errors.Is(err, os.ErrPermission) {
		writeErrorEnvelope(w, domain.ErrPathDenied.HTTPStatus(), apitypes.ErrorDetail{
			Code:      string(domain.ErrPathDenied),
			Message:   "access denied",
			Retryable: false,
		})
		return
	}

	// Never echo arbitrary error strings (may contain host paths or OS details).
	writeErrorEnvelope(w, domain.ErrInternal.HTTPStatus(), apitypes.ErrorDetail{
		Code:      string(domain.ErrInternal),
		Message:   "internal server error",
		Retryable: false,
	})
}

func writeErrorCode(w http.ResponseWriter, code domain.ErrorCode, message string, details map[string]any) {
	if message == "" {
		message = defaultMessageForCode(code)
	}
	writeErrorEnvelope(w, code.HTTPStatus(), apitypes.ErrorDetail{
		Code:      string(code),
		Message:   SanitizeString(message),
		Details:   SanitizeMap(details),
		Retryable: code.DefaultRetryable(),
	})
}

func writeErrorEnvelope(w http.ResponseWriter, status int, detail apitypes.ErrorDetail) {
	WriteJSON(w, status, apitypes.ErrorEnvelope{Error: detail})
}

func defaultMessageForCode(code domain.ErrorCode) string {
	switch code {
	case domain.ErrInvalidArgument:
		return "invalid request argument"
	case domain.ErrPathDenied:
		return "path denied"
	case domain.ErrMetadataFileReadonly:
		return "metadata file is read-only"
	case domain.ErrForbiddenOrigin:
		return "forbidden origin or credentials"
	case domain.ErrNotFound:
		return "resource not found"
	case domain.ErrSolutionExists:
		return "solution already exists"
	case domain.ErrRepoBusy:
		return "repository is busy"
	case domain.ErrRevisionConflict:
		return "revision conflict"
	case domain.ErrPayloadTooLarge:
		return "request body too large"
	case domain.ErrUnsupportedMedia:
		return "unsupported media type"
	case domain.ErrRegistryFailed:
		return "registry command failed"
	case domain.ErrPreconditionRequired:
		return "If-Match header is required"
	case domain.ErrDaemonRequired:
		return "daemon control plane is required"
	default:
		return "internal server error"
	}
}
