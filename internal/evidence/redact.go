// Package evidence implements Weft's append-only, immutable render_evidence
// lineage store with credential/provider-payload redaction, canonical variable
// digesting, stale template digest detection, and preview canonical enforcement.
package evidence

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"regexp"
	"sort"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// RedactedPlaceholder replaces redacted sensitive variable values in
// variables_redacted_json.
const RedactedPlaceholder = "[REDACTED]"

var (
	// providerPayloadKeys are raw provider request/response payload containers
	// forbidden by AGENTS.md:31 and stripped from variables_redacted_json.
	providerPayloadKeys = map[string]struct{}{
		"provider_payload":     {},
		"providerpayload":      {},
		"raw_provider_payload": {},
		"raw_payload":          {},
		"rawpayload":           {},
		"provider_request":     {},
		"provider_response":    {},
		"raw_request":          {},
		"raw_response":         {},
		"http_request":         {},
		"http_response":        {},
		"http_headers":         {},
		"request_headers":      {},
		"response_headers":     {},
		"raw_http":             {},
	}

	// forbiddenTopLevelFields are rejected outright if supplied at the top level
	// of an MCP or API evidence record call.
	forbiddenTopLevelFields = map[string]struct{}{
		"provider_payload":     {},
		"providerpayload":      {},
		"raw_provider_payload": {},
		"raw_payload":          {},
		"provider_request":     {},
		"provider_response":    {},
		"raw_request":          {},
		"raw_response":         {},
		"http_request":         {},
		"http_response":        {},
		"http_headers":         {},
		"headers":              {},
		"credentials":          {},
		"credential":           {},
		"api_key":              {},
		"apikey":               {},
		"authorization":        {},
		"bearer":               {},
		"secret":               {},
		"token":                {},
		"access_token":         {},
		"refresh_token":        {},
		"password":             {},
		"private_key":          {},
	}

	// sensitiveKeyTokens cause any variable key containing them to have its
	// value redacted in variables_redacted_json.
	sensitiveKeyTokens = []string{
		"api_key",
		"apikey",
		"authorization",
		"bearer",
		"secret",
		"token",
		"password",
		"passwd",
		"credential",
		"private_key",
		"privatekey",
		"access_key",
		"accesskey",
		"cookie",
		"signing_key",
		"auth_header",
	}

	// Secret value detectors.
	pemBlockRe     = regexp.MustCompile(`(?i)-----BEGIN[\sA-Z0-9_-]*-----`)
	skKeyRe        = regexp.MustCompile(`\bsk-[A-Za-z0-9._-]{4,}`)
	bearerValRe    = regexp.MustCompile(`(?i)\bbearer\s+[A-Za-z0-9._~+/=-]{4,}`)
	basicAuthValRe = regexp.MustCompile(`(?i)\bbasic\s+[A-Za-z0-9+/=]{8,}`)
	kvSecretRe     = regexp.MustCompile(`(?i)\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret|password|passwd|credential)\s*[:=]\s*\S+`)
	awsKeyRe       = regexp.MustCompile(`\bAKIA[0-9A-Z]{16}\b`)
	githubTokenRe  = regexp.MustCompile(`\bgh[pousr]_[A-Za-z0-9]{16,}\b`)
	slackTokenRe   = regexp.MustCompile(`\bxox[baprs]-[A-Za-z0-9-]{8,}\b`)

	// Host filesystem path scrubbers (zero host paths in evidence records).
	unixHostPathRe = regexp.MustCompile("(?m)(^|[\\s\"'(=:,\\[])(/(?:Users|home|private|tmp|var|etc|opt|usr|Library|Applications|System|Volumes|run|root|proc|sys|dev|mnt|srv|bin|sbin)(?:/[^\\s\"'`)\\]}:;,\\x60]*)?)")
	winDrivePathRe = regexp.MustCompile("(?i)(^|[\\s\"'(=:,\\[])([A-Z]:[\\\\/][^\\s\"'`)\\]}:;,\\x60]*)")
	winUNCPathRe   = regexp.MustCompile("(^|[\\s\"'(=:,\\[])(\\\\\\\\[A-Za-z0-9._-]+\\\\[^\\s\"'`)\\]}:;,\\x60]*)")
)

// RedactionResult summarizes canonical variable hashing and redacted storage output.
type RedactionResult struct {
	RedactedJSON  json.RawMessage
	Digest        string
	RedactedCount int
	StrippedKeys  []string
}

// IsForbiddenTopLevelField reports whether a top-level request field name
// represents a forbidden Provider payload or credential container.
func IsForbiddenTopLevelField(name string) bool {
	norm := normalizeKey(name)
	_, ok := forbiddenTopLevelFields[norm]
	return ok
}

// IsProviderPayloadKey reports whether a variable key holds a raw provider payload
// that must be stripped from persisted evidence.
func IsProviderPayloadKey(name string) bool {
	norm := normalizeKey(name)
	_, ok := providerPayloadKeys[norm]
	return ok
}

// IsSensitiveKey reports whether a variable key holds credentials, tokens, or
// secrets that must be redacted in variables_redacted_json.
func IsSensitiveKey(name string, extraSensitive map[string]struct{}) bool {
	norm := normalizeKey(name)
	if norm == "" {
		return false
	}
	if _, ok := extraSensitive[norm]; ok {
		return true
	}
	if norm == "pwd" || norm == "auth" || norm == "jwt" {
		return true
	}
	for _, tok := range sensitiveKeyTokens {
		if strings.Contains(norm, tok) {
			return true
		}
	}
	return false
}

// ContainsSecretValue reports whether s contains credential/API key/PEM patterns.
func ContainsSecretValue(s string) bool {
	if s == "" {
		return false
	}
	return pemBlockRe.MatchString(s) ||
		skKeyRe.MatchString(s) ||
		bearerValRe.MatchString(s) ||
		basicAuthValRe.MatchString(s) ||
		kvSecretRe.MatchString(s) ||
		awsKeyRe.MatchString(s) ||
		githubTokenRe.MatchString(s) ||
		slackTokenRe.MatchString(s)
}

// SanitizeHostPaths removes host-specific Unix and Windows absolute paths from s.
func SanitizeHostPaths(s string) string {
	if s == "" {
		return s
	}
	out := unixHostPathRe.ReplaceAllString(s, `${1}<redacted-path>`)
	out = winDrivePathRe.ReplaceAllString(out, `${1}<redacted-path>`)
	out = winUNCPathRe.ReplaceAllString(out, `${1}<redacted-path>`)
	return out
}

// RedactVariables strips raw provider payload keys, computes the deterministic
// SHA-256 digest of the canonical variables map, and returns a safely redacted
// JSON representation with zero secrets and zero host paths.
func RedactVariables(vars map[string]any, extraSensitiveKeys []string) (RedactionResult, error) {
	extraSet := make(map[string]struct{}, len(extraSensitiveKeys))
	for _, k := range extraSensitiveKeys {
		if norm := normalizeKey(k); norm != "" {
			extraSet[norm] = struct{}{}
		}
	}

	var stripped []string
	cleanForDigest := stripProviderPayloads(vars, &stripped)
	if cleanForDigest == nil {
		cleanForDigest = map[string]any{}
	}
	sort.Strings(stripped)

	canonicalBytes, err := marshalCanonicalJSON(cleanForDigest)
	if err != nil {
		return RedactionResult{}, domain.WrapError(domain.ErrInvalidArgument, "failed to canonicalize evidence variables", err)
	}
	sum := sha256.Sum256(canonicalBytes)
	digest := "sha256:" + hex.EncodeToString(sum[:])

	redactedCount := 0
	redactedMap := redactMap(cleanForDigest, extraSet, &redactedCount)
	if redactedMap == nil {
		redactedMap = map[string]any{}
	}
	redactedBytes, err := marshalCanonicalJSON(redactedMap)
	if err != nil {
		return RedactionResult{}, domain.WrapError(domain.ErrInternal, "failed to encode redacted evidence variables", err)
	}

	return RedactionResult{
		RedactedJSON:  json.RawMessage(redactedBytes),
		Digest:        digest,
		RedactedCount: redactedCount,
		StrippedKeys:  stripped,
	}, nil
}

// RedactVariablesJSON decodes a JSON object (empty treated as {}) and applies
// RedactVariables.
func RedactVariablesJSON(raw json.RawMessage, extraSensitiveKeys []string) (RedactionResult, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return RedactVariables(map[string]any{}, extraSensitiveKeys)
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.UseNumber()
	var parsed any
	if err := dec.Decode(&parsed); err != nil {
		return RedactionResult{}, domain.NewError(domain.ErrInvalidArgument, "variables must be a valid JSON object")
	}
	obj, ok := parsed.(map[string]any)
	if !ok {
		return RedactionResult{}, domain.NewError(domain.ErrInvalidArgument, "variables must be a JSON object")
	}
	return RedactVariables(obj, extraSensitiveKeys)
}

func stripProviderPayloads(m map[string]any, stripped *[]string) map[string]any {
	if len(m) == 0 {
		return map[string]any{}
	}
	out := make(map[string]any, len(m))
	for k, v := range m {
		if IsProviderPayloadKey(k) {
			*stripped = append(*stripped, k)
			continue
		}
		out[k] = stripProviderPayloadsValue(v, stripped)
	}
	return out
}

func stripProviderPayloadsValue(v any, stripped *[]string) any {
	switch tv := v.(type) {
	case map[string]any:
		return stripProviderPayloads(tv, stripped)
	case []any:
		out := make([]any, len(tv))
		for i, item := range tv {
			out[i] = stripProviderPayloadsValue(item, stripped)
		}
		return out
	default:
		return tv
	}
}

func redactMap(m map[string]any, extraSensitive map[string]struct{}, count *int) map[string]any {
	if len(m) == 0 {
		return map[string]any{}
	}
	out := make(map[string]any, len(m))
	for k, v := range m {
		cleanKey := SanitizeHostPaths(k)
		if IsSensitiveKey(k, extraSensitive) {
			out[cleanKey] = RedactedPlaceholder
			*count++
			continue
		}
		out[cleanKey] = redactValue(v, extraSensitive, count)
	}
	return out
}

func redactValue(v any, extraSensitive map[string]struct{}, count *int) any {
	switch tv := v.(type) {
	case nil, bool,
		int, int8, int16, int32, int64,
		uint, uint8, uint16, uint32, uint64,
		float32, float64, json.Number:
		return tv
	case string:
		return redactString(tv, count)
	case []string:
		out := make([]string, len(tv))
		for i, item := range tv {
			out[i] = redactString(item, count)
		}
		return out
	case []any:
		out := make([]any, len(tv))
		for i, item := range tv {
			out[i] = redactValue(item, extraSensitive, count)
		}
		return out
	case map[string]any:
		return redactMap(tv, extraSensitive, count)
	case map[string]string:
		out := make(map[string]any, len(tv))
		for k, item := range tv {
			cleanKey := SanitizeHostPaths(k)
			if IsSensitiveKey(k, extraSensitive) {
				out[cleanKey] = RedactedPlaceholder
				*count++
				continue
			}
			out[cleanKey] = redactString(item, count)
		}
		return out
	default:
		// Normalize arbitrary structs/slices via JSON round-trip so nested keys
		// and strings are always inspected.
		raw, err := json.Marshal(tv)
		if err != nil {
			return RedactedPlaceholder
		}
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.UseNumber()
		var parsed any
		if err := dec.Decode(&parsed); err != nil {
			return RedactedPlaceholder
		}
		return redactValue(parsed, extraSensitive, count)
	}
}

func redactString(s string, count *int) string {
	if s == "" {
		return s
	}
	if pemBlockRe.MatchString(s) {
		*count++
		return RedactedPlaceholder
	}
	out := s
	changed := false
	for _, re := range []*regexp.Regexp{
		skKeyRe,
		bearerValRe,
		basicAuthValRe,
		kvSecretRe,
		awsKeyRe,
		githubTokenRe,
		slackTokenRe,
	} {
		if re.MatchString(out) {
			out = re.ReplaceAllString(out, RedactedPlaceholder)
			changed = true
		}
	}
	if changed {
		*count++
	}
	return SanitizeHostPaths(out)
}

func normalizeKey(name string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	s = strings.ReplaceAll(s, "-", "_")
	s = strings.ReplaceAll(s, " ", "_")
	return s
}

func marshalCanonicalJSON(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(buf.Bytes(), []byte("\n")), nil
}
