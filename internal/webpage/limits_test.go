package webpage_test

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"context"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/webpage"
)

// A small gzip that unpacks to gigabytes stops at the limit: the limit counts what comes out.
func TestAGzipBombStopsAtTheLimit(t *testing.T) {
	w := newWeb(t)
	w.handle("bomb.test/", func(rw http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") || strings.Contains(r.Header.Get("Accept-Encoding"), "br") {
			t.Errorf("Accept-Encoding = %q", r.Header.Get("Accept-Encoding"))
		}
		rw.Header().Set("Content-Type", "text/html; charset=utf-8")
		rw.Header().Set("Content-Encoding", "gzip")
		z := gzip.NewWriter(rw)
		_, _ = io.WriteString(z, "<title>Endless</title><main><h1>Endless</h1><p>")
		chunk := bytes.Repeat([]byte("word "), 13000)
		for i := 0; i < 1<<15; i++ { // two gigabytes, if anyone were to read them
			if _, err := z.Write(chunk); err != nil {
				return
			}
		}
	})
	p := w.read("http://bomb.test/")
	if !p.Truncated || !p.OK() || p.Title != "Endless" || utf8.RuneCountInString(p.Text) > webpage.MaxText {
		t.Fatalf("truncated %v, notice %q, %d runes", p.Truncated, p.Notice, utf8.RuneCountInString(p.Text))
	}
}

func TestCompressedBodies(t *testing.T) {
	body := article("Packed", prose)
	pack := func(newWriter func(io.Writer) io.WriteCloser) string {
		var b bytes.Buffer
		z := newWriter(&b)
		_, _ = io.WriteString(z, body)
		_ = z.Close()
		return b.String()
	}
	encodings := map[string]string{
		"gzip":    pack(func(w io.Writer) io.WriteCloser { return gzip.NewWriter(w) }),
		"deflate": pack(func(w io.Writer) io.WriteCloser { return zlib.NewWriter(w) }),
		"br":      "\x1b\x03\x00\x00 not really brotli",
		"zstd":    "\x28\xb5\x2f\xfd",
	}
	encodings["deflate, without the zlib wrapper"] = pack(func(w io.Writer) io.WriteCloser {
		z, _ := flate.NewWriter(w, flate.BestCompression)
		return z
	})
	for name, data := range encodings {
		t.Run(name, func(t *testing.T) {
			w := newWeb(t)
			w.handle("zip.test/", func(rw http.ResponseWriter, _ *http.Request) {
				rw.Header().Set("Content-Type", "text/html")
				encoding, _, _ := strings.Cut(name, ",")
				rw.Header().Set("Content-Encoding", encoding)
				_, _ = io.WriteString(rw, data)
			})
			p := w.read("http://zip.test/")
			if name == "br" || name == "zstd" {
				if p.Notice != webpage.NoticeUnsupported || p.Text != "" {
					t.Fatalf("notice %q, text %q", p.Notice, p.Text)
				}
			} else if p.Title != "Packed" || p.Notice != "" {
				t.Fatalf("notice %q, title %q", p.Notice, p.Title)
			}
		})
	}
}

func TestLongAndLargePages(t *testing.T) {
	w := newWeb(t)
	w.html("big.test/long", "<title>Long</title><main><h1>Long</h1>"+strings.Repeat("<p>"+prose+"</p>\n", 40000)+"</main>")
	p := w.read("http://big.test/long")
	if !p.Truncated || p.Notice != "" || p.Title != "Long" || !strings.Contains(p.Text, "specimens") {
		t.Fatalf("a long page: truncated %v, notice %q", p.Truncated, p.Notice)
	}
	if n := utf8.RuneCountInString(p.Text); n > webpage.MaxText {
		t.Fatalf("%d runes", n)
	}
	// The download is cut even when the text itself is short.
	w.html("big.test/padded", article("Padded", prose)+"<script>/*"+strings.Repeat("x", 5<<20)+"*/</script>")
	if p := w.read("http://big.test/padded"); !p.Truncated || p.Notice != "" || !strings.Contains(p.Text, "specimens") {
		t.Fatalf("a padded page: truncated %v, notice %q", p.Truncated, p.Notice)
	}
	w.html("big.test/short", article("Short", prose))
	if p := w.read("http://big.test/short"); p.Truncated {
		t.Fatal("a short page is marked as cut")
	}
}

func TestFilesTooLargeOrUnreadable(t *testing.T) {
	cases := []struct {
		name, kind string
		declared   int // Content-Length, 0 to send without one
		sent       int
		want       string
	}{
		{"a PDF that says it is huge", "application/pdf", 30 << 20, 5, webpage.NoticeTooLarge},
		{"a PDF that turns out huge", "application/pdf", 0, 21 << 20, webpage.NoticeTooLarge},
		{"a film", "video/mp4", 100 << 20, 5, webpage.NoticeTooLarge},
		{"a short clip", "video/mp4", 0, 5, webpage.NoticeUnsupported},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newWeb(t)
			w.handle("files.test/f", func(rw http.ResponseWriter, _ *http.Request) {
				rw.Header().Set("Content-Type", c.kind)
				if c.declared > 0 {
					rw.Header().Set("Content-Length", strconv.Itoa(c.declared))
				}
				start := "\x00\x00\x00\x18ftypmp42"
				if c.kind == "application/pdf" {
					start = "%PDF-1.4"
				}
				_, _ = io.WriteString(rw, start)
				for i := 0; i < c.sent/(64<<10); i++ {
					if _, err := rw.Write(make([]byte, 64<<10)); err != nil {
						return
					}
				}
			})
			if p := w.read("http://files.test/f"); p.Notice != c.want || p.Text != "" {
				t.Fatalf("notice %q, want %q", p.Notice, c.want)
			}
		})
	}
}

func TestCancellingASlowReadReturnsAtOnce(t *testing.T) {
	w := newWeb(t)
	started := make(chan struct{})
	w.handle("slow.test/", func(rw http.ResponseWriter, r *http.Request) {
		rw.Header().Set("Content-Type", "text/html")
		_, _ = io.WriteString(rw, "<title>Half</title><p>first part")
		rw.(http.Flusher).Flush()
		close(started)
		<-r.Context().Done()
	})
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		_, err := w.reader().Read(ctx, "http://slow.test/", webpage.ReadOptions{})
		done <- err
	}()
	<-started
	cancelled := time.Now()
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("err = %v", err)
		}
		if took := time.Since(cancelled); took > 100*time.Millisecond {
			t.Fatalf("took %v", took)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("still reading")
	}
}

// A snapshot is the page as the person's browser showed it: nothing is fetched, the text is UTF-8 whatever the page claims,
// and its scripts have run already.
func TestSnapshot(t *testing.T) {
	w := newWeb(t)
	snapshot := `<html><head><meta charset="gbk"><title>Seen in the browser</title></head><body><noscript>Please enable JavaScript.</noscript>
<div id="root"><main><h1>Seen in the browser</h1><p>` + "收藏的理由比名字更重要。" + prose + `</p></main></div><script src="/a.js"></script></body></html>`
	p := w.read("http://app.test/board#/card/7", webpage.ReadOptions{Snapshot: snapshot})
	if p.Notice != "" || !strings.Contains(p.Text, "收藏的理由比名字更重要。") || p.Title != "Seen in the browser" ||
		p.URL != "http://app.test/board#/card/7" {
		t.Fatalf("%+v", p)
	}
	signIn := `<title>Sign in</title><main><h1>Sign in</h1>` + signInForm + `</main>`
	if p := w.read("http://app.test/x", webpage.ReadOptions{Snapshot: signIn}); p.Notice != webpage.NoticeLogin || p.Text != "" {
		t.Fatalf("sign-in snapshot: %q %q", p.Notice, p.Text)
	}
	if p := w.read("http://app.test/x", webpage.ReadOptions{Snapshot: "<main><p>" + strings.Repeat("word ", 300000) + "</p></main>"}); !p.Truncated ||
		utf8.RuneCountInString(p.Text) > webpage.MaxText {
		t.Fatalf("a huge snapshot: truncated %v", p.Truncated)
	}
	if got := w.requests(); len(got) != 0 {
		t.Fatalf("something was requested: %v", got)
	}
}

// Browsers give up after 512 nested elements. The page is still read.
func TestVeryDeepNesting(t *testing.T) {
	w := newWeb(t)
	w.html("deep.test/", "<title>Deep</title><body>"+strings.Repeat("<div>", 4000)+"<p>Still here. "+prose+"</p>")
	p := w.read("http://deep.test/")
	if !strings.Contains(p.Text, "Still here.") || p.Title != "Deep" || p.Notice != "" {
		t.Fatalf("%+v", p)
	}
}
