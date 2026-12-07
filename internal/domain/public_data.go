package domain

import (
	"encoding/json"
	"regexp"
	"strings"
)

var (
	slugRe          = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)
	privateLocation = regexp.MustCompile(`(?i)/(users|home|private|var|tmp|etc|opt|usr|library|applications|volumes|root|mnt|srv|system|proc|dev|run|bin|sbin)/[^\s"'\x60<>]*|\b[a-z]:[\\/][^\s"'\x60<>]*|\\\\[^\\ ]+\\[^\s"'\x60<>]*|file://[^\s"'\x60<>]*`)
	secretValue     = regexp.MustCompile(`(?i)\bbearer\s+\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(sk-[a-z0-9_-]{8,}|gh[pousr]_[a-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[0-9A-Za-z-]{10,})\b`)
)

// ValidSlug reports whether id is a clean identifier safe for URLs, filenames,
// skill slugs, and credential keys.
func ValidSlug(id string) bool {
	return slugRe.MatchString(strings.TrimSpace(id))
}

// RedactSensitiveText scrubs host absolute paths and common secret tokens from
// captured AI chat / CLI transcripts before persisting them into the Vault.
func RedactSensitiveText(s string) string {
	if s == "" {
		return ""
	}
	out := secretValue.ReplaceAllString(s, "[REDACTED_SECRET]")
	out = privateLocation.ReplaceAllString(out, "[REDACTED_PATH]")
	return out
}

// ValidatePublicData rejects host filesystem locations and credential fields
// before accepting portable metadata from a client, skill, or archive.
func ValidatePublicData(value any, forbidden ...string) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return NewError(ErrInvalidArgument, "invalid metadata")
	}
	var tree any
	if err = json.Unmarshal(raw, &tree); err != nil || unsafePublicValue(tree, forbidden) {
		return NewError(ErrInvalidArgument, "metadata contains a private location or credential")
	}
	return nil
}

func unsafePublicValue(v any, forbidden []string) bool {
	switch x := v.(type) {
	case string:
		for _, secret := range forbidden {
			if secret != "" && strings.Contains(x, secret) {
				return true
			}
		}
		if privateLocation.MatchString(x) || secretValue.MatchString(x) {
			return true
		}
		trimmed := strings.TrimSpace(x)
		if strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "[") {
			var nested any
			if json.Unmarshal([]byte(trimmed), &nested) == nil {
				return unsafePublicValue(nested, forbidden)
			}
		}
		return false
	case []any:
		for _, e := range x {
			if unsafePublicValue(e, forbidden) {
				return true
			}
		}
	case map[string]any:
		for k, e := range x {
			switch strings.ToLower(k) {
			case "token", "access_token", "auth_token", "refresh_token", "api_key", "apikey", "password", "passwd", "secret", "client_secret", "authorization", "credential", "credentials", "private_key", "privatekey", "cookie", "set-cookie", "x-weft-license":
				if e != "[REDACTED]" {
					return true
				}
			}
			if unsafePublicValue(k, forbidden) || unsafePublicValue(e, forbidden) {
				return true
			}
		}
	}
	return false
}
