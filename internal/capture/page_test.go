package capture_test

import (
	"context"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

// shelf is a library of its own and an invented web whose host names exist only here.
type shelf struct {
	t      *testing.T
	vault  *ingest.Service
	svc    *capture.Service
	routes map[string]func(http.ResponseWriter, *http.Request)
	mu     sync.Mutex
	asked  []string
}

func newShelf(t *testing.T) *shelf {
	t.Helper()
	vault, err := ingest.NewService(context.Background(), ingest.Config{VaultDir: filepath.Join(t.TempDir(), "vault")})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { vault.Close() })
	s := &shelf{t: t, vault: vault, routes: map[string]func(http.ResponseWriter, *http.Request){}}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		s.asked = append(s.asked, r.Host+r.URL.Path)
		handler := s.routes[r.Host+r.URL.Path]
		s.mu.Unlock()
		if handler == nil {
			http.NotFound(w, r)
			return
		}
		handler(w, r)
	}))
	t.Cleanup(server.Close)
	client := &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, server.Listener.Addr().String())
	}}}
	s.svc = capture.NewServiceWithReader(vault, webpage.New(webpage.Options{Client: client, Clock: &hurriedClock{}}))
	return s
}

// hurriedClock jumps to the end of each wait between two requests to one host.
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

func (s *shelf) page(address string, status int, body string) {
	s.routes[address] = func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}
}

func (s *shelf) picture(address string, c color.Color) {
	s.routes[address] = func(w http.ResponseWriter, _ *http.Request) {
		img := image.NewRGBA(image.Rect(0, 0, 640, 400))
		for x := range 640 {
			for y := range 400 {
				img.Set(x, y, c)
			}
		}
		w.Header().Set("Content-Type", "image/png")
		_ = png.Encode(w, img)
	}
}

func (s *shelf) content(a domain.Asset) string {
	s.t.Helper()
	f, _, err := s.vault.OpenContent(context.Background(), a.ID, "original")
	if err != nil {
		s.t.Fatal(err)
	}
	defer f.Close()
	raw, _ := io.ReadAll(f)
	return string(raw)
}

func (s *shelf) stored(id string) domain.Asset {
	s.t.Helper()
	if err := s.vault.WaitIdle(context.Background()); err != nil {
		s.t.Fatal(err)
	}
	a, err := s.vault.GetAsset(context.Background(), id)
	if err != nil {
		s.t.Fatal(err)
	}
	return a
}

func (s *shelf) count() int {
	s.t.Helper()
	var n int
	if err := s.vault.Store().DB().QueryRow(`SELECT count(*) FROM assets WHERE deleted_at IS NULL`).Scan(&n); err != nil {
		s.t.Fatal(err)
	}
	return n
}

const essay = `<!doctype html><html lang="en"><head><title>Paper that lasts | Fieldnote</title>
<meta property="og:site_name" content="Fieldnote"><meta name="description" content="Why some prints survive a century.">
<meta property="og:image" content="/cover.png"><meta property="article:published_time" content="2026-03-04T08:30:00Z">
<meta name="author" content="Mara Lindqvist"></head><body><nav><a href="/">Home</a></nav><article><h1>Paper that lasts</h1>
<p>Cotton paper keeps its colour because it holds no lignin. Read about <a href="/sizing">sizing</a> next.</p>
<p>Store prints flat, in a drawer, away from the window.</p></article><footer>Copyright</footer></body></html>`

func TestCaptureURLMakesACardWithItsCover(t *testing.T) {
	s := newShelf(t)
	s.page("field.test/paper", 200, essay)
	s.picture("field.test/cover.png", color.RGBA{200, 120, 40, 255})
	res, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://field.test/paper?utm_source=x", Note: "for the archive project", AutoTag: true})
	if err != nil {
		t.Fatal(err)
	}
	a := res.Asset
	if !res.Fetched || res.FetchNote != "" || res.Deduplicated || a.Title != "Paper that lasts" || a.SourceURL != "http://field.test/paper" ||
		a.SourceType != domain.SourceWeb || a.SourceLabel != "field.test" || a.Summary != "Why some prints survive a century." {
		t.Fatalf("%+v note %q", a, res.FetchNote)
	}
	if a.Blob == nil || a.Blob.Preview != domain.PreviewReady || a.Blob.PreviewWidth != 640 {
		t.Fatalf("no cover: %+v", a.Blob)
	}
	want := "# Paper that lasts\n\nSource: http://field.test/paper\n\nBy Mara Lindqvist · Published 2026-03-04\n\n> for the archive project\n\n" +
		"Cotton paper keeps its colour because it holds no lignin. Read about [sizing](http://field.test/sizing) next.\n\n" +
		"Store prints flat, in a drawer, away from the window."
	if got := s.content(a); got != want {
		t.Fatalf("content:\n%s\nwant:\n%s", got, want)
	}
	if stored := s.stored(a.ID); !strings.HasPrefix(stored.Excerpt, "Cotton paper keeps its colour") || strings.Contains(stored.Excerpt, "](") ||
		stored.Blob.Preview != domain.PreviewReady || !stored.Blob.HasText {
		t.Fatalf("excerpt %q, preview %q", stored.Excerpt, stored.Blob.Preview)
	}
}

func TestAChineseCardSpeaksChinese(t *testing.T) {
	s := newShelf(t)
	s.page("note.test/a", 200, `<html lang="zh-CN"><head><title>纸张笔记</title><meta name="author" content="青山"></head><body><article><h1>纸张笔记</h1>
<time datetime="2026-02-11">2月11日</time><p>棉纸不含木质素，所以颜色保存得久。</p></article></body></html>`)
	res, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://note.test/a"})
	if err != nil {
		t.Fatal(err)
	}
	if got := s.content(res.Asset); !strings.Contains(got, "作者：青山 · 发布于 2026-02-11") {
		t.Fatal(got)
	}
}

func TestTheSameAddressIsSavedOnce(t *testing.T) {
	s := newShelf(t)
	s.page("field.test/paper", 200, essay)
	s.page("xn--bcher-kva.test/%C3%BCber", 200, essay)
	s.page("xn--bcher-kva.test/über", 200, essay)
	first, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://field.test/paper"})
	if err != nil {
		t.Fatal(err)
	}
	for _, again := range []string{"http://field.test/paper", "HTTP://Field.Test:80/paper?utm_medium=x#part", "http://field.test/paper?share_token=1"} {
		res, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: again})
		if err != nil || !res.Deduplicated || res.Asset.ID != first.Asset.ID {
			t.Fatalf("%s: %+v, %v", again, res.Asset.ID, err)
		}
	}
	// An address written with its own letters is the same as the escaped one.
	one, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://bücher.test/über"})
	if err != nil {
		t.Fatal(err)
	}
	two, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://xn--bcher-kva.test/%c3%bcber"})
	if err != nil || !two.Deduplicated || two.Asset.ID != one.Asset.ID {
		t.Fatalf("%+v %v", two, err)
	}
	if s.count() != 2 {
		t.Fatalf("%d assets", s.count())
	}
	// Another page of the same site is another card, and a deleted card does not count.
	other, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://field.test/paper?page=2"})
	if err != nil || other.Deduplicated {
		t.Fatalf("%+v %v", other, err)
	}
	if err := s.vault.Store().DeleteAsset(context.Background(), first.Asset.ID, 0); err != nil {
		t.Fatal(err)
	}
	fresh, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://field.test/paper"})
	if err != nil || fresh.Deduplicated || fresh.Asset.ID == first.Asset.ID {
		t.Fatalf("%+v %v", fresh, err)
	}
}

func TestSavingOneLinkTwiceAtOnceMakesOneCard(t *testing.T) {
	s := newShelf(t)
	page := webpage.Page{URL: "http://field.test/x", Host: "field.test", Title: "One", Text: "Words."}
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.svc.SavePage(context.Background(), page, apitypes.CaptureURLRequest{}); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if s.count() != 1 {
		t.Fatalf("%d cards", s.count())
	}
}

func TestAPageThatCannotBeReadIsKeptAsABookmark(t *testing.T) {
	signIn := `<title>Sign in</title><main><h1>Sign in</h1><form><input type="password"></form></main>`
	cases := []struct {
		name, request string
		status        int
		body          string
		zh, en        string
	}{
		{name: "sign in", status: 200, body: signIn, zh: "这个网页要登录后才能看到内容", en: "This page can only be read after signing in"},
		{name: "missing", status: 404, body: "<p>gone</p>", zh: "这个网页已经不存在了", en: "This page is no longer there"},
		{name: "refused", status: 403, body: "<p>no</p>", zh: "网站拒绝了访问", en: "The site refused to show this page"},
		{name: "down", status: 502, body: "<p>oops</p>", zh: "暂时打不开这个网页", en: "This page could not be reached"},
		{name: "scripts", status: 200, body: `<div id="root"></div><noscript>Please enable JavaScript.</noscript><script src="/a.js"></script>`,
			zh: "这个网页的内容要靠脚本加载", en: "This page builds its content with scripts"},
	}
	for _, c := range cases {
		for _, lang := range []string{"zh", "en"} {
			t.Run(c.name+" "+lang, func(t *testing.T) {
				s := newShelf(t)
				s.page("site.test/deep/page", c.status, c.body)
				req := apitypes.CaptureURLRequest{URL: "http://site.test/deep/page"}
				ctx, want := capture.WithLocale(context.Background(), "en-US"), c.en+", so only the link was saved."
				if lang == "zh" { // Studio is Chinese unless somebody says otherwise
					ctx, want = context.Background(), c.zh+"，只保存了链接。"
				}
				res, err := s.svc.CaptureURL(ctx, req)
				if err != nil {
					t.Fatal(err)
				}
				if res.Fetched || res.FetchNote != want {
					t.Fatalf("fetched %v, note %q, want %q", res.Fetched, res.FetchNote, want)
				}
				if got := s.content(res.Asset); !strings.Contains(got, want) || !strings.Contains(got, "Source: http://site.test/deep/page") ||
					strings.Contains(got, "password") {
					t.Fatalf("content:\n%s", got)
				}
				if stored := s.stored(res.Asset.ID); stored.Excerpt != want {
					t.Fatalf("excerpt %q", stored.Excerpt)
				}
				if res.Asset.Title != "site.test/deep/page" {
					t.Fatalf("title %q", res.Asset.Title)
				}
			})
		}
	}
}

func TestAForbiddenAddressIsAnError(t *testing.T) {
	s := newShelf(t)
	s.routes["site.test/go"] = func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "http://127.0.0.1/admin", http.StatusFound)
	}
	for _, address := range []string{"http://127.0.0.1/", "http://169.254.169.254/latest/", "file:///etc/passwd", "http://site.test/go"} {
		_, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: address})
		var api *domain.APIError
		if !errors.As(err, &api) || api.Code != domain.ErrForbiddenOrigin {
			t.Errorf("%s: %v", address, err)
		}
		if _, err := s.svc.CaptureRefresh(context.Background(), address, "x"); !errors.As(err, &api) || api.Code != domain.ErrForbiddenOrigin {
			t.Errorf("refresh %s: %v", address, err)
		}
	}
	if s.count() != 0 {
		t.Fatal("something was saved")
	}
}

func TestASnapshotNeedsNoNetworkButForTheCover(t *testing.T) {
	s := newShelf(t)
	s.picture("field.test/cover.png", color.RGBA{10, 90, 200, 255})
	res, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://field.test/paper", HTMLSnapshot: essay, Title: "My title"})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Fetched || res.Asset.Title != "My title" || !strings.Contains(s.content(res.Asset), "no lignin") || res.Asset.Blob.Preview != domain.PreviewReady {
		t.Fatalf("%+v", res)
	}
	if len(s.asked) != 1 || s.asked[0] != "field.test/cover.png" {
		t.Fatalf("requests %v", s.asked)
	}
}

func TestACoverThatFailsDoesNotFailTheSave(t *testing.T) {
	covers := map[string]func(http.ResponseWriter, *http.Request){
		"an error":      func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(500) },
		"not a picture": func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "<html>nope</html>") },
		"inside":        func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "http://10.0.0.1/c.png", 302) },
	}
	for name, cover := range covers {
		t.Run(name, func(t *testing.T) {
			s := newShelf(t)
			s.page("field.test/paper", 200, essay)
			s.routes["field.test/cover.png"] = cover
			res, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://field.test/paper"})
			if err != nil || !res.Fetched {
				t.Fatalf("%+v %v", res, err)
			}
			if stored := s.stored(res.Asset.ID); stored.Blob.Preview == domain.PreviewReady {
				t.Fatal("a cover out of nothing")
			}
		})
	}
}

// The research run reads pages itself and hands them over.
func TestSavePageStoresAPageReadElsewhere(t *testing.T) {
	s := newShelf(t)
	s.picture("field.test/cover.png", color.RGBA{10, 90, 200, 255})
	res, err := s.svc.SavePage(context.Background(), webpage.Page{URL: "http://field.test/p", FinalURL: "http://field.test/p2", Host: "field.test",
		Title: "Given", Text: "# Given\n\nBody text.", CoverURL: "http://field.test/cover.png"},
		apitypes.CaptureURLRequest{Tags: apitypes.FlexTagList{"reading"}})
	if err != nil {
		t.Fatal(err)
	}
	if got := s.content(res.Asset); got != "# Given\n\nSource: http://field.test/p\n\nBody text." || res.Asset.Blob.Preview != domain.PreviewReady {
		t.Fatalf("%q %q", got, res.Asset.Blob.Preview)
	}
	if _, err := s.svc.SavePage(context.Background(), webpage.Page{}, apitypes.CaptureURLRequest{}); err == nil {
		t.Fatal("a page without an address")
	}
}

func TestCaptureRefresh(t *testing.T) {
	s := newShelf(t)
	s.page("field.test/paper", 200, essay)
	r, err := s.svc.CaptureRefresh(context.Background(), "http://field.test/paper", "old")
	if err != nil {
		t.Fatal(err)
	}
	if !r.Fetched || r.Title != "Paper that lasts" || r.Summary != "Why some prints survive a century." || r.FetchNote != "" ||
		!strings.HasPrefix(r.Excerpt, "Paper that lasts\nCotton paper") && !strings.HasPrefix(r.Excerpt, "Cotton paper") ||
		strings.Contains(r.Excerpt, "](") || !strings.Contains(r.BodyMarkdown, "](http://field.test/sizing)") {
		t.Fatalf("%+v", r)
	}
	s.page("field.test/gone", 404, "<p>gone</p>")
	r, err = s.svc.CaptureRefresh(context.Background(), "http://field.test/gone", "旧的标题")
	if err != nil || r.Fetched || r.FetchNote != "这个网页已经不存在了，原来的内容没有改动。" || r.Summary != "" {
		t.Fatalf("%+v %v", r, err)
	}
}

// Cards from before pages had covers get theirs when the page is read again. A cover that is there stays.
func TestARefreshBringsTheCover(t *testing.T) {
	s := newShelf(t)
	s.page("field.test/paper", 200, essay)
	res, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://field.test/paper"})
	if err != nil || s.stored(res.Asset.ID).Blob.Preview == domain.PreviewReady {
		t.Fatalf("a cover without a picture: %+v %v", res.Asset.Blob, err)
	}
	s.picture("field.test/cover.png", color.RGBA{20, 120, 200, 255})
	r, err := s.svc.CaptureRefresh(context.Background(), "http://field.test/paper", res.Asset.Title)
	if err != nil {
		t.Fatal(err)
	}
	local := s.stored(res.Asset.ID)
	local.SourceType = domain.SourceLocal
	if s.svc.RefreshCover(context.Background(), local, r) {
		t.Fatal("a file of one's own got the picture of a web page")
	}
	if !s.svc.RefreshCover(context.Background(), s.stored(res.Asset.ID), r) || s.stored(res.Asset.ID).Blob.Preview != domain.PreviewReady {
		t.Fatalf("no cover after the refresh: %+v", s.stored(res.Asset.ID).Blob)
	}
	if s.svc.RefreshCover(context.Background(), s.stored(res.Asset.ID), r) {
		t.Fatal("the cover was replaced")
	}
}

// Secrets and local paths are taken out of what is saved, but not out of web addresses or code.
func TestACardKeepsItsAddressesAndCode(t *testing.T) {
	s := newShelf(t)
	key := "sk-" + "abcdefghijklmnop"
	s.page("docs.test/library/start", 200, `<article><h1>Setup</h1><p>See <a href="/home/guide/usr/setup">the guide</a> and
<a href="/dev/api">the API</a>.</p><pre>cat /etc/hosts
export API_KEY=plain</pre><pre>export API_KEY=`+key+`</pre><p>My key is `+key+` and my folder /Users/alice/work.</p></article>`)
	res, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: "http://docs.test/library/start"})
	if err != nil {
		t.Fatal(err)
	}
	got := s.content(res.Asset)
	for _, keep := range []string{"Source: http://docs.test/library/start", "(http://docs.test/home/guide/usr/setup)", "(http://docs.test/dev/api)",
		"cat /etc/hosts"} {
		if !strings.Contains(got, keep) {
			t.Errorf("%q was lost:\n%s", keep, got)
		}
	}
	for _, gone := range []string{key, "/Users/alice"} {
		if strings.Contains(got, gone) || strings.Contains(res.Asset.Summary+res.Asset.Excerpt, gone) {
			t.Errorf("%q was saved:\n%s\n%s", gone, got, res.Asset.Excerpt)
		}
	}
}

// A link is worth keeping before its page can be read. When it can, the text, the title and the cover come to the same card.
func TestAPageThatOpensLaterFillsItsCard(t *testing.T) {
	ctx := context.Background()
	for name, read := range map[string]func(*shelf, domain.Asset) domain.Asset{
		"saved again": func(s *shelf, _ domain.Asset) domain.Asset {
			res, err := s.svc.CaptureURL(ctx, apitypes.CaptureURLRequest{URL: "http://field.test/paper"})
			if err != nil || !res.Deduplicated {
				s.t.Fatalf("%+v %v", res, err)
			}
			return res.Asset
		},
		"read again": func(s *shelf, a domain.Asset) domain.Asset {
			r, err := s.svc.CaptureRefresh(ctx, a.SourceURL, a.Title)
			if err != nil {
				s.t.Fatal(err)
			}
			full, filled := s.svc.Fill(ctx, a, r)
			if !filled || !s.svc.RefreshCover(ctx, full, r) {
				s.t.Fatalf("filled %v", filled)
			}
			return full
		},
	} {
		t.Run(name, func(t *testing.T) {
			s := newShelf(t)
			s.page("field.test/paper", 502, "<p>oops</p>")
			first, err := s.svc.CaptureURL(ctx, apitypes.CaptureURLRequest{URL: "http://field.test/paper", Tags: []string{"paper"}, Note: "for the poster"})
			if err != nil || first.Fetched {
				t.Fatalf("%+v %v", first, err)
			}
			s.page("field.test/paper", 200, essay)
			s.picture("field.test/cover.png", color.RGBA{20, 120, 200, 255})
			full := s.stored(read(s, first.Asset).ID)
			if full.ID != first.Asset.ID || s.count() != 1 || full.Title != "Paper that lasts" || full.Blob.Preview != domain.PreviewReady {
				t.Fatalf("%d cards, %+v", s.count(), full)
			}
			if text := s.content(full); !strings.Contains(text, "Cotton paper keeps its colour") || strings.Contains(text, "只保存了链接") || strings.Contains(full.Excerpt, "只保存了链接") {
				t.Fatalf("excerpt %q, content:\n%s", full.Excerpt, text)
			}
			if full.Note != "for the poster" || !slices.ContainsFunc(full.Tags, func(t domain.AssetTag) bool { return t.Key() == "paper" }) {
				t.Fatalf("note %q, tags %v", full.Note, full.Tags)
			}
		})
	}
}

func TestFillingACardKeepsWhatIsInIt(t *testing.T) {
	ctx, s := context.Background(), newShelf(t)
	s.page("field.test/paper", 502, "<p>oops</p>")
	link, err := s.svc.CaptureURL(ctx, apitypes.CaptureURLRequest{URL: "http://field.test/paper", Title: "Paper for the poster"})
	if err != nil {
		t.Fatal(err)
	}
	s.page("field.test/paper", 200, essay)
	again, err := s.svc.CaptureURL(ctx, apitypes.CaptureURLRequest{URL: "http://field.test/paper"})
	if err != nil || again.Asset.Title != "Paper for the poster" || !strings.Contains(s.content(again.Asset), "Cotton paper") {
		t.Fatalf("title %q %v", again.Asset.Title, err)
	}
	// A card that has its text is left alone, whatever the page says by now.
	before := s.stored(link.Asset.ID)
	s.page("field.test/paper", 200, "<title>Moved</title><article><h1>Moved</h1><p>"+strings.Repeat("Something else entirely. ", 20)+"</p></article>")
	if _, err := s.svc.CaptureURL(ctx, apitypes.CaptureURLRequest{URL: "http://field.test/paper"}); err != nil {
		t.Fatal(err)
	}
	if after := s.stored(link.Asset.ID); after.Revision != before.Revision || after.BlobSHA256 != before.BlobSHA256 {
		t.Fatalf("changed from %d to %d", before.Revision, after.Revision)
	}
}

// The refresh route knows that a card still has no real title when it is the host and path of its address.
func TestABookmarkIsNamedAfterItsHostAndPath(t *testing.T) {
	s := newShelf(t)
	for _, address := range []string{"http://gone.test/", "http://www.gone.test/", "http://gone.test/a/b/", "http://gone.test/a/b"} {
		res, err := s.svc.CaptureURL(context.Background(), apitypes.CaptureURLRequest{URL: address, Excerpt: address})
		if err != nil {
			t.Fatal(err)
		}
		u, err := capture.ValidatePublicURL(res.Asset.SourceURL)
		if err != nil {
			t.Fatal(err)
		}
		if want := strings.TrimPrefix(u.Hostname(), "www.") + strings.TrimSuffix(u.Path, "/"); res.Asset.Title != want {
			t.Errorf("%s: title %q, want %q", address, res.Asset.Title, want)
		}
	}
}
