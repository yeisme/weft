package events

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func publishMany(t *testing.T, hub *Hub, n int) []uint64 {
	t.Helper()
	ids := make([]uint64, 0, n)
	for range n {
		ev, err := hub.Publish(context.Background(), domain.EventVaultAsset, domain.VaultAssetPayload{Op: "updated", AssetID: "asset-x"})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, ev.ID)
	}
	return ids
}

func subscribe(t *testing.T, hub *Hub, lastEventID uint64) Subscription {
	t.Helper()
	sub, err := hub.Subscribe(context.Background(), lastEventID)
	if err != nil {
		t.Fatalf("Subscribe(%d): %v", lastEventID, err)
	}
	t.Cleanup(sub.Cancel)
	return sub
}

func TestHubReplayAndOverflowResync(t *testing.T) {
	hub := NewHub(4) // Small ring buffer to verify overflow resync deterministically.
	ids := publishMany(t, hub, 3)
	if ids[1] != ids[0]+1 || ids[2] != ids[0]+2 {
		t.Fatalf("ids have holes: %v", ids)
	}

	// Last-Event-ID = the first one -> the second and third in order, then whatever comes live.
	sub := subscribe(t, hub, ids[0])
	if a, b := readEventWithTimeout(t, sub.Events), readEventWithTimeout(t, sub.Events); a.ID != ids[1] || b.ID != ids[2] {
		t.Fatalf("replayed IDs = (%d, %d), want %v", a.ID, b.ID, ids[1:])
	}
	live := publishMany(t, hub, 1)
	if got := readEventWithTimeout(t, sub.Events); got.ID != live[0] {
		t.Fatalf("live event ID = %d, want %d", got.ID, live[0])
	}

	// Four more fill the buffer: what came before them is gone, and the stream says so.
	kept := publishMany(t, hub, 4)
	stale := subscribe(t, hub, ids[1])
	ev := readEventWithTimeout(t, stale.Events)
	if ev.Type != domain.EventResync {
		t.Fatalf("expected resync event, got %s", ev.Type)
	}
	var payload domain.ResyncPayload
	if err := json.Unmarshal(ev.Data, &payload); err != nil {
		t.Fatalf("unmarshal resync payload: %v", err)
	}
	if payload.OldestEventID != kept[0] || payload.LatestEventID != kept[3] || ev.ID != kept[3] {
		t.Fatalf("unexpected resync bounds: %+v (event %d), kept %v", payload, ev.ID, kept)
	}
	// The last one that is still complete: nothing before the oldest kept event is missing.
	if got := readEventWithTimeout(t, subscribe(t, hub, kept[0]-1).Events); got.ID != kept[0] {
		t.Fatalf("replay starts at %d, want %d", got.ID, kept[0])
	}
}

// A page that opened its stream while nothing happened still knows where to go on.
func TestHubSaysWhereAStreamGoesOnFrom(t *testing.T) {
	hub := NewHub(8)
	quiet := subscribe(t, hub, 0)
	quiet.Cancel()
	missed := publishMany(t, hub, 2)
	back := subscribe(t, hub, quiet.After)
	if back.After != quiet.After {
		t.Fatalf("the stream goes on from %d, asked for %d", back.After, quiet.After)
	}
	if got := readEventWithTimeout(t, back.Events); got.ID != missed[0] {
		t.Fatalf("first replayed event = %d, want %d", got.ID, missed[0])
	}
	if now := subscribe(t, hub, 0); now.After != missed[1] {
		t.Fatalf("a new stream goes on from %d, want %d", now.After, missed[1])
	}
}

// After a restart the ids go on from the clock, so an id from before is never taken for one of the new hub.
func TestHubTellsAPageFromBeforeARestartToLoadAgain(t *testing.T) {
	before := publishMany(t, NewHub(8), 3)
	time.Sleep(10 * time.Millisecond)

	quiet := NewHub(8)
	if got := readEventWithTimeout(t, subscribe(t, quiet, before[2]).Events); got.Type != domain.EventResync {
		t.Fatalf("nothing published yet: got %s, want a resync", got.Type)
	}
	busy := NewHub(8)
	publishMany(t, busy, 5)
	if got := readEventWithTimeout(t, subscribe(t, busy, before[2]).Events); got.Type != domain.EventResync {
		t.Fatalf("after new events: got %s, want a resync", got.Type)
	}
	// A clock that was set back gives ids lower than the page's own.
	ahead := subscribe(t, busy, busy.LatestEventID()+1000)
	if got := readEventWithTimeout(t, ahead.Events); got.Type != domain.EventResync || got.ID != busy.LatestEventID() {
		t.Fatalf("an id from ahead: got %s %d, want a resync at %d", got.Type, got.ID, busy.LatestEventID())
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
