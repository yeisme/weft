package agent_test

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
)

func TestNormalizeEndpointNeedsOnlyKindAndURL(t *testing.T) {
	defaults := map[string]string{
		"openai":            "https://api.openai.com/v1",
		"anthropic":         "https://api.anthropic.com/v1",
		"gemini":            "https://generativelanguage.googleapis.com/v1beta",
		"openai_compatible": "http://127.0.0.1:11434/v1",
	}
	for kind, base := range defaults {
		p := domain.AgentProvider{Kind: kind}
		if err := agent.NormalizeEndpoint(&p); err != nil || p.BaseURL != base {
			t.Errorf("%s: NormalizeEndpoint = %v, base %q, want %q", kind, err, p.BaseURL, base)
		}
	}

	good := map[string]string{
		"https://example.com/v1/":      "https://example.com/v1",
		"http://localhost:8080/v1":     "http://localhost:8080/v1",
		"http://127.0.0.1:11434/v1":    "http://127.0.0.1:11434/v1",
		"http://[::1]:8080":            "http://[::1]:8080",
		"https://gateway.example/a/b/": "https://gateway.example/a/b",
	}
	for in, want := range good {
		p := domain.AgentProvider{Kind: "openai_compatible", BaseURL: in}
		if err := agent.NormalizeEndpoint(&p); err != nil || p.BaseURL != want {
			t.Errorf("%q: got %q, %v, want %q", in, p.BaseURL, err, want)
		}
	}

	bad := []domain.AgentProvider{
		{Kind: ""},
		{Kind: "carrier-pigeon"},
		{Kind: "openai", BaseURL: "http://example.com/v1"},               // plain http beyond loopback
		{Kind: "openai", BaseURL: "http://169.254.169.254/latest"},       // link-local metadata address
		{Kind: "openai", BaseURL: "http://192.168.1.10:8080"},            // private network over plain http
		{Kind: "openai", BaseURL: "ftp://example.com/v1"},                // other scheme
		{Kind: "openai", BaseURL: "https://user:pw@example.com/v1"},      // embedded credentials
		{Kind: "openai", BaseURL: "https://example.com/v1?x=1"},          // query
		{Kind: "openai", BaseURL: "https://example.com/v1#frag"},         // fragment
		{Kind: "openai", BaseURL: "https://"},                            // no host
		{Kind: "openai", BaseURL: "mailto:someone@example.com"},          // opaque
		{Kind: "openai", BaseURL: "https://example.com/Users/alice/key"}, // host path leaked into public data
	}
	for _, p := range bad {
		p := p
		if err := agent.NormalizeEndpoint(&p); err == nil {
			t.Errorf("NormalizeEndpoint(%+v) accepted an unusable endpoint", p)
		}
	}
}

// NormalizeProvider keeps its contract: the endpoint rules plus a required name and default model.
func TestNormalizeProviderStillRequiresNameAndDefaultModel(t *testing.T) {
	const message = "valid provider kind, name and default model are required"
	for _, p := range []domain.AgentProvider{
		{Kind: "openai"},
		{Kind: "openai", Name: "Editorial"},
		{Kind: "openai", DefaultModel: "writer"},
		{Kind: "openai", Name: "  ", DefaultModel: "writer"},
		{Kind: "openai", Name: "Editorial", DefaultModel: "  "},
		{Kind: "carrier-pigeon", Name: "Editorial", DefaultModel: "writer"},
	} {
		err := agent.NormalizeProvider(&p)
		if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrInvalidArgument || apiErr.Message != message {
			t.Errorf("NormalizeProvider(%+v) = %v, want invalid argument %q", p, err, message)
		}
	}

	p := domain.AgentProvider{Kind: "openai", Name: "Editorial", DefaultModel: "writer", BaseURL: "https://example.com/v1/"}
	if err := agent.NormalizeProvider(&p); err != nil || p.BaseURL != "https://example.com/v1" {
		t.Fatalf("NormalizeProvider = %v, base %q", err, p.BaseURL)
	}
	for _, bad := range []string{"http://example.com/v1", "https://example.com/v1?x=1", "https://u:p@example.com"} {
		p := domain.AgentProvider{Kind: "openai", Name: "Editorial", DefaultModel: "writer", BaseURL: bad}
		if err := agent.NormalizeProvider(&p); err == nil {
			t.Errorf("NormalizeProvider accepted base URL %q", bad)
		}
	}
}

func TestModelsListsAnUnsavedProvider(t *testing.T) {
	const key = "unsaved-catalogue-test-value"
	cases := []struct{ kind, header, want, reply string }{
		{"openai", "Authorization", "Bearer " + key, `{"data":[{"id":"b-model"},{"id":"a-model"},{"id":"a-model"},{"id":" "},{"id":"` + key + `"}]}`},
		{"openai_compatible", "Authorization", "Bearer " + key, `{"data":[{"id":"local-1"}]}`},
		{"anthropic", "x-api-key", key, `{"data":[{"id":"claude-x"}]}`},
		{"gemini", "x-goog-api-key", key, `{"models":[{"name":"models/gem-1","supportedGenerationMethods":["generateContent"]},{"name":"models/embed","supportedGenerationMethods":["embedContent"]}]}`},
	}
	want := map[string][]string{
		"openai": {"a-model", "b-model"}, "openai_compatible": {"local-1"}, "anthropic": {"claude-x"}, "gemini": {"gem-1"},
	}
	for _, tc := range cases {
		t.Run(tc.kind, func(t *testing.T) {
			var calls int
			client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
				calls++
				if r.Method != http.MethodGet || !strings.HasSuffix(r.URL.Path, "/models") || r.URL.RawQuery != "" || r.Header.Get(tc.header) != tc.want {
					t.Errorf("unexpected request %s %v (%s=%q)", r.Method, r.URL, tc.header, r.Header.Get(tc.header))
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(tc.reply)), Header: http.Header{}}, nil
			})}
			// Neither a name nor a default model: the provider is not saved yet.
			models, err := (agent.Runner{Client: client}).Models(context.Background(), domain.AgentProvider{Kind: tc.kind}, key)
			if err != nil || !slices.Equal(models, want[tc.kind]) || calls != 1 {
				t.Fatalf("Models = %v, %v after %d calls, want %v", models, err, calls, want[tc.kind])
			}
		})
	}
}

func TestModelsGuardsBeforeAndAfterTheRequest(t *testing.T) {
	const key = "unsaved-catalogue-test-value"
	t.Run("an unusable endpoint never reaches the network", func(t *testing.T) {
		client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
			t.Errorf("request to %v must not be sent", r.URL)
			return nil, io.ErrUnexpectedEOF
		})}
		for _, p := range []domain.AgentProvider{
			{Kind: "openai", BaseURL: "http://example.com/v1"},
			{Kind: "openai", BaseURL: "http://169.254.169.254/latest"},
			{Kind: "openai", BaseURL: "https://example.com/v1?x=1"},
			{Kind: "nope"},
		} {
			if _, err := (agent.Runner{Client: client}).Models(context.Background(), p, key); err == nil {
				t.Errorf("Models(%+v) accepted an unusable endpoint", p)
			}
		}
	})
	t.Run("hosted providers need a key, compatible ones do not", func(t *testing.T) {
		var seen []string
		client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
			seen = append(seen, r.Header.Get("Authorization"))
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"data":[{"id":"m"}]}`)), Header: http.Header{}}, nil
		})}
		if _, err := (agent.Runner{Client: client}).Models(context.Background(), domain.AgentProvider{Kind: "anthropic"}, ""); err == nil || len(seen) != 0 {
			t.Fatalf("keyless anthropic: err=%v, requests=%v", err, seen)
		}
		models, err := (agent.Runner{Client: client}).Models(context.Background(), domain.AgentProvider{Kind: "openai_compatible", BaseURL: "http://127.0.0.1:1234/v1"}, "")
		if err != nil || !slices.Equal(models, []string{"m"}) || !slices.Equal(seen, []string{""}) {
			t.Fatalf("keyless compatible: %v, %v, requests=%q", models, err, seen)
		}
	})
	t.Run("redirects are not followed", func(t *testing.T) {
		var calls int
		client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: 302, Header: http.Header{"Location": {"https://attacker.example/models"}}, Body: io.NopCloser(strings.NewReader(""))}, nil
		})}
		if _, err := (agent.Runner{Client: client}).Models(context.Background(), domain.AgentProvider{Kind: "openai"}, key); err == nil || calls != 1 {
			t.Fatalf("err=%v after %d requests, want an error after exactly one", err, calls)
		}
	})
	t.Run("responses are capped at 2 MiB", func(t *testing.T) {
		big := `{"data":[{"id":"` + strings.Repeat("x", 2<<20) + `"}]}`
		client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader([]byte(big))), Header: http.Header{}}, nil
		})}
		if _, err := (agent.Runner{Client: client}).Models(context.Background(), domain.AgentProvider{Kind: "openai"}, key); err == nil {
			t.Fatal("an oversized catalogue was accepted")
		}
	})
	t.Run("errors never repeat the key", func(t *testing.T) {
		client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: 401, Body: io.NopCloser(strings.NewReader(`{"error":"bad key ` + key + `"}`)), Header: http.Header{}}, nil
		})}
		_, err := (agent.Runner{Client: client}).Models(context.Background(), domain.AgentProvider{Kind: "openai"}, key)
		if err == nil || strings.Contains(err.Error(), key) {
			t.Fatalf("err = %v", err)
		}
	})
}
