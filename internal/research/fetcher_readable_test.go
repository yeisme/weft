package research

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"unicode/utf8"
)

type pages map[string]struct {
	status int
	body   string
}

func (p pages) RoundTrip(r *http.Request) (*http.Response, error) {
	page, ok := p[r.URL.Host+r.URL.Path]
	if !ok {
		page.status = http.StatusNotFound
	}
	header := http.Header{"Content-Type": {"text/html; charset=utf-8"}}
	if page.status == http.StatusFound {
		header.Set("Location", page.body)
	}
	return &http.Response{StatusCode: page.status, Header: header, Body: io.NopCloser(strings.NewReader(page.body))}, nil
}

func TestFetchURLStripsLayoutChrome(t *testing.T) {
	f := NewFetcherWithTransportForTest(pages{"site.test/study": {200,
		`<html><head><title>Title</title></head><body><nav>Menu</nav><header>Brand</header><main><h1>Useful study</h1><p>Readable content.</p></main><aside>Related</aside><footer>Copyright</footer></body></html>`}})
	page, err := f.FetchURL(context.Background(), "https://site.test/study")
	if err != nil {
		t.Fatal(err)
	}
	if page.Excerpt != "Useful study Readable content." || page.Title != "Title" {
		t.Fatalf("title %q, excerpt %q", page.Title, page.Excerpt)
	}
}

func TestFetchURLGivesSixThousandCharactersAndTheWholeText(t *testing.T) {
	var body strings.Builder
	body.WriteString(`<head><title>Long study</title><meta name="description" content="What it is about."></head><nav><a href="/menu">Menu</a></nav><main><h1>Long study</h1>`)
	for i := range 20 {
		body.WriteString(`<p><a href="/ref/` + string(rune('a'+i)) + `">Reference</a> ` + strings.Repeat("The finding holds in every sample we took. ", 12) + `</p>`)
	}
	body.WriteString(`</main>`)
	f := NewFetcherWithTransportForTest(pages{"site.test/long": {200, body.String()}})
	page, err := f.FetchURL(context.Background(), "https://site.test/long?utm_source=x")
	if err != nil {
		t.Fatal(err)
	}
	n := utf8.RuneCountInString(page.Excerpt)
	if n < 5900 || n > 6001 {
		t.Fatalf("%d characters", n)
	}
	if !strings.HasPrefix(page.Excerpt, "What it is about. — Long study Reference The finding") || strings.ContainsAny(page.Excerpt, "#[]\n") {
		t.Fatalf("excerpt begins %q", page.Excerpt[:200])
	}
	if page.URL != "https://site.test/long" || !strings.HasPrefix(page.Text, "# Long study\n\n[Reference](https://site.test/ref/a) The finding") ||
		strings.Count(page.Text, "](https://site.test/ref/") != 20 {
		t.Fatalf("at %q, text begins %q", page.URL, page.Text[:200])
	}
}

func TestFetchURLSaysWhyThereIsNoText(t *testing.T) {
	f := NewFetcherWithTransportForTest(pages{
		"site.test/in":    {200, `<title>Sign in</title><h1>Sign in</h1><form><input type="password"></form>`},
		"site.test/trick": {http.StatusFound, "http://127.0.0.1/admin"},
	})
	for address, want := range map[string]string{
		"https://site.test/in":    "This page can only be read after signing in",
		"https://site.test/gone":  "This page is no longer there",
		"https://site.test/trick": "blocked non-public IP target",
	} {
		if _, err := f.FetchURL(context.Background(), address); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", address, err)
		}
	}
}
