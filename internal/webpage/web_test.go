package webpage_test

import (
	"context"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/webpage"
)

// inventedWeb serves host names that exist only in these tests. Every request goes to one local server, which answers by
// host and path and remembers what was asked for.
type inventedWeb struct {
	t      *testing.T
	mu     sync.Mutex
	routes map[string]http.HandlerFunc
	asked  []string
	server *httptest.Server
}

func newWeb(t *testing.T) *inventedWeb {
	t.Helper()
	w := &inventedWeb{t: t, routes: map[string]http.HandlerFunc{}}
	w.server = httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		w.mu.Lock()
		w.asked = append(w.asked, r.Host+r.URL.RequestURI())
		handler := w.routes[r.Host+r.URL.Path]
		w.mu.Unlock()
		if handler == nil {
			http.NotFound(rw, r)
			return
		}
		handler(rw, r)
	}))
	t.Cleanup(w.server.Close)
	return w
}

func (w *inventedWeb) handle(address string, h http.HandlerFunc) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.routes[address] = h
}

// serve answers with a fixed body. contentType may be empty.
func (w *inventedWeb) serve(address, contentType, body string) {
	w.status(address, http.StatusOK, contentType, body)
}

func (w *inventedWeb) html(address, body string) {
	w.serve(address, "text/html; charset=utf-8", body)
}

func (w *inventedWeb) status(address string, code int, contentType, body string) {
	w.handle(address, func(rw http.ResponseWriter, _ *http.Request) {
		if contentType != "" {
			rw.Header().Set("Content-Type", contentType)
		} else {
			rw.Header()["Content-Type"] = nil
		}
		rw.WriteHeader(code)
		_, _ = io.WriteString(rw, body)
	})
}

func (w *inventedWeb) redirect(address, to string) {
	w.handle(address, func(rw http.ResponseWriter, r *http.Request) { http.Redirect(rw, r, to, http.StatusFound) })
}

// requests lists what reached the server, as host and path.
func (w *inventedWeb) requests() []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return slices.Clone(w.asked)
}

func (w *inventedWeb) askedFor(host string) bool {
	return slices.ContainsFunc(w.requests(), func(s string) bool { return strings.HasPrefix(s, host) })
}

func (w *inventedWeb) client() *http.Client {
	return &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, w.server.Listener.Addr().String())
	}}}
}

func (w *inventedWeb) reader() webpage.Reader {
	return webpage.New(webpage.Options{Client: w.client(), Clock: &hurriedClock{}})
}

// read reads one address and fails the test on an error.
func (w *inventedWeb) read(address string, opt ...webpage.ReadOptions) webpage.Page {
	w.t.Helper()
	var o webpage.ReadOptions
	if len(opt) > 0 {
		o = opt[0]
	}
	p, err := w.reader().Read(context.Background(), address, o)
	if err != nil {
		w.t.Fatalf("Read(%s): %v", address, err)
	}
	return p
}

// hurriedClock never makes anybody wait: time jumps to the end of each wait.
type hurriedClock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *hurriedClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *hurriedClock) After(d time.Duration) <-chan time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
	ch := make(chan time.Time, 1)
	ch <- c.now
	return ch
}

// article is a page long enough to be read as one, for tests about something else.
func article(title, body string) string {
	return `<!doctype html><html><head><title>` + title + `</title></head><body><main><h1>` + title + `</h1><p>` + body +
		`</p></main></body></html>`
}

const prose = "The studio keeps a shelf of specimens and prints. Each one is filed with the reason it was kept, so that a later " +
	"project can find it again by what it does rather than by its name."
