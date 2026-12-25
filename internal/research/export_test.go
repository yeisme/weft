package research

import (
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/webpage"
)

// NewFetcherWithTransportForTest builds a Fetcher on a test's own transport, such as that of an httptest.Server. The reader
// refuses addresses such as 127.0.0.1 whatever carries the request, so a test server goes by an invented name while it
// passes through. None of this is in the program.
func NewFetcherWithTransportForTest(rt http.RoundTripper) *Fetcher {
	local := &localNames{next: rt, byName: map[string]string{}}
	client := &http.Client{Timeout: DefaultTimeout, Transport: local}
	return &Fetcher{reader: webpage.New(webpage.Options{Client: client}), rename: local.invent, restore: local.restore}
}

type localNames struct {
	next   http.RoundTripper
	mu     sync.Mutex
	byName map[string]string // invented host to the server's own host and port
}

// invent is the address the reader is given for a test server. Any other address stays as it is.
func (l *localNames) invent(address string) string {
	u, err := url.Parse(strings.TrimSpace(address))
	if err != nil || u.Scheme != "http" && u.Scheme != "https" {
		return address
	}
	if ip := net.ParseIP(u.Hostname()); ip == nil || webpage.PublicIP(ip) {
		return address
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	name := fmt.Sprintf("server-%d.test", len(l.byName)+1)
	for known, host := range l.byName {
		if host == u.Host {
			name = known
		}
	}
	l.byName[name], u.Host = u.Host, name
	return u.String()
}

// restore is the address the test knows, for one the reader gave back.
func (l *localNames) restore(address string) string {
	l.mu.Lock()
	defer l.mu.Unlock()
	for name, host := range l.byName {
		address = strings.Replace(address, "//"+name, "//"+host, 1)
	}
	return address
}

func (l *localNames) RoundTrip(req *http.Request) (*http.Response, error) {
	l.mu.Lock()
	host, invented := l.byName[req.URL.Host]
	l.mu.Unlock()
	if !invented {
		return l.next.RoundTrip(req)
	}
	out := req.Clone(req.Context())
	out.URL.Host, out.Host = host, host
	resp, err := l.next.RoundTrip(out)
	if resp != nil {
		resp.Request = req // the reader goes on from the name it knows
	}
	return resp, err
}

// NewFetcherWithReaderForTest builds a Fetcher on a test's own reader.
func NewFetcherWithReaderForTest(r webpage.Reader) *Fetcher { return &Fetcher{reader: r} }

// SetLinkClock replaces the clock of a runner that has no runs yet.
func SetLinkClock(r *LinkRunner, c interface {
	Now() time.Time
	After(time.Duration) <-chan time.Time
}) {
	r.clock = c
}
