package events

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func TestHubReplayAndOverflowResync(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	hub := NewHub(4) // Small ring buffer to verify overflow resync deterministically.

	// Publish 3 events.
	for i := 1; i <= 3; i++ {
		ev, err := hub.Publish(ctx, domain.EventRepoStatus, domain.RepoStatusPayload{
			RepoID:        "official",
			SolutionCount: i,
		})
		if err != nil {
			t.Fatalf("Publish %d: %v", i, err)
		}
		if ev.ID != uint64(i) {
			t.Fatalf("event ID = %d, want %d", ev.ID, i)
		}
	}

	// Subscribe with Last-Event-ID=1 -> should replay #2 and #3 in order, then receive live #4.
	sub, err := hub.Subscribe(ctx, 1)
	if err != nil {
		t.Fatalf("Subscribe: %v", err)
	}
	defer sub.Cancel()

	ev2 := readEventWithTimeout(t, sub.Events)
	ev3 := readEventWithTimeout(t, sub.Events)
	if ev2.ID != 2 || ev3.ID != 3 {
		t.Fatalf("replayed IDs = (%d, %d), want (2, 3)", ev2.ID, ev3.ID)
	}

	if _, err := hub.Publish(ctx, domain.EventRepoStatus, domain.RepoStatusPayload{RepoID: "official", SolutionCount: 4}); err != nil {
		t.Fatal(err)
	}
	ev4 := readEventWithTimeout(t, sub.Events)
	if ev4.ID != 4 {
		t.Fatalf("live event ID = %d, want 4", ev4.ID)
	}

	// Overflow buffer of size 4 by publishing 4 more events (IDs 5..8 -> ring holds 5,6,7,8).
	for i := 5; i <= 8; i++ {
		if _, err := hub.Publish(ctx, domain.EventRepoStatus, domain.RepoStatusPayload{RepoID: "official", SolutionCount: i}); err != nil {
			t.Fatal(err)
		}
	}

	// Subscribing from Last-Event-ID=2 (behind oldest=5) MUST emit resync event!
	staleSub, err := hub.Subscribe(ctx, 2)
	if err != nil {
		t.Fatalf("stale Subscribe: %v", err)
	}
	defer staleSub.Cancel()

	resyncEv := readEventWithTimeout(t, staleSub.Events)
	if resyncEv.Type != domain.EventResync {
		t.Fatalf("expected resync event, got %s", resyncEv.Type)
	}
	var payload domain.ResyncPayload
	if err := json.Unmarshal(resyncEv.Data, &payload); err != nil {
		t.Fatalf("unmarshal resync payload: %v", err)
	}
	if payload.OldestEventID != 5 || payload.LatestEventID != 8 {
		t.Fatalf("unexpected resync bounds: %+v", payload)
	}
}

func readEventWithTimeout(t *testing.T, ch <-chan domain.Event) domain.Event {
	t.Helper()
	select {
	case ev, ok := <-ch:
		if !ok {
			t.Fatal("event channel closed unexpectedly")
		}
		return ev
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for event")
		return domain.Event{}
	}
}
