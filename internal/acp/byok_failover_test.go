package acp

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

type failoverRoundTripper struct{}

func (failoverRoundTripper) RoundTrip(r *http.Request) (*http.Response, error) {
	if strings.Contains(r.URL.Host, "bad") {
		return &http.Response{StatusCode: 500, Body: io.NopCloser(strings.NewReader(`{}`)), Header: make(http.Header), Request: r}, nil
	}
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"ok"}}]}`)), Header: make(http.Header), Request: r}, nil
}
func TestTryCompleteBYOKContinuesAfterProviderFailure(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, t.TempDir()+"/vault.db")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	creds := agent.NewCredentials(t.TempDir())
	for _, p := range []store.ProviderRecord{
		{AgentProvider: domain.AgentProvider{ID: "bad", Name: "bad", Kind: "openai_compatible", BaseURL: "https://bad.test/v1", DefaultModel: "m", IsDefault: true}},
		{AgentProvider: domain.AgentProvider{ID: "good", Name: "good", Kind: "openai_compatible", BaseURL: "https://good.test/v1", DefaultModel: "m"}},
	} {
		if err := st.SaveProvider(ctx, p); err != nil {
			t.Fatal(err)
		}
	}
	m := NewManager(st, nil, creds, nil, t.TempDir(), &http.Client{Transport: failoverRoundTripper{}})
	got, ok := m.tryCompleteBYOK(ctx, "sys", "prompt")
	if !ok || got != "ok" {
		t.Fatalf("expected fallback provider, got %q %v", got, ok)
	}
}
