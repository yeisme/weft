package httpapi

import (
	"testing"
	"time"

	"github.com/yeisme/weft/internal/vault/store"
)

func TestShareExpiryBoundaries(t *testing.T) {
	now := time.Date(2026, 12, 30, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		until   string
		expired bool
	}{
		{"", false}, {"invalid", true}, {now.Format(time.RFC3339), true}, {now.Add(time.Nanosecond).Format(time.RFC3339Nano), false},
	} {
		if got := shareIsExpired(store.ProjectShareRecord{ExpiresAt: tc.until}, now); got != tc.expired {
			t.Errorf("expiry %q got %t", tc.until, got)
		}
	}
}
