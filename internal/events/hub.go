// Package events implements Weft's in-process sequenced event hub with a 1024-event
// ring buffer, Last-Event-ID replay, overflow resync signaling, and non-blocking fan-out.
// Ids go on from the clock, so they keep growing over a restart of the daemon.
package events

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const (
	// DefaultBufferSize is the default ring buffer capacity (1024 events).
	DefaultBufferSize = 1024
	subscriberChanCap = 128
)

// Publisher is the minimal publish interface consumed by watch and jobs.
type Publisher interface {
	Publish(ctx context.Context, eventType domain.EventType, payload any) (domain.Event, error)
}

// Subscription represents an active subscriber stream on Hub.
type Subscription struct {
	Events <-chan domain.Event
	Cancel func()
	// After is the id this stream goes on from: whoever loses it before the first event arrives asks again with it.
	After uint64
}

type subscriber struct {
	id int
	ch chan domain.Event
}

// Hub broadcasts sequenced domain events to subscribers with a bounded ring buffer.
type Hub struct {
	mu      sync.Mutex
	bufSize int
	ring    []domain.Event
	nextID  uint64
	nextSub int
	subs    map[int]*subscriber
}

// NewHub creates an EventHub with the given ring buffer capacity (defaults to 1024).
func NewHub(bufferSize int) *Hub {
	if bufferSize <= 0 {
		bufferSize = DefaultBufferSize
	}
	return &Hub{
		bufSize: bufferSize,
		ring:    make([]domain.Event, 0, bufferSize),
		nextID:  uint64(max(time.Now().UnixMilli(), 0)),
		subs:    make(map[int]*subscriber),
	}
}

// Publish marshals payload, assigns a monotonic ID, records the event in the ring buffer,
// and fans it out to all active subscribers without blocking slow consumers.
func (h *Hub) Publish(_ context.Context, eventType domain.EventType, payload any) (domain.Event, error) {
	var raw json.RawMessage
	switch v := payload.(type) {
	case nil:
		raw = json.RawMessage(`{}`)
	case json.RawMessage:
		raw = append(json.RawMessage(nil), v...)
	case []byte:
		raw = append(json.RawMessage(nil), v...)
	default:
		b, err := json.Marshal(v)
		if err != nil {
			return domain.Event{}, domain.WrapError(domain.ErrInternal, "failed to encode event payload", err)
		}
		raw = b
	}

	h.mu.Lock()
	h.nextID++
	ev := domain.Event{
		ID:        h.nextID,
		Type:      eventType,
		Timestamp: time.Now().UTC(),
		Data:      raw,
	}
	if len(h.ring) < h.bufSize {
		h.ring = append(h.ring, ev)
	} else {
		copy(h.ring, h.ring[1:])
		h.ring[len(h.ring)-1] = ev
	}

	oldestID := h.ring[0].ID
	latestID := ev.ID
	for _, sub := range h.subs {
		select {
		case sub.ch <- ev:
		default:
			// Slow consumer: drain oldest unread item and push resync marker if possible.
			select {
			case <-sub.ch:
			default:
			}
			resyncData, _ := json.Marshal(domain.ResyncPayload{
				Reason:        "subscriber_lag",
				OldestEventID: oldestID,
				LatestEventID: latestID,
			})
			select {
			case sub.ch <- domain.Event{
				ID:        latestID,
				Type:      domain.EventResync,
				Timestamp: time.Now().UTC(),
				Data:      resyncData,
			}:
			default:
			}
		}
	}
	h.mu.Unlock()

	return ev, nil
}

// Subscribe opens a sequenced event stream. When lastEventID > 0:
//   - If missed events remain in the ring buffer, they are replayed in order.
//   - If some of them are gone, or the id was not given out by this hub, a domain.EventResync event comes first.
func (h *Hub) Subscribe(ctx context.Context, lastEventID uint64) (Subscription, error) {
	h.mu.Lock()

	after := lastEventID
	if after == 0 {
		after = h.nextID
	}
	oldestID := h.nextID - uint64(len(h.ring)) + 1 // ids have no holes
	var backlog []domain.Event
	switch {
	case after > h.nextID || after+1 < oldestID:
		resyncData, _ := json.Marshal(domain.ResyncPayload{
			Reason:        "event_buffer_overflow",
			OldestEventID: oldestID,
			LatestEventID: h.nextID,
		})
		backlog = append(backlog, domain.Event{
			ID:        h.nextID,
			Type:      domain.EventResync,
			Timestamp: time.Now().UTC(),
			Data:      resyncData,
		})
	case after < h.nextID:
		backlog = append(backlog, h.ring[after+1-oldestID:]...)
	}

	chCap := subscriberChanCap
	if len(backlog)+16 > chCap {
		chCap = len(backlog) + 16
	}
	subCh := make(chan domain.Event, chCap)
	for _, ev := range backlog {
		subCh <- ev
	}

	h.nextSub++
	subID := h.nextSub
	h.subs[subID] = &subscriber{id: subID, ch: subCh}
	h.mu.Unlock()

	var once sync.Once
	cancel := func() {
		once.Do(func() {
			h.mu.Lock()
			if s, ok := h.subs[subID]; ok {
				delete(h.subs, subID)
				close(s.ch)
			}
			h.mu.Unlock()
		})
	}

	if ctx != nil {
		go func() {
			<-ctx.Done()
			cancel()
		}()
	}

	return Subscription{
		Events: subCh,
		Cancel: cancel,
		After:  after,
	}, nil
}

// LatestEventID returns the highest published event ID (0 if none).
func (h *Hub) LatestEventID() uint64 {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.nextID
}
