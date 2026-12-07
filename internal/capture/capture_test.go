package capture_test

import (
	"context"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestSSRFGuardBlocksPrivateTargets(t *testing.T) {
	blocked := []string{
		"http://127.0.0.1:8080/admin",
		"http://localhost:3000/secret",
		"http://169.254.169.254/latest/meta-data/",
		"http://10.0.0.1/internal",
		"http://192.168.1.1/router",
		"http://[::1]:8080/",
		"file:///etc/passwd",
		"javascript:alert(1)",
	}
	for _, raw := range blocked {
		if _, err := capture.ValidatePublicURL(raw); err == nil {
			t.Errorf("expected SSRF guard to block %q", raw)
		}
	}
	u, err := capture.ValidatePublicURL("https://sooty.app/help/search/?utm_source=x&fbclid=123&q=test")
	if err != nil || strings.Contains(u.String(), "utm_") || strings.Contains(u.String(), "fbclid") || !strings.Contains(u.String(), "q=test") {
		t.Fatalf("unexpected cleaned URL: %v err=%v", u, err)
	}
}

func TestThreeSourceCaptureAndRedaction(t *testing.T) {
	ctx := context.Background()
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(t.TempDir(), "vault")})
	if err != nil {
		t.Fatal(err)
	}
	defer vaultSvc.Close()

	mockHTTP := &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		body := `<html><head><title>SOOTY Search Guide</title><meta property="og:description" content="Fast local search"/></head><body><script>alert(1)</script><p>Instant tag and color filtering.</p></body></html>`
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{}}, nil
	})}
	svc := capture.NewServiceWithClient(vaultSvc, mockHTTP)

	// Source 1: Code snippet
	sRes, err := svc.CaptureSnippet(ctx, apitypes.CaptureSnippetRequest{
		Title:    "Bitset Intersect",
		Content:  "package idx\nfunc And(a, b uint64) uint64 { return a & b }",
		Language: "go",
		AutoTag:  true,
	})
	if err != nil || sRes.Asset.Language != "go" || sRes.Asset.SourceType != domain.SourceLocal {
		t.Fatalf("CaptureSnippet = (%+v, %v)", sRes, err)
	}

	// Source 2: Web URL clipper
	uRes, err := svc.CaptureURL(ctx, apitypes.CaptureURLRequest{
		URL:     "https://sooty.app/help/search/?utm_medium=social",
		AutoTag: true,
	})
	if err != nil || !uRes.Fetched || uRes.Asset.Title != "SOOTY Search Guide" || uRes.Asset.SourceType != domain.SourceWeb {
		t.Fatalf("CaptureURL = (%+v, %v)", uRes, err)
	}

	// Source 2 offline graceful fallback
	offlineSvc := capture.NewServiceWithClient(vaultSvc, &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		return nil, io.EOF
	})})
	offRes, err := offlineSvc.CaptureURL(ctx, apitypes.CaptureURLRequest{
		URL:  "https://example.org/article",
		Note: "Read later",
	})
	if err != nil || offRes.Fetched || offRes.FetchNote == "" {
		t.Fatalf("offline CaptureURL = (%+v, %v)", offRes, err)
	}

	// Source 3: AI Thought capture with secret & host path redaction
	tRes, err := svc.CaptureThought(ctx, apitypes.CaptureThoughtRequest{
		Title:      "Claude Session /Users/alice/work",
		Content:    "Used key sk-1234567890abcdef on /Users/alice/secret.go #architecture\n```go\nfmt.Println()\n```",
		Kind:       "transcript",
		SourceType: "cli",
		Model:      "claude-sonnet",
		AutoTag:    true,
	})
	if err != nil {
		t.Fatalf("CaptureThought: %v", err)
	}
	if strings.Contains(tRes.Asset.Title, "/Users/alice") || strings.Contains(tRes.Asset.Excerpt, "sk-1234567890") || strings.Contains(tRes.Asset.Excerpt, "/Users/alice") {
		t.Fatalf("CaptureThought leaked secret/path: title=%q excerpt=%q", tRes.Asset.Title, tRes.Asset.Excerpt)
	}
}
