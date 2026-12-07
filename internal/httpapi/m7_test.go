package httpapi_test

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/pack"
	"github.com/yeisme/weft/pkg/apitypes"
)

func jsonBody(t *testing.T, v any) string {
	t.Helper()
	b, e := json.Marshal(v)
	if e != nil {
		t.Fatal(e)
	}
	return string(b)
}

func TestM7DemosMediaAndPack(t *testing.T) {
	v := m5Vault(t)
	s := httpapi.NewServer(&vaultMockService{newMockService(), v}, httpapi.Options{DataDir: t.TempDir(), APIToken: "owner"})
	c := studioClient{t, s}
	var seed struct {
		Items  []apitypes.TemplateDemoDTO
		Reused bool
	}
	c.call("POST", "demos:seed", "", "", false, 403, nil)
	c.call("POST", "demos:seed", "", "", true, 200, &seed)
	if seed.Reused || len(seed.Items) < 5 {
		t.Fatal(seed)
	}
	c.call("POST", "demos:seed", "", "", true, 200, &seed)
	if !seed.Reused {
		t.Fatal("seed not reused")
	}
	kinds := map[string]bool{}
	for _, d := range seed.Items {
		kinds[d.MediaKind] = true
		if len(d.VariablesJSON) == 0 || d.Source != "vault" {
			t.Fatal(d)
		}
		r := httptest.NewRequest("GET", "http://localhost"+d.MediaURL+"?variant=preview1024", nil)
		r.Header.Set("Range", "bytes=0-3")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != 206 {
			t.Fatal(d, w.Code)
		}
		if d.MediaKind == "audio" && w.Body.String() != "RIFF" {
			t.Fatal("invalid WAV")
		}
		if d.MediaKind == "interactive" && w.Header().Get("Content-Security-Policy") != "sandbox allow-scripts; default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" {
			t.Fatal(w.Header())
		}
	}
	for _, k := range []string{"image", "audio", "interactive", "document"} {
		if !kinds[k] {
			t.Fatal(k)
		}
	}
	for _, tt := range []struct{ file, data, mime string }{{"overlay.svg", "<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml"}, {"brief.md", "# Cue sheet", "text/markdown"}} {
		var b bytes.Buffer
		mp := multipart.NewWriter(&b)
		p, _ := mp.CreateFormFile("file", tt.file)
		io.WriteString(p, tt.data)
		mp.Close()
		r := httptest.NewRequest("POST", "http://localhost/api/v1/vault/assets:ingest", &b)
		r.Header.Set("Content-Type", mp.FormDataContentType())
		r.Header.Set("X-Weft-Token", "owner")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		var got apitypes.IngestAssetResponse
		if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &got) != nil || got.Asset.Blob.MIME != tt.mime {
			t.Fatal(w.Code, w.Body.String())
		}
		if tt.mime == "image/svg+xml" {
			g := httptest.NewRecorder()
			s.ServeHTTP(g, httptest.NewRequest("GET", "http://localhost"+got.Asset.MediaURL, nil))
			if !strings.Contains(g.Header().Get("Content-Security-Policy"), "sandbox allow-scripts;") || g.Header().Get("X-Content-Type-Options") != "nosniff" {
				t.Fatal(g.Header())
			}
		}
	}
	var created apitypes.TemplateDemoDTO
	c.call("POST", "demos", jsonBody(t, map[string]any{"repo_id": "official", "package": "writing", "solution_id": "ai-drama-format-strategy", "title": "Copy", "media_asset_id": seed.Items[0].MediaAssetID}), "", true, 201, &created)
	c.call("PATCH", "demos/"+created.ID, `{"is_featured":true,"title":"Updated","position":9}`, "", true, 200, &created)
	if !created.IsFeatured || created.Position != 9 {
		t.Fatal(created)
	}
	c.call("DELETE", "demos/"+created.ID, "", "", true, 200, nil)
	var filtered struct {
		Items []apitypes.TemplateDemoDTO
		Total int
	}
	c.call("GET", "demos?media_kind=audio&repo_id=official&featured_only=true", "", "", false, 200, &filtered)
	if filtered.Total != 1 || filtered.Items[0].MediaMIME != "audio/wav" {
		t.Fatal(filtered)
	}
	var project apitypes.DramaProjectDTO
	c.call("POST", "drama/projects", `{"title":"Pack"}`, "", true, 201, &project)
	for _, d := range seed.Items {
		c.call("POST", "drama/projects/"+project.ID+"/items", jsonBody(t, map[string]any{"title": d.Title, "stage": "shot", "solution_ref": "promptrepo://official/" + d.Package + "/" + d.SolutionID + "@1.0.0"}), "", true, 201, nil)
	}
	archive := c.call("POST", "drama/projects/"+project.ID+":export-pack", "{}", "", true, 200, nil).Body.Bytes()
	z, e := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if e != nil {
		t.Fatal(e)
	}
	f, e := z.Open("manifest.json")
	if e != nil {
		t.Fatal(e)
	}
	var manifest pack.Manifest
	if e = json.NewDecoder(f).Decode(&manifest); e != nil {
		t.Fatal(e)
	}
	f.Close()
	if len(manifest.TemplateDemos) != len(seed.Items) {
		t.Fatal(manifest.TemplateDemos)
	}
	other := studioClient{t, httpapi.NewServer(&vaultMockService{newMockService(), m5Vault(t)}, httpapi.Options{DataDir: t.TempDir(), APIToken: "owner"})}
	other.upload(archive, false)
	other.call("GET", "demos", "", "", false, 200, &filtered)
	if filtered.Total != len(seed.Items) {
		t.Fatal(filtered)
	}
}

func TestM7ProviderProfileAndRun(t *testing.T) {
	dir := t.TempDir()
	v := m5Vault(t)
	c := studioClient{t, httpapi.NewServer(&vaultMockService{newMockService(), v}, httpapi.Options{DataDir: dir, APIToken: "owner"})}
	key := strings.Repeat("Q", 16) + t.Name()
	var p apitypes.AgentProviderDTO
	rec := c.call("POST", "agent/providers", jsonBody(t, map[string]any{"name": "Model", "kind": "gemini", "default_model": "test", "api_key": key, "is_default": true}), "", true, 201, &p)
	if !p.HasAPIKey || strings.Contains(rec.Body.String(), key) {
		t.Fatal(rec.Body)
	}
	cred := filepath.Join(dir, "remote_credentials.json")
	st, e := os.Stat(cred)
	if e != nil || st.Mode().Perm() != 0600 {
		t.Fatal(st, e)
	}
	var dbDump string
	if e := v.Store().DB().QueryRow("SELECT name||kind||base_url||default_model||credential_ref FROM agent_providers").Scan(&dbDump); e != nil || strings.Contains(dbDump, key) {
		t.Fatal("credential in DB", e)
	}
	c.call("PATCH", "agent/providers/"+p.ID, `{"api_key":""}`, "", true, 200, &p)
	if p.HasAPIKey {
		t.Fatal(p)
	}
	b, _ := os.ReadFile(cred)
	if bytes.Contains(b, []byte(key)) {
		t.Fatal("credential survived clear")
	}
	c.call("DELETE", "agent/providers/"+p.ID, "", "", true, 200, nil)
	var profiles struct{ Items []apitypes.AgentProfileDTO }
	c.call("GET", "agents", "", "", false, 200, &profiles)
	if len(profiles.Items) != 4 {
		t.Fatal(profiles)
	}
	c.call("DELETE", "agents/drama-director", "", "", true, 400, nil)
	var custom apitypes.AgentProfileDTO
	c.call("POST", "agents", `{"name":"Editor","allowed_tools":["weft_drama_get"]}`, "", true, 201, &custom)
	c.call("PATCH", "agents/"+custom.ID, `{"name":"Cut editor"}`, "", true, 200, &custom)
	if custom.Name != "Cut editor" {
		t.Fatal(custom)
	}
	c.call("DELETE", "agents/"+custom.ID, "", "", true, 200, nil)
	var project apitypes.DramaProjectDTO
	c.call("POST", "drama/projects", `{"title":"Take one"}`, "", true, 201, &project)
	var item apitypes.DramaStageItemDTO
	c.call("POST", "drama/projects/"+project.ID+"/items", `{"stage":"shot","title":"Opening","compiled_output":"Wide"}`, "", true, 201, &item)
	body := jsonBody(t, map[string]any{"agent_id": "drama-director", "prompt": "Improve pacing", "context_kind": "drama", "context_ref": project.ID})
	var run domain.AgentRun
	c.call("POST", "agent/runs", body, "", false, 403, nil)
	c.call("POST", "agent/runs", body, "", true, 200, &run)
	if run.Mode != "offline_fallback" || len(run.ToolCalls) == 0 || len(run.Proposals) != 1 || run.Proposals[0].BeforeText != "Wide" {
		t.Fatal(run)
	}
	var updated struct{ Run domain.AgentRun }
	for i := 0; i < 2; i++ {
		c.call("POST", "agent/runs/"+run.ID+":apply-proposal", `{"proposal_id":"prop_1"}`, "", true, 200, &updated)
		if updated.Run.AppliedCount != 1 {
			t.Fatal(updated)
		}
	}
	c.call("GET", "drama/projects/"+project.ID, "", "", false, 200, &project)
	if project.Items[0].CompiledOutput != run.Proposals[0].AfterText {
		t.Fatal(project)
	}
}

func TestM7TranslationMCPAndInsights(t *testing.T) {
	c := studioClient{t, httpapi.NewServer(&vaultMockService{newMockService(), m5Vault(t)}, httpapi.Options{DataDir: t.TempDir(), APIToken: "owner"})}
	var tr apitypes.TemplateTranslateResponse
	const base = "repos/official/solutions/image/hero-beta"
	c.call("POST", base+":translate", `{"target_locale":"zh-CN","glossary":{"cleanly":"清晰"}}`, "", false, 200, &tr)
	if !tr.FidelityOK || len(tr.PlaceholdersPreserved) != 1 || !strings.Contains(tr.TranslatedBody, "清晰") {
		t.Fatal(tr)
	}
	body := jsonBody(t, map[string]string{"target_locale": "zh-CN", "translated_body": tr.TranslatedBody})
	c.call("POST", base+":apply-translation", body, "", false, 403, nil)
	c.call("POST", base+":apply-translation", body, "", true, 403, nil)
	rpc := func(method string, params any, auth bool, status int) string {
		return c.call("POST", "mcp", jsonBody(t, map[string]any{"jsonrpc": "2.0", "id": 1, "method": method, "params": params}), "", auth, status, nil).Body.String()
	}
	for _, m := range []string{"initialize", "tools/list", "resources/list", "prompts/list"} {
		if strings.Contains(rpc(m, map[string]any{}, false, 200), `"error":`) {
			t.Fatal(m)
		}
	}
	if !strings.Contains(rpc("resources/read", map[string]string{"uri": "weft://template/official/image/hero-beta"}, false, 200), "hero-beta") {
		t.Fatal("template resource")
	}
	if !strings.Contains(rpc("tools/call", map[string]any{"name": "weft_template_search", "arguments": map[string]any{"repo_id": "official"}}, false, 200), "hero-beta") {
		t.Fatal("tool search")
	}
	rpc("tools/call", map[string]any{"name": "weft_asset_ingest", "arguments": map[string]any{}}, false, 403)
	rpc("tools/call", map[string]any{"name": "weft_template_translate", "arguments": map[string]any{"apply": true}}, false, 403)
	if !strings.Contains(rpc("resources/read", map[string]string{"uri": "weft://overview/analytics"}, false, 200), "radar_dimensions") {
		t.Fatal("overview resource")
	}
	var status apitypes.MCPStatusResponse
	c.call(http.MethodGet, "mcp/status", "", "", false, 200, &status)
	if status.ToolCount != 14 || len(status.Tools[0].InputSchema) == 0 || status.HTTPEndpoint != "/api/v1/mcp" || len(status.ClientSnippets) != 5 || len(status.RecentCalls) == 0 {
		t.Fatal(status)
	}
	var overview apitypes.OverviewAnalyticsResponse
	c.call("GET", "analytics/overview?repo_id=official", "", "", false, 200, &overview)
	m := overview.M7Insights
	if len(m.RadarDimensions) != 6 || len(m.MediaKinds) != 5 || m.AgentMCPTelemetry.TotalMCPCalls < 1 || len(m.TranslationHealth) == 0 {
		t.Fatal(m)
	}
}

func TestM7WritableTranslationAndNativePrompt(t *testing.T) {
	mock := newMockService()
	src := domain.SolutionKey{Repo: "official", Package: "image", ID: "hero-beta"}
	k := domain.SolutionKey{Repo: "mine", Package: "image", ID: "ai-drama-hero"}
	sol := mock.solutions[src]
	sol.Key = k
	sol.Roles[0].Contract = &domain.ContractView{Locale: "en", Inputs: []domain.InputSpec{{Name: "subject", Type: domain.InputTypeString, Required: true}}}
	mock.solutions[k] = sol
	mock.repos[k.Repo] = domain.RepoSummary{ID: k.Repo}
	mock.files["mine/image/ai-drama-hero/prompts/main.en.md"] = mock.files["official/image/hero-beta/prompts/main.en.md"]
	mock.files["mine/image/ai-drama-hero/docs/template-zh-CN.md"] = domain.FileContent{RelPath: "docs/template-zh-CN.md", ETag: "old", Content: "Old {{subject}}"}
	c := studioClient{t, httpapi.NewServer(&vaultMockService{mock, m5Vault(t)}, httpapi.Options{DataDir: t.TempDir(), APIToken: "owner"})}
	const base = "repos/mine/solutions/image/ai-drama-hero:apply-translation"
	c.call("POST", base, `{"target_locale":"zh-CN","translated_body":"Changed {{wrong}}"}`, "", true, 400, nil)
	c.call("POST", base, `{"target_locale":"zh-CN","translated_body":"演员 {{subject}}","expected_revision":"rev:stale"}`, "", true, 412, nil)
	c.call("POST", base, `{"target_locale":"zh-CN","translated_body":"演员 {{subject}}","expected_revision":"rev:abc123"}`, "", true, 200, nil)
	if f := mock.files["mine/image/ai-drama-hero/docs/template-zh-CN.md"]; f.Content != "演员 {{subject}}" {
		t.Fatal(f)
	}
	var list struct {
		Result struct {
			Prompts []struct {
				Name      string
				Arguments []struct {
					Name     string
					Required bool
				}
			}
		}
	}
	c.call("POST", "mcp", `{"jsonrpc":"2.0","id":1,"method":"prompts/list"}`, "", false, 200, &list)
	if len(list.Result.Prompts) != 1 || len(list.Result.Prompts[0].Arguments) != 1 || !list.Result.Prompts[0].Arguments[0].Required {
		t.Fatal(list)
	}
	rec := c.call("POST", "mcp", `{"jsonrpc":"2.0","id":2,"method":"prompts/get","params":{"name":"drama/image/ai-drama-hero","arguments":{"subject":"Lin"}}}`, "", false, 200, nil)
	if !strings.Contains(rec.Body.String(), `"messages"`) {
		t.Fatal(rec.Body.String())
	}
}

func TestM7RepoDemoDiscoveryAndContent(t *testing.T) {
	dir, root := t.TempDir(), t.TempDir()
	svc, e := kernel.NewService(kernel.ServiceConfig{DataDir: dir, DisableWatch: true, Vault: m5Vault(t)})
	if e != nil {
		t.Fatal(e)
	}
	defer svc.Close()
	if e = os.WriteFile(filepath.Join(root, "repository.json"), []byte(`{"id":"local","default_locale":"en"}`), 0644); e != nil {
		t.Fatal(e)
	}
	if _, e = svc.RegisterTrustedLocalRepo(t.Context(), root, kernel.RegisterRepoInput{ID: "local"}); e != nil {
		t.Fatal(e)
	}
	k := domain.SolutionKey{Repo: "local", Package: "video", ID: "ai-drama-board"}
	d := filepath.Join(root, "solutions", k.Package, k.ID, "demos")
	if e = os.MkdirAll(d, 0755); e != nil {
		t.Fatal(e)
	}
	for name, data := range map[string]string{"demo.json": `[{"name":"storyboard","file":"card.html","title":"Night"},{"name":"escape","file":"outside.svg"}]`, "card.html": "<!doctype html><p>Night</p>"} {
		if e = os.WriteFile(filepath.Join(d, name), []byte(data), 0644); e != nil {
			t.Fatal(e)
		}
	}
	if e = os.Symlink(filepath.Join(root, "repository.json"), filepath.Join(d, "outside.svg")); e != nil {
		t.Fatal(e)
	}
	ds, e := svc.RepoDemos(t.Context(), k)
	if e != nil || len(ds) != 2 || ds[0].ID != "repo:local/video/ai-drama-board/storyboard" {
		t.Fatal(ds, e)
	}
	srv := httpapi.NewServer(svc, httpapi.Options{DataDir: dir, APIToken: "owner"})
	path := "http://localhost/api/v1/repos/local/solutions/video/ai-drama-board/demos/"
	for _, name := range []string{"storyboard", "escape"} {
		r := httptest.NewRequest("GET", path+name+"/content", nil)
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, r)
		if name == "storyboard" {
			if w.Code != 200 || !strings.Contains(w.Header().Get("Content-Security-Policy"), "sandbox allow-scripts") || !strings.Contains(w.Body.String(), "Night") {
				t.Fatal(w.Code, w.Header())
			}
		} else if w.Code == 200 || strings.Contains(w.Body.String(), root) {
			t.Fatal("escaped demo root")
		}
	}
}

type agentTestTransport func(*http.Request) (*http.Response, error)

func (f agentTestTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestM7LiveRunAndStreamingPreview(t *testing.T) {
	dir := t.TempDir()
	mock := newMockService()
	transport := agentTestTransport(func(r *http.Request) (*http.Response, error) {
		if r.Method != "POST" || r.Header.Get("Authorization") == "" {
			t.Fatal("missing model auth")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"## Take two\nCut to her reaction."}}]}`)), Header: http.Header{}}, nil
	})
	server := httpapi.NewServer(&vaultMockService{mock, m5Vault(t)}, httpapi.Options{DataDir: dir, APIToken: "owner", AgentHTTPClient: &http.Client{Transport: transport}})
	c := studioClient{t, server}
	c.call("POST", "agent/providers", jsonBody(t, map[string]any{"name": "test", "kind": "openai", "default_model": "test", "api_key": strings.Repeat("X", 32)}), "", true, 201, nil)
	var run domain.AgentRun
	c.call("POST", "agent/runs", `{"agent_id":"prompt-refiner","prompt":"Refine the close-up"}`, "", true, 200, &run)
	if run.Mode != "live_llm" || run.Status != "completed" || !strings.Contains(run.ResponseMarkdown, "Take two") {
		t.Fatal(run)
	}
	req := httptest.NewRequest("POST", "http://localhost/api/v1/agent/runs", strings.NewReader(`{"agent_id":"darkroom-critic","prompt":"Review the kit"}`))
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("X-Weft-Token", "owner")
	w := httptest.NewRecorder()
	server.ServeHTTP(w, req)
	for _, event := range []string{"thinking", "tool_call", "delta", "done"} {
		if !strings.Contains(w.Body.String(), "event: "+event+"\n") {
			t.Fatal(w.Body.String())
		}
	}
}
