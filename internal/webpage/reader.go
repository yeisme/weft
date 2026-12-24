package webpage

import (
	"context"
	"image"
	"net/http"
	"net/url"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// Options sets up a reader. The zero value works.
type Options struct {
	Client *http.Client // tests only; nil means the guarded client of this package
	Locale string       // zh-CN or en, sent as Accept-Language
}

// New returns the reader the program uses.
func New(opt Options) Reader { return &reader{opt: opt} }

type reader struct{ opt Options }

// TODO(lane web): the real reader. Until then every page is unreachable, so callers keep a bookmark.
func (r *reader) Read(ctx context.Context, rawURL string, _ ReadOptions) (Page, error) {
	u, err := Normalize(rawURL)
	if err != nil {
		return Page{}, err
	}
	p, _ := url.Parse(u)
	host := strings.TrimPrefix(p.Hostname(), "www.")
	return Page{URL: u, FinalURL: u, Host: host, Site: host, Title: host, Kind: "article", Notice: NoticeUnreachable}, ctx.Err()
}

func (r *reader) Cover(context.Context, Page) (image.Image, error) { return nil, nil }
func (r *reader) Icon(context.Context, Page) string                { return "" }

// Normalize checks an address and gives the form in which it is opened and compared.
func Normalize(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") {
		return "", domain.NewError(domain.ErrInvalidArgument, "only http and https links can be opened")
	}
	u.Fragment = ""
	return u.String(), nil
}
