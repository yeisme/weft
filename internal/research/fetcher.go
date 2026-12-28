// Package research implements Weft's SSRF-guarded Autonomous Scheduled Research
// Daemon: safe URL fetching, HTML readability extraction, diff digest synthesis,
// automatic deduplicated Vault asset capture, and background schedule execution.
package research

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/webpage"
)

const (
	DefaultTimeout  = 12 * time.Second
	maxExcerptRunes = 6000
)

// FetchedPage holds the extracted readable text and key metadata from one URL.
type FetchedPage struct {
	URL             string
	Title           string
	MetaDescription string
	Excerpt         string
	Text            string // the page as Markdown
	ContentType     string
	StatusCode      int
}

// Fetcher reads pages for watches, through the reader the rest of Weft uses.
type Fetcher struct {
	reader webpage.Reader
	// Tests read from servers on addresses the reader refuses and translate them on the way in and out. Nil otherwise.
	rename, restore func(address string) string
}

// NewFetcher constructs a production SSRF-guarded URL fetcher (12s timeout).
func NewFetcher() *Fetcher {
	return &Fetcher{reader: webpage.New(webpage.Options{Client: &http.Client{Timeout: DefaultTimeout}})}
}

// IsPublicIP rejects loopback, private, link-local (including cloud metadata 169.254.169.254),
// CGNAT 100.64.0.0/10, multicast, and unspecified IP addresses.
func IsPublicIP(ip net.IP) bool { return webpage.PublicIP(ip) }

// ValidatePublicURL enforces http/https scheme and rejects local/private/metadata targets.
func ValidatePublicURL(raw string) (*url.URL, error) {
	address, err := webpage.Normalize(raw)
	if err != nil {
		return nil, err
	}
	u, err := url.Parse(address)
	if err != nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid URL")
	}
	return u, nil
}

// FetchURL reads one page: its title, its text, and at most 6,000 characters of that as plain words. A page without text to
// read is an error that says why.
func (f *Fetcher) FetchURL(ctx context.Context, rawURL string) (FetchedPage, error) {
	if f == nil {
		f = NewFetcher()
	}
	p, err := f.reader.Read(ctx, translated(f.rename, rawURL), webpage.ReadOptions{})
	if err != nil {
		return FetchedPage{}, err
	}
	if p.Forbidden {
		return FetchedPage{}, domain.NewError(domain.ErrForbiddenOrigin, "blocked non-public IP target")
	}
	if !p.OK() {
		return FetchedPage{}, noText{p.Notice}
	}
	page := FetchedPage{URL: translated(f.restore, p.FinalURL), MetaDescription: p.Description, ContentType: p.ContentType, StatusCode: http.StatusOK}
	page.Excerpt = strings.Join(strings.Fields(webpage.PlainText(p.Text)), " ")
	if page.MetaDescription != "" && !strings.Contains(page.Excerpt, page.MetaDescription) {
		page.Excerpt = strings.TrimSuffix(page.MetaDescription+" — "+page.Excerpt, " — ")
	}
	page.Excerpt = truncateRunes(domain.RedactSensitiveText(page.Excerpt), maxExcerptRunes)
	page.Title = truncateRunes(domain.RedactSensitiveText(p.Title), 180)
	page.Text = capture.Redact(p.Text)
	return page, nil
}

// noText is a page that was asked for and gives no text, with the reader's notice.
type noText struct{ notice string }

func (e noText) Error() string {
	_, why := webpage.Why(e.notice)
	return why
}

// whyNot says to the person why a page gave nothing.
func (w words) whyNot(err error) string {
	var page noText
	var refused *domain.APIError
	switch {
	case errors.As(err, &page):
		return w.pick(webpage.Why(page.notice))
	case errors.As(err, &refused) && refused.Code == domain.ErrForbiddenOrigin:
		return w.pick("这个地址在本机或内网里，Weft 只打开公开的网页", "This address is on this computer or a private network, and Weft only opens public pages")
	}
	return domain.RedactSensitiveText(err.Error())
}

func truncateRunes(s string, maxLen int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= maxLen {
		return string(r)
	}
	return string(r[:maxLen]) + "…"
}

func translated(translate func(string) string, address string) string {
	if translate == nil {
		return address
	}
	return translate(address)
}
