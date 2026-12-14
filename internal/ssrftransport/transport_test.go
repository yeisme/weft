package ssrftransport

import (
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestTransportRespectsEnvProxyAndDirectSSRFGuard(t *testing.T) {
	var proxyHit bool
	proxySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		proxyHit = true
		_, _ = io.WriteString(w, "proxied-ok")
	}))
	defer proxySrv.Close()

	t.Setenv("HTTP_PROXY", proxySrv.URL)
	t.Setenv("HTTPS_PROXY", proxySrv.URL)
	t.Setenv("NO_PROXY", "")
	t.Setenv("no_proxy", "")

	cli := &http.Client{
		Timeout:   2 * time.Second,
		Transport: New(time.Second, func(ip net.IP) bool { return !ip.IsLoopback() }, nil),
	}
	resp, err := cli.Get("http://example.com/article")
	if err != nil {
		t.Fatalf("proxy GET failed: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if !proxyHit || strings.TrimSpace(string(body)) != "proxied-ok" {
		t.Fatalf("expected request to route through env proxy, proxyHit=%v body=%q", proxyHit, string(body))
	}

	// Direct mode (no proxy) must still reject loopback IPs.
	t.Setenv("HTTP_PROXY", "")
	t.Setenv("HTTPS_PROXY", "")
	directSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	defer directSrv.Close()

	t.Setenv("HTTP_PROXY", proxySrv.URL)
	t.Setenv("HTTPS_PROXY", proxySrv.URL)
	if _, err := cli.Get(directSrv.URL); err == nil {
		t.Fatalf("expected loopback request through proxy to be rejected by SSRF guard")
	}
}

func TestMetaRefreshTarget(t *testing.T) {
	htmlDoc := `<html><head><meta http-equiv="refresh" content="0; url=/essay/local-first"></head></html>`
	next, ok := MetaRefreshTarget("https://www.inkandswitch.com/local-first/", htmlDoc)
	if !ok || next != "https://www.inkandswitch.com/essay/local-first" {
		t.Fatalf("MetaRefreshTarget got (%q, %v)", next, ok)
	}
}
