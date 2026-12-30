package httpapi_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestProviderModelsBoundedAndAuthenticated(t *testing.T) {
	for _, kind := range []string{"openai", "openai_compatible", "anthropic", "gemini"} {
		t.Run(kind, func(t *testing.T) {
			srv, _ := newTestServer(t)
			const key = "catalogue-test-only-value"
			peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "GET" || r.URL.Path != "/models" || r.URL.RawQuery != "" {
					t.Errorf("unexpected request %v", r.URL)
				}
				header, want := "Authorization", "Bearer "+key
				if kind == "anthropic" {
					header, want = "x-api-key", key
				}
				if kind == "gemini" {
					header, want = "x-goog-api-key", key
				}
				if r.Header.Get(header) != want {
					t.Errorf("missing %s", header)
				}
				if kind == "gemini" {
					fmt.Fprint(w, `{"models":[{"name":"models/writer","supportedGenerationMethods":["generateContent"]},{"name":"models/vector","supportedGenerationMethods":["embedContent"]}]}`)
				} else {
					fmt.Fprint(w, `{"data":[{"id":"writer"},{"id":"writer"},{"id":"catalogue-test-only-value"},{"id":" "}]}`)
				}
			}))
			defer peer.Close()
			res := doJSONReq(t, srv, "POST", "/api/v1/agent/providers", "test-token", map[string]any{"kind": kind, "name": "Editorial", "base_url": peer.URL, "api_key": key, "default_model": "writer"})
			var provider apitypes.AgentProviderDTO
			if res.Code != 201 || json.Unmarshal(res.Body.Bytes(), &provider) != nil {
				t.Fatalf("register %d", res.Code)
			}
			res = doJSONReq(t, srv, "GET", "/api/v1/agent/providers/"+provider.ID+"/models", "test-token", nil)
			var out struct{ Models []string }
			if res.Code != 200 || strings.Contains(res.Body.String(), key) || json.Unmarshal(res.Body.Bytes(), &out) != nil || !slices.Equal(out.Models, []string{"writer"}) {
				t.Fatalf("invalid catalogue response %d", res.Code)
			}
		})
	}
}

// cataloguePeer fakes a provider's /models endpoint for one kind. It verifies that the request
// carries exactly the expected credentials (none when key is empty) and counts every request.
func cataloguePeer(t *testing.T, kind, key string, hits *atomic.Int32) *httptest.Server {
	t.Helper()
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if r.Method != http.MethodGet || r.URL.Path != "/models" || r.URL.RawQuery != "" {
			t.Errorf("unexpected request %s %v", r.Method, r.URL)
		}
		header, want := "Authorization", "Bearer "+key
		switch kind {
		case "anthropic":
			header, want = "x-api-key", key
		case "gemini":
			header, want = "x-goog-api-key", key
		}
		if key == "" {
			if r.Header.Get("Authorization") != "" {
				t.Errorf("credentials were sent although none were supplied")
			}
		} else if r.Header.Get(header) != want {
			t.Errorf("%s = %q, want the supplied key", header, r.Header.Get(header))
		}
		if kind == "gemini" {
			fmt.Fprint(w, `{"models":[{"name":"models/writer","supportedGenerationMethods":["generateContent"]},{"name":"models/vector","supportedGenerationMethods":["embedContent"]}]}`)
			return
		}
		fmt.Fprintf(w, `{"data":[{"id":"writer"},{"id":"writer"},{"id":%q},{"id":" "}]}`, key)
	}))
	t.Cleanup(peer.Close)
	return peer
}

func postProviderModels(t *testing.T, srv http.Handler, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	return doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers:models", token, body)
}

func TestProviderModelsPreviewListsAnUnsavedProvider(t *testing.T) {
	for _, kind := range []string{"openai", "openai_compatible", "anthropic", "gemini"} {
		t.Run(kind, func(t *testing.T) {
			srv, _ := newTestServer(t)
			const key = "preview-catalogue-test-value"
			var hits atomic.Int32
			peer := cataloguePeer(t, kind, key, &hits)

			// No name and no default model: the provider only has to be reachable.
			res := postProviderModels(t, srv, "test-token", apitypes.ProviderModelsRequest{Kind: kind, BaseURL: peer.URL, APIKey: key})
			var out apitypes.ProviderModelsResponse
			if res.Code != http.StatusOK || json.Unmarshal(res.Body.Bytes(), &out) != nil || !slices.Equal(out.Models, []string{"writer"}) {
				t.Fatalf("preview -> %d %s", res.Code, res.Body.String())
			}
			if strings.Contains(res.Body.String(), key) || strings.Contains(res.Body.String(), peer.URL) {
				t.Fatalf("response echoes the key or the endpoint: %s", res.Body.String())
			}
			if cc := res.Header().Get("Cache-Control"); cc != "no-store" {
				t.Fatalf("Cache-Control = %q, want no-store", cc)
			}
			if hits.Load() != 1 {
				t.Fatalf("catalogue endpoint hit %d times, want 1", hits.Load())
			}

			// The same response shape as the saved-provider route, and nothing was saved.
			list := doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/providers", "test-token", nil)
			var providers struct{ Items []apitypes.AgentProviderDTO }
			if list.Code != http.StatusOK || json.Unmarshal(list.Body.Bytes(), &providers) != nil || len(providers.Items) != 0 || strings.Contains(list.Body.String(), key) {
				t.Fatalf("previewing registered a provider or leaked the key: %s", list.Body.String())
			}
		})
	}
}

func TestProviderModelsPreviewKeylessCompatibleEndpoint(t *testing.T) {
	srv, _ := newTestServer(t)
	var hits atomic.Int32
	peer := cataloguePeer(t, "openai_compatible", "", &hits)
	res := postProviderModels(t, srv, "test-token", map[string]any{"kind": "openai_compatible", "base_url": peer.URL})
	var out apitypes.ProviderModelsResponse
	if res.Code != http.StatusOK || json.Unmarshal(res.Body.Bytes(), &out) != nil || !slices.Equal(out.Models, []string{"writer"}) {
		t.Fatalf("keyless preview -> %d %s", res.Code, res.Body.String())
	}
}

func TestProviderModelsPreviewDropsModelIDsThatContainTheKey(t *testing.T) {
	srv, _ := newTestServer(t)
	const key = "preview-catalogue-test-value"
	var hits atomic.Int32
	peer := cataloguePeer(t, "openai", key, &hits) // lists an ID equal to the key
	res := postProviderModels(t, srv, "test-token", map[string]any{"kind": "openai", "base_url": peer.URL, "api_key": key})
	if res.Code != http.StatusOK || strings.Contains(res.Body.String(), key) {
		t.Fatalf("preview -> %d %s", res.Code, res.Body.String())
	}
}

func TestProviderModelsPreviewByProviderID(t *testing.T) {
	srv, _ := newTestServer(t)
	const key = "stored-catalogue-test-value"
	var hits atomic.Int32
	peer := cataloguePeer(t, "openai", key, &hits)
	reg := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers", "test-token", map[string]any{
		"kind": "openai", "name": "Editorial", "base_url": peer.URL, "api_key": key, "default_model": "writer",
	})
	var provider apitypes.AgentProviderDTO
	if reg.Code != http.StatusCreated || json.Unmarshal(reg.Body.Bytes(), &provider) != nil {
		t.Fatalf("register -> %d %s", reg.Code, reg.Body.String())
	}

	res := postProviderModels(t, srv, "test-token", apitypes.ProviderModelsRequest{ProviderID: provider.ID})
	var out apitypes.ProviderModelsResponse
	if res.Code != http.StatusOK || json.Unmarshal(res.Body.Bytes(), &out) != nil || !slices.Equal(out.Models, []string{"writer"}) || strings.Contains(res.Body.String(), key) {
		t.Fatalf("by provider_id -> %d %s", res.Code, res.Body.String())
	}
	if hits.Load() != 1 {
		t.Fatalf("catalogue endpoint hit %d times, want 1", hits.Load())
	}

	// The stored key may never travel to an endpoint chosen by the request, and the forms cannot mix.
	before := hits.Load()
	for name, body := range map[string]map[string]any{
		"other endpoint": {"provider_id": provider.ID, "base_url": "https://attacker.example/v1"},
		"other kind":     {"provider_id": provider.ID, "kind": "anthropic"},
		"inline key":     {"provider_id": provider.ID, "api_key": "something-else"},
	} {
		res := postProviderModels(t, srv, "test-token", body)
		if res.Code != http.StatusBadRequest || strings.Contains(res.Body.String(), key) || strings.Contains(res.Body.String(), "something-else") {
			t.Fatalf("%s -> %d %s, want 400", name, res.Code, res.Body.String())
		}
	}
	if res := postProviderModels(t, srv, "test-token", map[string]any{"provider_id": "prov_missing"}); res.Code != http.StatusNotFound {
		t.Fatalf("unknown provider -> %d %s, want 404", res.Code, res.Body.String())
	}
	if hits.Load() != before {
		t.Fatalf("a rejected request still reached the catalogue endpoint")
	}
}

func TestProviderModelsPreviewKeepsTheEndpointGuards(t *testing.T) {
	srv, _ := newTestServer(t)
	const key = "guard-catalogue-test-value"
	var hits atomic.Int32
	peer := cataloguePeer(t, "openai", key, &hits)
	cases := []struct {
		name string
		body any
		code int
	}{
		{"empty body", map[string]any{}, http.StatusBadRequest},
		{"body of the wrong type", "not an object", http.StatusBadRequest},
		{"unknown kind", map[string]any{"kind": "carrier-pigeon", "api_key": key}, http.StatusBadRequest},
		{"plain http to a public host", map[string]any{"kind": "openai", "base_url": "http://example.com/v1", "api_key": key}, http.StatusBadRequest},
		{"plain http to a metadata address", map[string]any{"kind": "openai", "base_url": "http://169.254.169.254/latest", "api_key": key}, http.StatusBadRequest},
		{"plain http to a private address", map[string]any{"kind": "openai", "base_url": "http://192.168.1.10:8080/v1", "api_key": key}, http.StatusBadRequest},
		{"other scheme", map[string]any{"kind": "openai", "base_url": "ftp://example.com/v1", "api_key": key}, http.StatusBadRequest},
		{"credentials in the URL", map[string]any{"kind": "openai", "base_url": "https://user:pw@example.com/v1", "api_key": key}, http.StatusBadRequest},
		{"query in the URL", map[string]any{"kind": "openai", "base_url": "https://example.com/v1?x=1", "api_key": key}, http.StatusBadRequest},
		{"key pasted into the URL", map[string]any{"kind": "openai", "base_url": "https://example.com/" + key, "api_key": key}, http.StatusBadRequest},
		{"key with a line break", map[string]any{"kind": "openai", "base_url": peer.URL, "api_key": key + "\nX-Evil: 1"}, http.StatusBadRequest},
		{"missing key for a hosted provider", map[string]any{"kind": "openai", "base_url": peer.URL}, http.StatusBadRequest},
		{"no token", nil, http.StatusForbidden},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			token := "test-token"
			body := tc.body
			if tc.name == "no token" {
				token, body = "", map[string]any{"kind": "openai", "base_url": peer.URL, "api_key": key}
			}
			res := postProviderModels(t, srv, token, body)
			if res.Code != tc.code {
				t.Fatalf("-> %d %s, want %d", res.Code, res.Body.String(), tc.code)
			}
			if strings.Contains(res.Body.String(), key) {
				t.Fatalf("error response echoes the key: %s", res.Body.String())
			}
		})
	}
	if hits.Load() != 0 {
		t.Fatalf("a rejected request reached the catalogue endpoint %d times", hits.Load())
	}
}

func TestProviderModelsPreviewDoesNotFollowRedirects(t *testing.T) {
	srv, _ := newTestServer(t)
	const key = "redirect-catalogue-test-value"
	var landed atomic.Int32
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		landed.Add(1)
		fmt.Fprint(w, `{"data":[{"id":"stolen"}]}`)
	}))
	defer target.Close()
	hop := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL+"/models", http.StatusFound)
	}))
	defer hop.Close()

	res := postProviderModels(t, srv, "test-token", map[string]any{"kind": "openai", "base_url": hop.URL, "api_key": key})
	if res.Code != http.StatusBadRequest || landed.Load() != 0 || strings.Contains(res.Body.String(), "stolen") || strings.Contains(res.Body.String(), key) {
		t.Fatalf("redirect -> %d %s (followed %d times)", res.Code, res.Body.String(), landed.Load())
	}
}

func TestProviderChangesPreserveUneditedFields(t *testing.T) {
	srv, _ := newTestServer(t)
	const route = "/api/v1/agent/providers"
	const sample = "local-fixture-value"
	call := func(method, tail string, body map[string]any, status int) []byte {
		t.Helper()
		res := doJSONReq(t, srv, method, route+tail, builtinToken, body)
		if res.Code != status || strings.Contains(res.Body.String(), sample) {
			t.Fatalf("%s returned %d, expected %d and a public response", method, res.Code, status)
		}
		return res.Body.Bytes()
	}
	var p apitypes.AgentProviderDTO
	created := call(http.MethodPost, "", map[string]any{"kind": "openai", "name": "Press", "base_url": "https://example.test/v1", "api_key": sample, "default_model": "editor"}, http.StatusCreated)
	if json.Unmarshal(created, &p) != nil || p.ID == "" || !p.HasAPIKey {
		t.Fatal("provider not created")
	}
	path := "/" + p.ID
	call(http.MethodPatch, path, map[string]any{"base_url": "https://other.example.test/v1"}, http.StatusBadRequest)
	call(http.MethodPost, path+":unknown", nil, http.StatusNotFound)
	call(http.MethodPatch, path, map[string]any{"name": "Edition"}, http.StatusOK)
	var listed struct{ Items []apitypes.AgentProviderDTO }
	if json.Unmarshal(call(http.MethodGet, "", nil, http.StatusOK), &listed) != nil || len(listed.Items) != 1 {
		t.Fatal("single provider missing")
	}
	current := listed.Items[0]
	if !current.HasAPIKey || current.Name != "Edition" || current.DefaultModel != p.DefaultModel || current.BaseURL != p.BaseURL || current.CreatedAt != p.CreatedAt {
		t.Error("partial change did not keep existing provider values")
	}
	var cleared apitypes.AgentProviderDTO
	if json.Unmarshal(call(http.MethodPatch, path, map[string]any{"clear_api_key": true}, http.StatusOK), &cleared) != nil || cleared.HasAPIKey {
		t.Error("clear was not applied")
	}
	call(http.MethodDelete, path, nil, http.StatusOK)
	call(http.MethodPatch, path, map[string]any{"name": "Old"}, http.StatusNotFound)
}

func TestProviderConnectionTestDoesNotBlockOtherProviderRequests(t *testing.T) {
	srv, _ := newTestServer(t)
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case started <- struct{}{}:
		default:
		}
		<-release
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"OK"}}]}`))
	}))
	defer peer.Close()

	res := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers", builtinToken, map[string]any{
		"kind": "openai_compatible", "name": "Slow", "base_url": peer.URL + "/v1", "default_model": "m",
	})
	if res.Code != http.StatusCreated {
		t.Fatalf("create provider = %d: %s", res.Code, res.Body.String())
	}
	var p apitypes.AgentProviderDTO
	if err := json.Unmarshal(res.Body.Bytes(), &p); err != nil {
		t.Fatal(err)
	}

	testDone := make(chan int, 1)
	go func() {
		r := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers/"+p.ID+":test", builtinToken, nil)
		testDone <- r.Code
	}()

	select {
	case <-started:
	case <-time.After(2 * time.Second):
		close(release)
		t.Fatal("provider test never reached mock server")
	}

	listDone := make(chan int, 1)
	go func() {
		r := doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/providers", builtinToken, nil)
		listDone <- r.Code
	}()

	select {
	case code := <-listDone:
		if code != http.StatusOK {
			close(release)
			t.Fatalf("GET providers returned %d while test in flight", code)
		}
	case <-time.After(500 * time.Millisecond):
		close(release)
		t.Fatal("GET providers blocked on agentMu while provider connection test was in flight")
	}

	close(release)
	if code := <-testDone; code != http.StatusOK {
		t.Fatalf("provider test returned %d", code)
	}
}
