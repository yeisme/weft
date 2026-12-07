package agent_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
)

type transport func(*http.Request) (*http.Response, error)

func (t transport) RoundTrip(r *http.Request) (*http.Response, error) { return t(r) }

func TestLiveProviderAdapters(t *testing.T) {
	const key = "test-provider-value"
	cases := []struct{ kind, path, header, reply string }{
		{"openai", "/chat/completions", "Authorization", `{"choices":[{"message":{"content":"draft"}}]}`},
		{"openai_compatible", "/chat/completions", "Authorization", `{"choices":[{"message":{"content":"draft"}}]}`},
		{"anthropic", "/messages", "x-api-key", `{"content":[{"text":"draft"}]}`},
		{"gemini", "/models/m:generateContent", "x-goog-api-key", `{"candidates":[{"content":{"parts":[{"text":"draft"}]}}]}`},
	}
	for _, tt := range cases {
		t.Run(tt.kind, func(t *testing.T) {
			client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
				b, _ := io.ReadAll(r.Body)
				if !strings.HasSuffix(r.URL.Path, tt.path) || !strings.Contains(r.Header.Get(tt.header), key) || strings.Contains(r.URL.String()+string(b), key) || !json.Valid(b) {
					t.Fatal("invalid provider request")
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(tt.reply)), Header: http.Header{}}, nil
			})}
			text, err := (agent.Runner{Client: client}).Complete(context.Background(), domain.AgentProvider{Name: "test", Kind: tt.kind, DefaultModel: "m"}, key, "", "system", "brief")
			if err != nil || text != "draft" {
				t.Fatalf("Complete = (%q, %v)", text, err)
			}
		})
	}
}

func TestCredentials0600Permissions(t *testing.T) {
	dir := t.TempDir()
	creds := agent.NewCredentials(dir)
	if err := creds.SetToken("agent-key-1", "sk-secret-value-123456"); err != nil {
		t.Fatalf("SetToken: %v", err)
	}
	info, err := os.Stat(filepath.Join(dir, "provider_credentials.json"))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("expected 0600 permissions, got %v err=%v", info.Mode().Perm(), err)
	}
	got, err := creds.GetToken("agent-key-1")
	if err != nil || got != "sk-secret-value-123456" {
		t.Fatalf("GetToken = (%q, %v)", got, err)
	}
	if err := creds.DeleteToken("agent-key-1"); err != nil {
		t.Fatalf("DeleteToken: %v", err)
	}
	has, err := creds.HasToken("agent-key-1")
	if err != nil || has {
		t.Fatalf("HasToken after delete = (%v, %v)", has, err)
	}
}
