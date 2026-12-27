package webpage_test

import (
	"context"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/webpage"
)

const signInForm = `<form action="/session" method="post"><label>Email<input type="email" name="email"></label>
<label>Password<input type="password" name="password"></label><button>Sign in</button></form>`

// longArticle is prose well past what a sign-in page or an empty shell would hold.
var longArticle = "<h1>A long walk through the archive</h1>" + strings.Repeat("<p>"+prose+"</p>", 6)

func TestNotices(t *testing.T) {
	cases := []struct {
		name   string
		status int
		kind   string // Content-Type, html when empty
		body   string
		want   string
		text   bool // some text is returned
	}{
		{name: "a plain article", body: article("Plain", prose), text: true},
		{name: "missing", status: 404, body: article("Not found", prose), want: webpage.NoticeMissing},
		{name: "gone", status: 410, body: article("Gone", prose), want: webpage.NoticeMissing},
		{name: "refused", status: 403, body: article("Forbidden", "Access denied."), want: webpage.NoticeBlocked},
		{name: "too many requests", status: 429, body: article("Slow down", "Too many requests."), want: webpage.NoticeBlocked},
		{name: "legal reasons", status: 451, body: article("Unavailable", "Not available in your country."), want: webpage.NoticeBlocked},
		{name: "server error", status: 500, body: article("Oops", "Something broke."), want: webpage.NoticeUnreachable},
		{name: "unauthorized", status: 401, body: article("No", "Credentials required."), want: webpage.NoticeLogin},
		{name: "403 with a sign-in form", status: 403, body: "<h1>Sign in to read</h1>" + signInForm, want: webpage.NoticeLogin},
		{name: "a sign-in page", body: `<title>Sign in</title><main><h1>Welcome back</h1>` + signInForm + `<p>No account? Ask for one.</p></main>`, want: webpage.NoticeLogin},
		{name: "a wall without a form", body: `<title>Members</title><main><h1>Members only</h1><p>Please sign in to continue reading this story.</p></main>`, want: webpage.NoticeLogin},
		{name: "a Chinese wall", body: `<title>登录</title><main><p>请登录后查看完整内容。</p></main>`, want: webpage.NoticeLogin},
		{name: "a sign-in box in the header of an article", body: `<header><form><input type="password" name="p"></form></header><article>` + longArticle + `</article>`, text: true},
		{name: "a short post with a sign-in box in the side column", body: `<aside><form><input type="password"></form></aside><article><h1>Note</h1><p>` + prose + prose + `</p></article>`, text: true},
		{name: "an article about sign-in forms", body: `<article>` + longArticle + `<p>Type your password here:</p><input type="password"></article>`, text: true},
		{name: "scripts and a hint", body: `<body><noscript>You need to enable JavaScript to run this app.</noscript><div id="root"></div><script src="/a.js"></script></body>`, want: webpage.NoticeScript},
		{name: "a Chinese hint", body: `<body><noscript><p>请启用 JavaScript 后访问本站。</p></noscript><div id="app"><p>加载中</p></div><script src="/a.js"></script></body>`, want: webpage.NoticeScript, text: true},
		{name: "an empty application root", body: `<body><div id="__next"></div><script src="/a.js"></script><script src="/b.js"></script></body>`, want: webpage.NoticeScript},
		{name: "a short page with analytics is not a script page", body: `<body><main><p>We make quiet tools for careful reading.</p></main><noscript><img src="https://stats.test/p.gif"></noscript><script src="/a.js"></script><script src="/b.js"></script></body>`, text: true},
		{name: "a server page that asks for scripts for its extras", body: `<body><noscript>Please enable JavaScript to see comments.</noscript><article>` + longArticle + `</article><script src="/a.js"></script></body>`, text: true},
		{name: "a picture", kind: "image/png", body: "\x89PNG\r\n\x1a\n rest", want: webpage.NoticeUnsupported},
		{name: "an archive", kind: "application/zip", body: "PK\x03\x04 rest", want: webpage.NoticeUnsupported},
		{name: "a feed", kind: "application/rss+xml", body: "<?xml version=\"1.0\"?><rss/>", want: webpage.NoticeUnsupported},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newWeb(t)
			status, kind := c.status, c.kind
			if status == 0 {
				status = http.StatusOK
			}
			if kind == "" {
				kind = "text/html; charset=utf-8"
			}
			w.status("news.test/page", status, kind, c.body)
			p := w.read("http://news.test/page")
			if p.Notice != c.want {
				t.Fatalf("notice = %q, want %q (text %q)", p.Notice, c.want, p.Text)
			}
			if c.want == webpage.NoticeLogin && p.Text+p.Description != "" {
				t.Fatalf("a sign-in page was returned as content: %q, described as %q", p.Text, p.Description)
			}
			if c.text != (p.Text != "" && p.OK()) && c.want != webpage.NoticeScript {
				t.Fatalf("text = %q, OK = %v", p.Text, p.OK())
			}
			if c.want == webpage.NoticeScript && c.text != p.OK() {
				t.Fatalf("script page: OK = %v with text %q", p.OK(), p.Text)
			}
		})
	}
}

func TestSignInAddressAfterARedirect(t *testing.T) {
	w := newWeb(t)
	page := `<title>Sign in</title><main><h1>Sign in</h1><p>Use your work account to continue to the handbook.</p></main>`
	for _, to := range []string{"/login", "/users/sign_in", "/accounts/login/", "/signin.html", "/sso/start"} {
		w.redirect("docs.test/handbook", to+"?next=%2Fhandbook")
		w.html("docs.test"+to, page)
		p := w.read("http://docs.test/handbook")
		if p.Notice != webpage.NoticeLogin || p.Text != "" {
			t.Errorf("redirected to %s: notice %q, text %q", to, p.Notice, p.Text)
		}
	}
	w.redirect("docs.test/handbook", "http://passport.docs.test/start")
	w.html("passport.docs.test/start", page)
	if p := w.read("http://docs.test/handbook"); p.Notice != webpage.NoticeLogin {
		t.Errorf("redirected to a passport host: notice %q", p.Notice)
	}
}

// Only whole path segments say "sign in": an article whose address mentions logins is still an article.
func TestAnAddressThatMentionsLoginsIsNotASignInPage(t *testing.T) {
	w := newWeb(t)
	w.redirect("blog.test/p/12", "/blog/login-forms-done-right")
	w.html("blog.test/blog/login-forms-done-right", article("Login forms done right", prose))
	p := w.read("http://blog.test/p/12")
	if p.Notice != "" || p.Text == "" || p.FinalURL != "http://blog.test/blog/login-forms-done-right" {
		t.Fatalf("notice %q, text %q, at %s", p.Notice, p.Text, p.FinalURL)
	}
}

func TestContentCarriedAsJSONCountsAsText(t *testing.T) {
	body := strings.Repeat("The letterforms were drawn by hand and cut in steel before anybody had a screen. ", 5)
	w := newWeb(t)
	w.html("app.test/next", `<html><head><title>Type</title></head><body><div id="__next"></div>
<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"post":{"title":"Type","body":"`+body+`"}}}}</script>
<script src="/a.js"></script></body></html>`)
	w.html("app.test/ld", `<html><head><title>Type</title><script type="application/ld+json">{"@context":"https://schema.org",
"@graph":[{"@type":"WebPage"},{"@type":["NewsArticle"],"headline":"Type","articleBody":"`+body+`"}]}</script></head>
<body><div id="root"></div><script src="/a.js"></script></body></html>`)
	for _, path := range []string{"/next", "/ld"} {
		p := w.read("http://app.test" + path)
		if p.Notice != "" || !strings.Contains(p.Text, "cut in steel") {
			t.Errorf("%s: notice %q, text %q", path, p.Notice, p.Text)
		}
	}
}

func TestSlowAndAbsentSites(t *testing.T) {
	w := newWeb(t)
	w.handle("slow.test/page", func(_ http.ResponseWriter, r *http.Request) { <-r.Context().Done() })
	client := w.client()
	client.Timeout = 40 * time.Millisecond
	p, err := webpage.New(webpage.Options{Client: client, Clock: &hurriedClock{}}).Read(context.Background(), "http://slow.test/page", webpage.ReadOptions{})
	if err != nil || p.Notice != webpage.NoticeTimeout {
		t.Fatalf("slow: notice %q, %v", p.Notice, err)
	}
	w.server.Close()
	if p := w.read("http://slow.test/page"); p.Notice != webpage.NoticeUnreachable {
		t.Fatalf("nobody listening: notice %q", p.Notice)
	}
}

// A connection that breaks is tried once more. One that keeps breaking is not asked for again and again.
func TestABrokenConnectionIsTriedOnceMore(t *testing.T) {
	w := newWeb(t)
	breaks := 1
	w.handle("shaky.test/page", func(rw http.ResponseWriter, _ *http.Request) {
		if breaks > 0 {
			breaks--
			conn, _, _ := http.NewResponseController(rw).Hijack()
			_ = conn.Close()
			return
		}
		rw.Header().Set("Content-Type", "text/html")
		_, _ = io.WriteString(rw, article("Still here", prose))
	})
	if p := w.read("http://shaky.test/page"); !p.OK() || p.Title != "Still here" {
		t.Fatalf("notice %q, title %q", p.Notice, p.Title)
	}
	breaks = 9
	if p := w.read("http://shaky.test/page"); p.Notice != webpage.NoticeUnreachable || len(w.requests()) != 4 {
		t.Fatalf("notice %q after %d requests; want unreachable after two more", p.Notice, len(w.requests()))
	}
}

func TestABadCertificateIsNamed(t *testing.T) {
	server := httptest.NewUnstartedServer(http.NotFoundHandler())
	server.Config.ErrorLog = log.New(io.Discard, "", 0)
	server.StartTLS()
	defer server.Close()
	client := &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "tcp", server.Listener.Addr().String())
	}}}
	p, err := webpage.New(webpage.Options{Client: client, Clock: &hurriedClock{}}).Read(context.Background(), "https://expired.test/", webpage.ReadOptions{})
	if err != nil || p.Notice != webpage.NoticeCertificate {
		t.Fatalf("notice %q, %v", p.Notice, err)
	}
}

func TestEndlessRedirectsStop(t *testing.T) {
	w := newWeb(t)
	w.redirect("loop.test/a", "/b")
	w.redirect("loop.test/b", "/a")
	if p := w.read("http://loop.test/a"); p.Notice != webpage.NoticeUnreachable || len(w.requests()) != 6 {
		t.Fatalf("notice %q after %d requests; want unreachable after the page and five redirects", p.Notice, len(w.requests()))
	}
}

func TestTwoMetaRefreshesAreFollowedAndNoMore(t *testing.T) {
	w := newWeb(t)
	hop := func(from, to string) { w.html(from, `<meta http-equiv="Refresh" content="0; URL='`+to+`'">`) }
	hop("hop.test/1", "/2")
	hop("hop.test/2", "3")
	w.html("hop.test/3", article("Arrived", prose))
	p := w.read("http://hop.test/1")
	if p.Title != "Arrived" || p.FinalURL != "http://hop.test/3" || p.URL != "http://hop.test/1" {
		t.Fatalf("title %q at %s", p.Title, p.FinalURL)
	}
	hop("hop.test/3", "/4")
	w.html("hop.test/4", article("Too far", prose))
	if p := w.read("http://hop.test/1"); p.FinalURL != "http://hop.test/3" || w.askedFor("hop.test/4") {
		t.Fatalf("followed a third refresh: %s", p.FinalURL)
	}
}

// A refresh inside noscript, a reload after a long while, or one to the same page is not a redirect.
func TestRefreshesThatAreNotRedirects(t *testing.T) {
	w := newWeb(t)
	w.html("news.test/a", `<noscript><meta http-equiv="refresh" content="0; url=/nojs"></noscript>`+article("Stay", prose))
	w.html("news.test/b", `<meta http-equiv="refresh" content="300; url=/reload">`+article("Stay", prose))
	w.html("news.test/c", `<meta http-equiv="refresh" content="0; url=/c">`+article("Stay", prose))
	w.html("news.test/d", `<meta http-equiv="refresh" content="5">`+article("Stay", prose))
	for _, path := range []string{"/a", "/b", "/c", "/d"} {
		if p := w.read("http://news.test" + path); p.Title != "Stay" || p.FinalURL != "http://news.test"+path {
			t.Errorf("%s ended at %s with %q", path, p.FinalURL, p.Title)
		}
	}
	if got := w.requests(); len(got) != 4 {
		t.Fatalf("requests: %v", got)
	}
}
