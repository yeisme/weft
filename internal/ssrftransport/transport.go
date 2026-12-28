// Package ssrftransport provides HTTP transports that preserve DNS-based SSRF checks while honoring environment proxies.
package ssrftransport

import (
	"context"
	"fmt"
	"html"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

var metaRefreshRe = regexp.MustCompile(`(?is)<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'\s>]+)["']`)

// MetaRefreshTarget extracts and resolves a client-side <meta http-equiv="refresh"> URL if present.
func MetaRefreshTarget(baseRaw, rawHTML string) (string, bool) {
	m := metaRefreshRe.FindStringSubmatch(rawHTML)
	if len(m) <= 1 {
		return "", false
	}
	target := strings.TrimSpace(html.UnescapeString(m[1]))
	if target == "" {
		return "", false
	}
	baseU, err := url.Parse(baseRaw)
	if err != nil {
		return "", false
	}
	refU, err := url.Parse(target)
	if err != nil {
		return "", false
	}
	resolved := baseU.ResolveReference(refU).String()
	if resolved == "" || resolved == baseRaw {
		return "", false
	}
	return resolved, true
}

// New returns a transport that uses strict DNS validation for direct requests and
// an environment-selected proxy for requests covered by HTTP(S)_PROXY.
func New(timeout time.Duration, publicIP func(net.IP) bool, reject func(net.IP) error) http.RoundTripper {
	dialer := &net.Dialer{Timeout: timeout, KeepAlive: 15 * time.Second}
	base := &http.Transport{
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          32,
		IdleConnTimeout:       60 * time.Second,
		TLSHandshakeTimeout:   timeout,
		ExpectContinueTimeout: time.Second,
	}
	strict := base.Clone()
	strict.DialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			return nil, err
		}
		ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
		if err != nil || len(ips) == 0 {
			return nil, fmt.Errorf("resolve host failed")
		}
		for _, ip := range ips {
			if !publicIP(ip.IP) {
				if reject != nil {
					return nil, reject(ip.IP)
				}
				return nil, fmt.Errorf("blocked private or loopback network target")
			}
		}
		var conn net.Conn
		for _, ip := range ips[:min(len(ips), 3)] { // one of a site's addresses may not answer
			if conn, err = dialer.DialContext(ctx, network, net.JoinHostPort(ip.IP.String(), port)); err == nil || ctx.Err() != nil {
				break
			}
		}
		return conn, err
	}
	return &switcher{
		strict:   strict,
		proxy:    base,
		proxies:  make(map[string]*http.Transport),
		publicIP: publicIP,
		rejectIP: reject,
	}
}

type switcher struct {
	strict, proxy *http.Transport
	mu            sync.Mutex
	proxies       map[string]*http.Transport
	publicIP      func(net.IP) bool
	rejectIP      func(net.IP) error
}

func (s *switcher) RoundTrip(req *http.Request) (*http.Response, error) {
	if err := s.validateTarget(req.Context(), req.URL.Hostname()); err != nil {
		return nil, err
	}
	p, err := http.ProxyFromEnvironment(req)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return s.strict.RoundTrip(req)
	}
	s.mu.Lock()
	pt := s.proxies[p.String()]
	if pt == nil {
		pt = s.proxy.Clone()
		pt.Proxy = http.ProxyURL(p)
		s.proxies[p.String()] = pt
	}
	s.mu.Unlock()
	return pt.RoundTrip(req)
}

func (s *switcher) validateTarget(ctx context.Context, host string) error {
	if host == "" {
		return fmt.Errorf("request host is empty")
	}
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil || len(ips) == 0 {
		return fmt.Errorf("resolve host failed")
	}
	for _, ip := range ips {
		if s.publicIP != nil && !s.publicIP(ip.IP) {
			if s.rejectIP != nil {
				return s.rejectIP(ip.IP)
			}
			return fmt.Errorf("blocked private or loopback network target")
		}
	}
	return nil
}
