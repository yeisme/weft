package webpage_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/webpage"
)

// manualClock is turned by hand. asked receives the length of every wait that begins.
type manualClock struct {
	mu      sync.Mutex
	now     time.Time
	waiting map[chan time.Time]time.Time
	asked   chan time.Duration
}

func newManualClock() *manualClock {
	return &manualClock{waiting: map[chan time.Time]time.Time{}, asked: make(chan time.Duration, 16)}
}

func (c *manualClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *manualClock) After(d time.Duration) <-chan time.Time {
	c.mu.Lock()
	ch := make(chan time.Time, 1)
	c.waiting[ch] = c.now.Add(d)
	c.mu.Unlock()
	c.asked <- d
	return ch
}

func (c *manualClock) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
	for ch, at := range c.waiting {
		if !at.After(c.now) {
			ch <- c.now
			delete(c.waiting, ch)
		}
	}
}

func TestTwoRequestsToOneHostKeepTheirDistance(t *testing.T) {
	w := newWeb(t)
	for _, path := range []string{"/1", "/2", "/3"} {
		w.html("site.test"+path, article("Page "+path, prose))
	}
	w.html("elsewhere.test/1", article("Elsewhere", prose))
	clock := newManualClock()
	r := webpage.New(webpage.Options{Client: w.client(), Clock: clock})
	done := make(chan webpage.Page, 4)
	read := func(address string) {
		go func() {
			p, err := r.Read(context.Background(), address, webpage.ReadOptions{})
			if err != nil {
				t.Error(err)
			}
			done <- p
		}()
	}
	read("http://site.test/1")
	<-done
	read("http://elsewhere.test/1") // another host does not wait
	<-done
	waits := func() time.Duration {
		select {
		case d := <-clock.asked:
			return d
		case <-time.After(2 * time.Second):
			t.Fatal("the reader did not wait")
			return 0
		}
	}
	read("http://site.test/2")
	if d := waits(); d != 300*time.Millisecond {
		t.Fatalf("asked to wait %v", d)
	}
	clock.advance(299 * time.Millisecond)
	select {
	case <-done:
		t.Fatal("the second request did not wait its turn")
	case <-time.After(30 * time.Millisecond):
	}
	if got := len(w.requests()); got != 2 {
		t.Fatalf("%d requests after 299 ms: %v", got, w.requests())
	}
	clock.advance(time.Millisecond)
	<-done
	// Cancelling while waiting returns at once.
	ctx, cancel := context.WithCancel(context.Background())
	failed := make(chan error, 1)
	go func() {
		_, err := r.Read(ctx, "http://site.test/3", webpage.ReadOptions{})
		failed <- err
	}()
	waits()
	cancel()
	select {
	case err := <-failed:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(100 * time.Millisecond):
		t.Fatal("still waiting after the cancel")
	}
}

// At most three pages are read at once, and two of one host.
func TestReadsAtOnceAreLimited(t *testing.T) {
	cases := map[string]struct {
		addresses []string
		atOnce    int
	}{
		"one host":    {[]string{"a.test/1", "a.test/2", "a.test/3"}, 2},
		"many hosts":  {[]string{"a.test/1", "b.test/1", "c.test/1", "d.test/1", "e.test/1"}, 3},
		"two on each": {[]string{"a.test/1", "a.test/2", "b.test/1", "b.test/2"}, 3},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			w := newWeb(t)
			arrived := make(chan struct{}, len(c.addresses))
			release := make(chan struct{})
			for _, address := range c.addresses {
				w.handle(address, func(rw http.ResponseWriter, _ *http.Request) {
					arrived <- struct{}{}
					<-release
					rw.Header().Set("Content-Type", "text/html")
					_, _ = io.WriteString(rw, article("Page", prose))
				})
			}
			r := w.reader()
			var wg sync.WaitGroup
			for _, address := range c.addresses {
				wg.Add(1)
				go func() {
					defer wg.Done()
					if p, err := r.Read(context.Background(), "http://"+address, webpage.ReadOptions{}); err != nil || p.Notice != "" {
						t.Error(p.Notice, err)
					}
				}()
			}
			for range c.atOnce {
				<-arrived
			}
			select {
			case <-arrived:
				t.Errorf("more than %d at once", c.atOnce)
			case <-time.After(30 * time.Millisecond):
			}
			close(release)
			wg.Wait()
			if got := len(w.requests()); got != len(c.addresses) {
				t.Errorf("%d requests", got)
			}
		})
	}
}
