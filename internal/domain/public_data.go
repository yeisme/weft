package domain

import (
	"encoding/json"
	"regexp"
	"strings"
)

// ValidatePublicData rejects host filesystem locations and credential fields
// before accepting portable metadata from a studio client, feed, or archive.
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

var privateLocation = regexp.MustCompile(`(?i)/(users|home|private|var|tmp|etc|opt|usr|library|applications|volumes|root|mnt|srv|system|proc|dev|run|bin|sbin)/|\b[a-z]:[\\/]|\\\\[^\\ ]+\\|file://`)
var secretValue = regexp.MustCompile(`(?i)\bbearer\s+\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(sk-[a-z0-9_-]{8,}|gh[pousr]_[a-z0-9]{16,})\b`)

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
		// Template contracts often carry objects as JSON-encoded string inputs.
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
