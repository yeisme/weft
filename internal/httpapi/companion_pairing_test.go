package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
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

func TestCompanionInFlightSurvivesExpiryAndCapacityPressure(t *testing.T) {
	m := newCompanionPairingManager()
	now := time.Now().UTC()
	m.now = func() time.Time { return now }
	for i := 0; i < maxPendingPairingChallenges; i++ {
		id := fmt.Sprint(i)
		m.challenges[id] = &pairingChallenge{ChallengeID: id, Status: "pending", Name: "Clipper", CreatedAt: now.Add(time.Duration(i) * time.Millisecond), ExpiresAt: now.Add(time.Minute)}
		if _, err := m.reservePairing(id, apitypes.ApprovePairingRequest{}, false); err != nil {
			t.Fatal(err)
		}
	}
	s := &Server{companionPairing: m}
	start := func(want int) {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/v1/companion/pair:start", strings.NewReader("{\"name\":\"Clipper\"}"))
		s.handleCompanionPairStart(w, req)
		if w.Code != want || len(m.challenges) != maxPendingPairingChallenges {
			t.Fatalf("status %d, pending %d", w.Code, len(m.challenges))
		}
	}
	start(http.StatusConflict)
	now = now.Add(2*time.Minute + companionExpiredRetention)
	start(http.StatusConflict)
	ch := m.challenges["0"]
	if ch == nil {
		t.Fatal("in-flight approval pruned")
	}
	m.completePairing(ch, domain.CompanionClient{Name: "Clipper"}, "test-only")
	start(http.StatusConflict)
	m.restorePending("1")
	start(http.StatusCreated)
	if m.challenges["0"] != ch || ch.IssuedToken == "" || m.challenges["1"] != nil {
		t.Fatal("pending claim lost or expired challenge retained")
	}
	// With one ordinary slot left, admitting another challenge evicts only
	// the replaceable pending challenge, even if the approval is the oldest.
	start(http.StatusCreated)
	if m.challenges["0"] != ch || ch.IssuedToken == "" {
		t.Fatal("unclaimed approval was evicted")
	}
}
