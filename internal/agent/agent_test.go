package agent_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
)

type transport func(*http.Request) (*http.Response, error)

func (t transport) RoundTrip(r *http.Request) (*http.Response, error) { return t(r) }
func TestM7LiveAdapters(t *testing.T) {
	const key = "test-provider-value"
	for _, tt := range []struct{ kind, path, header, reply string }{{"openai", "/chat/completions", "Authorization", `{"choices":[{"message":{"content":"draft"}}]}`}, {"openai_compatible", "/chat/completions", "Authorization", `{"choices":[{"message":{"content":"draft"}}]}`}, {"anthropic", "/messages", "x-api-key", `{"content":[{"text":"draft"}]}`}, {"gemini", "/models/m:generateContent", "x-goog-api-key", `{"candidates":[{"content":{"parts":[{"text":"draft"}]}}]}`}} {
		t.Run(tt.kind, func(t *testing.T) {
			client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
				b, _ := io.ReadAll(r.Body)
				if !strings.HasSuffix(r.URL.Path, tt.path) || !strings.Contains(r.Header.Get(tt.header), key) || strings.Contains(r.URL.String()+string(b), key) || !json.Valid(b) {
					t.Fatal("invalid provider request")
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(tt.reply)), Header: http.Header{}}, nil
			})}
			text, e := (agent.Runner{Client: client}).Complete(context.Background(), domain.AgentProvider{Name: "test", Kind: tt.kind, DefaultModel: "m"}, key, "", "system", "brief")
			if e != nil || text != "draft" {
				t.Fatal(text, e)
			}
		})
	}
}

func TestM7ProtectedTokens(t *testing.T) {
	a := "Scene {{actor}} {{actor}} weft://asset/shot1 {\"scene_id\":1}"
	draft := agent.Draft(a, "zh-CN", map[string]string{"actor": "lost"})
	src, keep, lost, extra, _, ok := agent.Fidelity(a, draft)
	if !ok || len(src) != 2 || len(keep) != 2 || len(lost)+len(extra) != 0 || !strings.HasPrefix(draft, "场景") {
		t.Fatal(draft, src, keep, lost, extra)
	}
	_, _, lost, extra, warnings, ok := agent.Fidelity(a, "{{actor}} {{renamed}}")
	if ok || len(lost) != 1 || len(extra) != 1 || len(warnings) == 0 {
		t.Fatal(lost, extra, warnings)
	}
}

func TestM7QuotedRoleID(t *testing.T) {
	_, _, _, _, warnings, ok := agent.Fidelity(`{"role_id":"camera"}`, `{"role_id":"director"}`)
	if ok || len(warnings) == 0 {
		t.Fatal("changed role identifier passed fidelity")
	}
}
