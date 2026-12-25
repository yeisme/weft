package webpage

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	maxAtOnce  = 3
	maxPerHost = 2
	hostGap    = 300 * time.Millisecond
)

// Clock is how the reader waits between two requests to one host. Tests bring one they turn by hand.
type Clock interface {
	Now() time.Time
	After(time.Duration) <-chan time.Time
}

type realClock struct{}

func (realClock) Now() time.Time                         { return time.Now() }
func (realClock) After(d time.Duration) <-chan time.Time { return time.After(d) }

// gate lets a few reads run at once, and fewer of one host.
type gate struct {
	all   chan struct{}
	mu    sync.Mutex
	hosts map[string]chan struct{}
}

func newGate() *gate {
	return &gate{all: make(chan struct{}, maxAtOnce), hosts: map[string]chan struct{}{}}
}

// enter waits for a place: first one of the host's, then one of all. A read that waits for its host holds nothing.
func (g *gate) enter(ctx context.Context, host string) (leave func(), err error) {
	host = strings.ToLower(host)
	g.mu.Lock()
	mine := g.hosts[host]
	if mine == nil {
		mine = make(chan struct{}, maxPerHost)
		g.hosts[host] = mine
	}
	g.mu.Unlock()
	select {
	case mine <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	select {
	case g.all <- struct{}{}:
	case <-ctx.Done():
		<-mine
		return nil, ctx.Err()
	}
	return func() { <-g.all; <-mine }, nil
}

// pacer keeps two requests to one host apart, whoever makes them: a page, a redirect, a cover or robots.txt.
type pacer struct {
	clock Clock
	mu    sync.Mutex
	next  map[string]time.Time // the earliest moment of the next request, by host
}

func (p *pacer) wait(ctx context.Context, host string) error {
	p.mu.Lock()
	now := p.clock.Now()
	at := p.next[host]
	if at.Before(now) {
		at = now
	}
	p.next[host] = at.Add(hostGap)
	p.mu.Unlock()
	if at.After(now) {
		select {
		case <-p.clock.After(at.Sub(now)):
		case <-ctx.Done():
		}
	}
	return ctx.Err()
}

type pacedTransport struct {
	next http.RoundTripper
	pace *pacer
}

func (t pacedTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if err := t.pace.wait(req.Context(), strings.ToLower(req.URL.Hostname())); err != nil {
		return nil, err
	}
	resp, err := t.next.RoundTrip(req)
	if resp != nil && resp.Request == nil {
		resp.Request = req // a caller's own transport may leave this out, and it says where the answer came from
	}
	return resp, err
}
