package httpapi_test

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

// A page that opens its stream anew says which event it saw last and gets what it missed, also when nothing had
// happened before it went away.
func TestEventStreamGoesOnWhereAPageLeftIt(t *testing.T) {
	hub := events.NewHub(4)
	srv := httptest.NewServer(httpapi.NewServer(
		kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Events: hub}),
		httpapi.Options{DataDir: t.TempDir(), APIToken: "test-token", EventHub: hub},
	))
	t.Cleanup(srv.Close)

	open := func(query, header string) func() apitypes.SSEEventDTO {
		t.Helper()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		t.Cleanup(cancel)
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/v1/events"+query, nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set(httpapi.TokenHeaderName, "test-token")
		if header != "" {
			req.Header.Set("Last-Event-ID", header)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil || resp.StatusCode != http.StatusOK {
			t.Fatalf("open the stream: %v %v", resp, err)
		}
		t.Cleanup(func() { _ = resp.Body.Close() })
		lines := bufio.NewScanner(resp.Body)
		return func() apitypes.SSEEventDTO {
			t.Helper()
			id, kind := "", ""
			for lines.Scan() {
				field, value, _ := strings.Cut(lines.Text(), ": ")
				switch field {
				case "id":
					id = value
				case "event":
					kind = value
				case "data":
					var ev apitypes.SSEEventDTO
					if err := json.Unmarshal([]byte(value), &ev); err != nil {
						t.Fatalf("data of %s: %v", kind, err)
					}
					if fmt.Sprint(ev.ID) != id || ev.Type != kind {
						t.Fatalf("the frame says %s %s, its data %d %s", id, kind, ev.ID, ev.Type)
					}
					return ev
				}
			}
			t.Fatalf("the stream ended: %v", lines.Err())
			return apitypes.SSEEventDTO{}
		}
	}
	publish := func() uint64 {
		t.Helper()
		ev, err := hub.Publish(context.Background(), domain.EventVaultAsset, map[string]any{"op": "updated"})
		if err != nil {
			t.Fatal(err)
		}
		return ev.ID
	}

	quiet := open("", "")()
	if quiet.Type != string(domain.EventStreamOpen) || quiet.ID != hub.LatestEventID() {
		t.Fatalf("a stream begins with %+v, want %s at %d", quiet, domain.EventStreamOpen, hub.LatestEventID())
	}
	first, second := publish(), publish()

	next := open(fmt.Sprintf("?since=%d", quiet.ID), "")
	if got := next(); got.Type != string(domain.EventStreamOpen) || got.ID != quiet.ID {
		t.Fatalf("the stream goes on from %+v, want %d", got, quiet.ID)
	}
	if a, b := next(), next(); a.ID != first || b.ID != second {
		t.Fatalf("missed events = %d, %d, want %d, %d", a.ID, b.ID, first, second)
	}
	third := publish()
	if got := next(); got.ID != third {
		t.Fatalf("live event = %d, want %d", got.ID, third)
	}

	// A browser that reconnects by itself repeats the address and sends the newer id in the header.
	again := open(fmt.Sprintf("?since=%d", quiet.ID), fmt.Sprint(second))
	if _, got := again(), again(); got.ID != third {
		t.Fatalf("after a reconnect: %d, want only %d", got.ID, third)
	}

	// Too much was missed: the page is told to load again.
	for range 4 {
		publish()
	}
	late := open(fmt.Sprintf("?since=%d", quiet.ID), "")
	if _, got := late(), late(); got.Type != string(domain.EventResync) {
		t.Fatalf("after %d events: %s, want a resync", 7, got.Type)
	}
}
