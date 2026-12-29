package httpapi

import (
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestCompanionPairingHasOneWriterAndCanRetryAfterFailure(t *testing.T) {
	m := newCompanionPairingManager()
	now := time.Now().UTC()
	m.now = func() time.Time { return now }
	challenge := &pairingChallenge{Status: "pending", Name: "Clipper", ExpiresAt: now.Add(time.Second)}
	m.challenges["c"] = challenge
	results := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() {
			_, err := m.reservePairing("c", apitypes.ApprovePairingRequest{}, false)
			results <- err
		}()
	}
	wins := 0
	for i := 0; i < 2; i++ {
		if err := <-results; err == nil {
			wins++
		} else if e, ok := domain.AsAPIError(err); !ok || e.Code != domain.ErrRevisionConflict {
			t.Fatalf("unexpected error: %v", err)
		}
	}
	if wins != 1 || challenge.Status != "approving" {
		t.Fatalf("writers %d, state %s", wins, challenge.Status)
	}
	m.restorePending("c")
	next, err := m.reservePairing("c", apitypes.ApprovePairingRequest{}, false)
	if err != nil || next.client.Name != "Clipper" {
		t.Fatalf("retry failed: %v", err)
	}
	m.completePairing(next.challenge, next.client, "test-only")
	m.restorePending("c")
	if challenge.Status != "approved" || !challenge.ExpiresAt.Equal(now.Add(companionClaimGraceWindow)) {
		t.Fatal("approved state or grace window was lost")
	}
}
