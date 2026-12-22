package httpapi_test

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/pkg/apitypes"
)

// TestHTTPModelProbeHelperProcess is a fake ACP peer for POST /api/v1/acp/agents/{id}:models. It only
// acts when WEFT_HTTP_PROBE_MODE is set and appends one line per start to WEFT_HTTP_PROBE_LOG.
func TestHTTPModelProbeHelperProcess(t *testing.T) {
	mode := os.Getenv("WEFT_HTTP_PROBE_MODE")
	if mode == "" {
		return
	}
	time.AfterFunc(30*time.Second, func() { os.Exit(3) }) // never outlive a test run
	if path := os.Getenv("WEFT_HTTP_PROBE_LOG"); path != "" {
		if f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
			fmt.Fprintln(f, "start")
			f.Close()
		}
	}
	sc := bufio.NewScanner(os.Stdin)
	for sc.Scan() {
		var req struct {
			ID     *int64 `json:"id"`
			Method string `json:"method"`
		}
		if json.Unmarshal(sc.Bytes(), &req) != nil || req.ID == nil {
			continue
		}
		switch req.Method {
		case "initialize":
			fmt.Printf(`{"jsonrpc":"2.0","id":%d,"result":{"protocolVersion":1}}`+"\n", *req.ID)
		case "session/new":
			options := `[]`
			switch mode {
			case "grouped":
				options = `[{"id":"model","category":"model","type":"select","currentValue":"gpt-b","options":[` +
					`{"group":"fast","name":"Fast models","options":[{"value":"gpt-a","name":"A"},{"value":"gpt-b","name":"B","description":"Default"}]},` +
					`{"value":"gpt-c","name":"C"}]}]`
			case "none":
				options = `[{"id":"mode","category":"mode","type":"select","currentValue":"ask","options":[{"value":"ask"}]}]`
			}
			fmt.Printf(`{"jsonrpc":"2.0","id":%d,"result":{"sessionId":"s1","configOptions":%s}}`+"\n", *req.ID, options)
		}
	}
	os.Exit(0)
}

func startCount(t *testing.T, log string) int {
	t.Helper()
	raw, err := os.ReadFile(log)
	if os.IsNotExist(err) {
		return 0
	}
	if err != nil {
		t.Fatal(err)
	}
	return strings.Count(string(raw), "start\n")
}

func createStdioAgent(t *testing.T, srv http.Handler, slug string, mutate func(*apitypes.CreateACPAgentRequest)) apitypes.ACPAgentDTO {
	t.Helper()
	enabled := true
	req := apitypes.CreateACPAgentRequest{
		Slug: slug, Name: "Probe " + slug, Kind: "acp_stdio",
		Command: os.Args[0], Args: []string{"-test.run=TestHTTPModelProbeHelperProcess"},
		EnvAllowlist: []string{"WEFT_HTTP_PROBE_MODE", "WEFT_HTTP_PROBE_LOG"},
		Enabled:      &enabled,
	}
	if mutate != nil {
		mutate(&req)
	}
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/agents", "test-token", req)
	var dto apitypes.ACPAgentDTO
	if rec.Code != http.StatusCreated || json.Unmarshal(rec.Body.Bytes(), &dto) != nil {
		t.Fatalf("create agent %q -> %d: %s", slug, rec.Code, rec.Body.String())
	}
	return dto
}

func postModels(t *testing.T, srv http.Handler, ref, token string) (apitypes.ACPAgentModelsResponse, *httptest.ResponseRecorder) {
	t.Helper()
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/agents/"+ref+":models", token, nil)
	var out apitypes.ACPAgentModelsResponse
	if rec.Code == http.StatusOK {
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("decode %s: %v", rec.Body.String(), err)
		}
	}
	return out, rec
}

func TestACPAgentModelsRouteProbesAndCaches(t *testing.T) {
	srv, _ := newTestServer(t)
	log := filepath.Join(t.TempDir(), "peer.log")
	t.Setenv("WEFT_HTTP_PROBE_MODE", "grouped")
	t.Setenv("WEFT_HTTP_PROBE_LOG", log)
	agent := createStdioAgent(t, srv, "probe-peer", nil)

	want := []apitypes.ACPAgentModelChoice{
		{ID: "gpt-a", Name: "A", Group: "Fast models"},
		{ID: "gpt-b", Name: "B", Description: "Default", Group: "Fast models"},
		{ID: "gpt-c", Name: "C"},
	}
	first, rec := postModels(t, srv, "probe-peer", "test-token")
	if rec.Code != http.StatusOK || first.Source != "probe" || first.ID != agent.ID || first.Slug != "probe-peer" || first.Current != "gpt-b" || first.Message != "" || first.CheckedAt == "" {
		t.Fatalf("first = %d %s", rec.Code, rec.Body.String())
	}
	if len(first.Models) != len(want) {
		t.Fatalf("models = %+v", first.Models)
	}
	for i := range want {
		if first.Models[i] != want[i] {
			t.Fatalf("models[%d] = %+v, want %+v", i, first.Models[i], want[i])
		}
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("Cache-Control = %q, want no-store", cc)
	}
	if strings.Contains(rec.Body.String(), "/Users/") || strings.Contains(rec.Body.String(), os.Args[0]) {
		t.Fatalf("response leaks a host path: %s", rec.Body.String())
	}

	// By id this time; the peer must not be started again.
	second, rec := postModels(t, srv, agent.ID, "test-token")
	if rec.Code != http.StatusOK || second.Source != "cache" || len(second.Models) != 3 || second.Current != "gpt-b" || second.CheckedAt != first.CheckedAt {
		t.Fatalf("second = %d %s", rec.Code, rec.Body.String())
	}
	if n := startCount(t, log); n != 1 {
		t.Fatalf("peer started %d times, want 1", n)
	}
}

func TestACPAgentModelsRouteReportsExpectedProblemsAsUnavailable(t *testing.T) {
	srv, _ := newTestServer(t)
	log := filepath.Join(t.TempDir(), "peer.log")
	t.Setenv("WEFT_HTTP_PROBE_MODE", "none")
	t.Setenv("WEFT_HTTP_PROBE_LOG", log)
	disabled := false
	cases := []struct {
		name, wantMessage string
		mutate            func(*apitypes.CreateACPAgentRequest)
		spawned           int
	}{
		{"peer without a model option", "Agent does not advertise selectable models.", nil, 1},
		{"disabled agent", "Agent is disabled.", func(r *apitypes.CreateACPAgentRequest) { r.Enabled = &disabled }, 0},
		{"command not in PATH", "Command not found in PATH.", func(r *apitypes.CreateACPAgentRequest) { r.Command = "weft-no-such-acp-peer" }, 0},
		{"workdir outside allowed_dirs", "Workdir is not permitted for this agent.", func(r *apitypes.CreateACPAgentRequest) { r.Workdir = t.TempDir() }, 0},
	}
	total := 0
	for i, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			agent := createStdioAgent(t, srv, fmt.Sprintf("problem-%d", i), tc.mutate)
			res, rec := postModels(t, srv, agent.Slug, "test-token")
			if rec.Code != http.StatusOK {
				t.Fatalf("status %d, want 200 so the UI can fall back quietly: %s", rec.Code, rec.Body.String())
			}
			if res.Source != "unavailable" || res.Message != tc.wantMessage || res.Models == nil || len(res.Models) != 0 || res.ID != agent.ID || res.CheckedAt == "" {
				t.Fatalf("res = %s", rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), `"models":[]`) {
				t.Fatalf("models must be [] and never null: %s", rec.Body.String())
			}
			total += tc.spawned
			if n := startCount(t, log); n != total {
				t.Fatalf("peer started %d times in total, want %d", n, total)
			}
		})
	}
}

func TestACPAgentModelsRouteOtherKindsGetPresetsWithoutSpawning(t *testing.T) {
	srv, _ := newTestServer(t)
	log := filepath.Join(t.TempDir(), "peer.log")
	t.Setenv("WEFT_HTTP_PROBE_MODE", "grouped")
	t.Setenv("WEFT_HTTP_PROBE_LOG", log)
	cli := createStdioAgent(t, srv, "cli-peer", func(r *apitypes.CreateACPAgentRequest) { r.Kind = "headless_cli" })

	for _, ref := range []string{"weft-byok", cli.Slug} {
		res, rec := postModels(t, srv, ref, "test-token")
		if rec.Code != http.StatusOK || res.Source != "preset" || res.Models == nil || len(res.Models) != 0 || res.Message != "" || res.Current != "" {
			t.Fatalf("%s -> %d %s", ref, rec.Code, rec.Body.String())
		}
		if !strings.Contains(rec.Body.String(), `"models":[]`) {
			t.Fatalf("models must be [] and never null: %s", rec.Body.String())
		}
	}
	if n := startCount(t, log); n != 0 {
		t.Fatalf("non-stdio agents started %d processes", n)
	}
}

func TestACPAgentModelsRouteAuthAndRouting(t *testing.T) {
	srv, _ := newTestServer(t)
	log := filepath.Join(t.TempDir(), "peer.log")
	t.Setenv("WEFT_HTTP_PROBE_MODE", "grouped")
	t.Setenv("WEFT_HTTP_PROBE_LOG", log)
	createStdioAgent(t, srv, "probe-peer", nil)

	// Like :health this is a POST, so it needs the token before anything is started.
	if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/agents/probe-peer:models", "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("no token -> %d, want 403: %s", rec.Code, rec.Body.String())
	}
	if n := startCount(t, log); n != 0 {
		t.Fatalf("an unauthenticated request started the peer %d times", n)
	}
	if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/agents/does-not-exist:models", "test-token", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("unknown agent -> %d, want 404: %s", rec.Code, rec.Body.String())
	}
	for _, path := range []string{"/api/v1/acp/agents/probe-peer:nope", "/api/v1/acp/agents/probe-peer", "/api/v1/acp/agents/:models"} {
		if rec := doJSONReq(t, srv, http.MethodPost, path, "test-token", nil); rec.Code != http.StatusNotFound {
			t.Fatalf("POST %s -> %d, want 404: %s", path, rec.Code, rec.Body.String())
		}
	}
	// :health keeps working next to the new action.
	if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/agents/weft-byok:health", "test-token", nil); rec.Code != http.StatusOK {
		t.Fatalf(":health -> %d: %s", rec.Code, rec.Body.String())
	}
}
