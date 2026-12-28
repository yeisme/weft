package webpage

import (
	"bufio"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"context"
	"crypto/tls"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/ssrftransport"
)

const (
	userAgent      = "WeftReader/1.0"
	connectTimeout = 5 * time.Second
	pageTimeout    = 15 * time.Second
	retryNeeds     = 2 * time.Second
	maxRedirects   = 5
	maxMetaRefresh = 2
	maxHTMLBytes   = 4 << 20
	// A snapshot is in memory already and carries inline pictures and styles.
	maxSnapshotBytes = 16 << 20
	maxPDFBytes      = 20 << 20
)

var errTooManyRedirects = errors.New("too many redirects")

// errEncoding is a body packed in a way this reader did not ask for and cannot open.
var errEncoding = errors.New("unreadable content encoding")

// newClient puts the reader's rules on top of a copy of the given client: no cookies, every redirect checked, requests to
// one host kept apart. Without a client, or with one that has no transport, only public addresses can be reached.
func newClient(given *http.Client, pace *pacer) *http.Client {
	var c http.Client
	if given != nil {
		c = *given
	}
	if c.Transport == nil {
		c.Transport = ssrftransport.New(connectTimeout, PublicIP, func(net.IP) error { return forbiddenAddress() })
	}
	c.Transport = pacedTransport{c.Transport, pace}
	c.Jar = nil
	c.Timeout = 0 // every page has a deadline of its own
	c.CheckRedirect = checkRedirect
	return &c
}

// redirectRule is a further test a redirect has to pass, carried in the context of the request.
type redirectRule struct{}

func checkRedirect(req *http.Request, via []*http.Request) error {
	if len(via) > maxRedirects {
		return errTooManyRedirects
	}
	if _, err := Normalize(req.URL.String()); err != nil {
		return forbiddenAddress()
	}
	req.Header.Del("Referer") // the address before may carry a token
	if rule, ok := req.Context().Value(redirectRule{}).(func(context.Context, *url.URL) error); ok {
		return rule(req.Context(), req.URL)
	}
	return nil
}

func (r *reader) get(ctx context.Context, u *url.URL, accept string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", accept)
	if r.language != "" {
		req.Header.Set("Accept-Language", r.language)
	}
	return r.client.Do(req)
}

// worthAnotherTry says that a request failed because its connection did, as happens on a poor network, and that there is
// time to ask again.
func worthAnotherTry(ctx context.Context, err error) bool {
	if deadline, ok := ctx.Deadline(); ctx.Err() != nil || ok && time.Until(deadline) < retryNeeds {
		return false
	}
	notice, _ := noticeFor(ctx, err)
	return (notice == NoticeTimeout || notice == NoticeUnreachable) && !errors.Is(err, errTooManyRedirects)
}

// noticeFor says why a request or the reading of its answer failed, and whether it was about to go somewhere forbidden.
func noticeFor(ctx context.Context, err error) (notice string, forbidden bool) {
	if api, ok := domain.AsAPIError(err); ok && api.Code == domain.ErrForbiddenOrigin {
		return NoticeBlocked, true
	}
	var timeout net.Error
	var untrusted *tls.CertificateVerificationError
	switch {
	case errors.Is(err, errRobots):
		return NoticeRobots, false
	case errors.Is(err, errEncoding):
		return NoticeUnsupported, false
	case errors.Is(err, context.DeadlineExceeded), errors.Is(ctx.Err(), context.DeadlineExceeded),
		errors.As(err, &timeout) && timeout.Timeout():
		return NoticeTimeout, false
	case errors.As(err, &untrusted):
		return NoticeCertificate, false
	}
	return NoticeUnreachable, false
}

// unpacked undoes the compression of a body. Only gzip is asked for, and Go undoes that itself; what a server packs
// differently anyway is opened when the standard library can.
func unpacked(resp *http.Response) (io.Reader, error) {
	switch strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Encoding"))) {
	case "", "identity":
		return resp.Body, nil
	case "gzip", "x-gzip":
		return gzip.NewReader(resp.Body)
	case "deflate": // wrapped in zlib by the standard, bare from some servers
		b := bufio.NewReader(resp.Body)
		if head, _ := b.Peek(2); len(head) == 2 && head[0]&0x0f == 8 && (int(head[0])<<8|int(head[1]))%31 == 0 {
			return zlib.NewReader(b)
		}
		return flate.NewReader(b), nil
	}
	return nil, errEncoding
}

// readUpTo reads at most limit bytes of what r gives, counted after unpacking, and says whether there was more.
func readUpTo(r io.Reader, limit int) (data []byte, more bool, err error) {
	data, err = io.ReadAll(io.LimitReader(r, int64(limit)+1))
	switch {
	case len(data) > limit:
		return data[:limit], true, nil
	case errors.Is(err, io.ErrUnexpectedEOF) && len(data) > 0: // cut off on the way: what came is still a page
		return data, true, nil
	}
	return data, false, err
}
