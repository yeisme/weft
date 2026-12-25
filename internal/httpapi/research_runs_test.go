package httpapi_test

// The routes of research from links: a real library, the built-in Agent asking a scripted model and a reader that knows
// two invented pages.

import (
	"context"
	"encoding/json"
	"fmt"
	"image"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	linkToken  = "research-test"
	skillsPage = "https://skills.test/skills"
	otherPage  = "https://skills.test/other"
)

// linkWeb is the web the runs read.
type linkWeb struct {
	mu    sync.Mutex
	holds map[string]chan struct{}
}

// hold makes reading an address wait until the returned function is called.
func (w *linkWeb) hold(address string) func() {
	w.mu.Lock()
	defer w.mu.Unlock()
	ch := make(chan struct{})
	w.holds[address] = ch
	return sync.OnceFunc(func() { close(ch) })
}

func (w *linkWeb) Read(ctx context.Context, rawURL string, _ webpage.ReadOptions) (webpage.Page, error) {
	address, err := webpage.Normalize(rawURL)
	if err != nil {
		return webpage.Page{}, err
	}
	w.mu.Lock()
	hold := w.holds[address]
	w.mu.Unlock()
	if hold != nil {
		select {
		case <-hold:
		case <-ctx.Done():
			return webpage.Page{}, ctx.Err()
		}
	}
	page := webpage.Page{URL: address, FinalURL: address, Host: "skills.test", Site: "Skill Library", Kind: "article"}
	switch address {
	case skillsPage:
		page.Title, page.Description = "Skill library", "Small skills for illustrators."
		page.Text = "# Skill library\n\nSmall recipes for illustrators and video makers, each with an example. Updated every week."
	case otherPage:
		page.Title = "Other skills"
		page.Text = "# Other skills\n\nA second page of recipes."
	default:
		page.Notice = webpage.NoticeMissing
	}
	return page, nil
}

func (w *linkWeb) Cover(context.Context, webpage.Page) (image.Image, error) { return nil, nil }
func (w *linkWeb) Icon(context.Context, webpage.Page) string                { return "" }

// linkModel answers each kind of prompt and keeps what it was asked.
type linkModel struct {
	mu      sync.Mutex
	prompts []string
	srv     *httptest.Server
}

func newLinkModel(t *testing.T) *linkModel {
	m := &linkModel{}
	m.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var body struct {
			Messages []struct{ Content string } `json:"messages"`
		}
		if json.Unmarshal(raw, &body) != nil || len(body.Messages) == 0 {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		prompt := body.Messages[len(body.Messages)-1].Content
		m.mu.Lock()
		m.prompts = append(m.prompts, prompt)
		m.mu.Unlock()
		answer := `{"say":"Reading it","notes":[{"source":1,"text":"Small recipes with examples"}],"open":[],"search":[],"enough":true}`
		switch {
		case strings.Contains(prompt, "## The report just written"):
			answer = `{"related":[],"tags":["storyboard","skills"],"folder":"References"}`
		case strings.Contains(prompt, "## Write a short report"):
			answer = `{"headline":"A library of small recipes for illustrators","points":[{"text":"Each recipe comes with an example.","sources":[1],"inferred":false}],"gaps":["The license"],"next":["Try one recipe"]}`
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]string{"content": answer}}},
			"usage":   map[string]int{"prompt_tokens": 100, "completion_tokens": 20},
		})
	}))
	t.Cleanup(m.srv.Close)
	return m
}

func (m *linkModel) saw(text string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return slices.ContainsFunc(m.prompts, func(p string) bool { return strings.Contains(p, text) })
}

type linkServer struct {
	t     *testing.T
	srv   *httpapi.Server
	vault *ingest.Service
	web   *linkWeb
	model *linkModel
}

func newLinkServer(t *testing.T, withModel bool) *linkServer {
	t.Helper()
	ctx := context.Background()
	dir := t.TempDir()
	hub := events.NewHub(256)
	vault, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	web := &linkWeb{holds: map[string]chan struct{}{}}
	model := newLinkModel(t)
	if withModel {
		provider := domain.AgentProvider{ID: "prv_fake", Name: "Fake", Kind: "openai_compatible", DefaultModel: "fake-1", BaseURL: model.srv.URL, IsDefault: true}
		if err := vault.Store().SaveProvider(ctx, store.ProviderRecord{AgentProvider: provider}); err != nil {
			t.Fatal(err)
		}
	}
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vault, Events: hub})
	srv := httpapi.NewServer(core, httpapi.Options{DataDir: dir, APIToken: linkToken, VaultService: vault,
		Capture: capture.NewServiceWithReader(vault, web)})
	t.Cleanup(func() {
		srv.Close()
		_ = vault.Close()
	})
	return &linkServer{t: t, srv: srv, vault: vault, web: web, model: model}
}

// call makes one request and, when the status is the expected one, decodes the answer into out.
func (s *linkServer) call(method, path string, body any, want int, out any, headers ...string) {
	s.t.Helper()
	var reader io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		reader = strings.NewReader(string(raw))
	}
	req := httptest.NewRequest(method, "http://127.0.0.1"+path, reader)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(httpapi.TokenHeaderName, linkToken)
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	s.srv.ServeHTTP(rec, req)
	if rec.Code != want {
		s.t.Fatalf("%s %s: %d, want %d: %s", method, path, rec.Code, want, rec.Body.String())
	}
	if out != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			s.t.Fatalf("%s %s: %v: %s", method, path, err, rec.Body.String())
		}
	}
}

func (s *linkServer) start(body map[string]any) apitypes.StartResearchRunResponse {
	s.t.Helper()
	var out apitypes.StartResearchRunResponse
	s.call(http.MethodPost, "/api/v1/research/runs", body, http.StatusAccepted, &out)
	return out
}

func (s *linkServer) get(id string) apitypes.ResearchRunDTO {
	s.t.Helper()
	var out apitypes.ResearchRunDTO
	s.call(http.MethodGet, "/api/v1/research/runs/"+id, nil, http.StatusOK, &out)
	return out
}

// done waits until the run has ended.
func (s *linkServer) done(id string) apitypes.ResearchRunDTO {
	s.t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for {
		run := s.get(id)
		if run.Status != "queued" && run.Status != "running" {
			return run
		}
		if time.Now().After(deadline) {
			s.t.Fatalf("still %s in %s", run.Status, run.Phase)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func (s *linkServer) list(query string) apitypes.ListResearchRunsResponse {
	s.t.Helper()
	var out apitypes.ListResearchRunsResponse
	s.call(http.MethodGet, "/api/v1/research/runs"+query, nil, http.StatusOK, &out)
	return out
}

func (s *linkServer) assetTags(id string) []string {
	s.t.Helper()
	asset, err := s.vault.Store().GetAsset(context.Background(), id)
	if err != nil {
		s.t.Fatal(err)
	}
	var out []string
	for _, tag := range asset.Tags {
		out = append(out, tag.Key())
	}
	return out
}

func suggestionOf(t *testing.T, run apitypes.ResearchRunDTO, kind string) apitypes.ResearchSuggestionDTO {
	t.Helper()
	i := slices.IndexFunc(run.Suggestions, func(s apitypes.ResearchSuggestionDTO) bool { return s.Kind == kind })
	if i < 0 {
		t.Fatalf("no %s suggestion in %+v", kind, run.Suggestions)
	}
	return run.Suggestions[i]
}

func TestResearchRunRoutesFromALinkToAnAppliedSuggestion(t *testing.T) {
	s := newLinkServer(t, true)
	release := s.web.hold(skillsPage)
	defer release()
	started := s.start(map[string]any{"urls": []string{skillsPage, skillsPage + "?utm_source=chat"}, "origin": "composer", "question": "What is worth taking?"})
	run := started.Run
	if started.Merged != 1 || len(run.Links) != 1 || run.SessionID == "" || run.Question != "What is worth taking?" || run.Report != nil {
		t.Fatalf("started %+v", started)
	}
	// The page is still being read, so the answer did not wait for it.
	if got := s.get(run.ID); got.Status != "queued" && got.Status != "running" {
		t.Fatalf("status %s", got.Status)
	}
	release()

	run = s.done(run.ID)
	if run.Status != "done" || run.Report == nil || run.Report.Headline != "A library of small recipes for illustrators" {
		t.Fatalf("ended %s %q %+v", run.Status, run.Error, run.Report)
	}
	if run.AgentName != "Weft BYOK Agent" || run.Counts.Read != 1 || len(run.Sources) != 1 || run.Sources[0].Status != "ok" || run.Usage == nil {
		t.Fatalf("run %+v", run)
	}

	assetID := run.Links[0].AssetID
	for _, query := range []string{"", "?unread=1", "?status=done", "?session_id=" + run.SessionID, "?asset_id=" + assetID} {
		if got := s.list(query); len(got.Items) != 1 || got.Items[0].ID != run.ID || got.Unread != 1 || got.Active != 0 || got.Items[0].AgentName == "" {
			t.Fatalf("list %q: %+v", query, got)
		}
	}
	if got := s.list("?status=failed"); len(got.Items) != 0 || got.Unread != 1 {
		t.Fatalf("failed runs %+v", got)
	}
	var read apitypes.ResearchRunDTO
	s.call(http.MethodPost, "/api/v1/research/runs/"+run.ID+":mark-read", nil, http.StatusOK, &read)
	if !read.Read || s.list("").Unread != 0 || len(s.list("?unread=1").Items) != 0 {
		t.Fatalf("still unread: %+v", read)
	}

	// Search finds the report where it finds the digests of watches.
	var found apitypes.UnifiedSearchResponse
	s.call(http.MethodGet, "/api/v1/search?scope=digests&q=small+recipes", nil, http.StatusOK, &found)
	if found.Total != 1 || found.Counts.Digests != 1 || found.Hits[0].ID != run.ID || found.Hits[0].EntityKind != "digest" ||
		found.Hits[0].Title != run.Report.Headline || found.Hits[0].Route != "/library?asset="+assetID+"&research="+run.ID {
		t.Fatalf("search %+v", found)
	}
	s.call(http.MethodGet, "/api/v1/search?scope=digests&q=nothing-like-it", nil, http.StatusOK, &found)
	if found.Total != 0 {
		t.Fatalf("search %+v", found)
	}
	// The same for an Agent that searches through MCP.
	var tool struct {
		Result struct {
			Content []struct{ Text string } `json:"content"`
		} `json:"result"`
	}
	s.call(http.MethodPost, "/api/v1/mcp", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call",
		"params": map[string]any{"name": "weft_search", "arguments": map[string]any{"query": "small recipes", "scope": "digests"}}}, http.StatusOK, &tool)
	if len(tool.Result.Content) == 0 || !strings.Contains(tool.Result.Content[0].Text, run.ID) {
		t.Fatalf("weft_search %+v", tool)
	}

	tags := suggestionOf(t, run, "tags")
	var listed apitypes.ListTagsResponse
	s.call(http.MethodGet, "/api/v1/tags", nil, http.StatusOK, &listed)
	before, _ := json.Marshal(listed)
	var applied apitypes.ResearchRunDTO
	s.call(http.MethodPost, "/api/v1/research/runs/"+run.ID+":apply", map[string]any{"suggestion_ids": []string{tags.ID}}, http.StatusOK, &applied)
	if got := suggestionOf(t, applied, "tags"); got.State != "applied" {
		t.Fatalf("state %s", got.State)
	}
	if got := s.assetTags(assetID); !slices.Contains(got, "storyboard") {
		t.Fatalf("tags %v", got)
	}
	// The list of tags was asked for a moment ago; it is not answered from memory.
	s.call(http.MethodGet, "/api/v1/tags", nil, http.StatusOK, &listed)
	if after, _ := json.Marshal(listed); strings.Contains(string(before), "storyboard") || !strings.Contains(string(after), "storyboard") {
		t.Fatalf("tags before %s\nafter %s", before, after)
	}
	s.call(http.MethodPost, "/api/v1/changes:undo", map[string]any{}, http.StatusOK, nil)
	if got := s.assetTags(assetID); slices.Contains(got, "storyboard") {
		t.Fatalf("undo left the tags: %v", got)
	}

	folder := suggestionOf(t, run, "folder")
	var dismissed apitypes.ResearchRunDTO
	s.call(http.MethodPost, "/api/v1/research/runs/"+run.ID+":dismiss", map[string]any{"suggestion_ids": []string{folder.ID}}, http.StatusOK, &dismissed)
	if got := suggestionOf(t, dismissed, "folder"); got.State != "dismissed" {
		t.Fatalf("state %s", got.State)
	}

	s.call(http.MethodDelete, "/api/v1/research/runs/"+run.ID, nil, http.StatusNoContent, nil)
	s.call(http.MethodGet, "/api/v1/research/runs/"+run.ID, nil, http.StatusNotFound, nil)
	s.assetTags(assetID) // the saved link stays
}

func TestResearchRunRoutesSteerCancelAndRetry(t *testing.T) {
	s := newLinkServer(t, true)
	release := s.web.hold(skillsPage)
	defer release()
	run := s.start(map[string]any{"urls": []string{skillsPage}, "origin": "composer"}).Run

	var steered apitypes.ResearchRunDTO
	s.call(http.MethodPost, "/api/v1/research/runs/"+run.ID+":steer", map[string]any{"text": "only the free ones"}, http.StatusOK, &steered)
	release()
	ended := s.done(run.ID)
	if ended.Status != "done" || !s.model.saw("only the free ones") {
		t.Fatalf("status %s", ended.Status)
	}
	if !slices.ContainsFunc(ended.Steps, func(step apitypes.ResearchStepDTO) bool { return step.Kind == "steer" }) {
		t.Fatalf("steps %+v", ended.Steps)
	}
	s.call(http.MethodPost, "/api/v1/research/runs/"+run.ID+":steer", map[string]any{"text": "too late"}, http.StatusPreconditionRequired, nil)
	s.call(http.MethodPost, "/api/v1/research/runs/"+run.ID+":retry", nil, http.StatusPreconditionRequired, nil)

	releaseOther := s.web.hold(otherPage)
	defer releaseOther()
	other := s.start(map[string]any{"urls": []string{otherPage}, "origin": "library"}).Run
	var cancelled apitypes.ResearchRunDTO
	s.call(http.MethodPost, "/api/v1/research/runs/"+other.ID+":cancel", nil, http.StatusOK, &cancelled)
	if cancelled.Status != "cancelled" {
		t.Fatalf("status %s", cancelled.Status)
	}
	releaseOther()
	var again apitypes.StartResearchRunResponse
	s.call(http.MethodPost, "/api/v1/research/runs/"+other.ID+":retry", nil, http.StatusAccepted, &again)
	if again.Run.ID != other.ID || again.Run.SessionID != other.SessionID {
		t.Fatalf("retry made another run: %+v", again.Run)
	}
	if got := s.done(other.ID); got.Status != "done" {
		t.Fatalf("status %s %q", got.Status, got.Error)
	}
}

func TestAPromptInAConversationWithAnOpenRunSteersIt(t *testing.T) {
	s := newLinkServer(t, true)
	release := s.web.hold(skillsPage)
	defer release()
	run := s.start(map[string]any{"urls": []string{skillsPage}, "origin": "composer"}).Run
	var out apitypes.AgentPromptResponse
	s.call(http.MethodPost, "/api/v1/agent/sessions/"+run.SessionID+"/messages", map[string]any{"prompt": "only the free ones"}, http.StatusAccepted, &out)
	release()
	if out.RunID != run.ID || !out.Queued {
		t.Fatalf("%+v", out)
	}
	if got := s.done(run.ID); got.Status != "done" || !s.model.saw("only the free ones") {
		t.Fatalf("%s", got.Status)
	}
}

// fromStudio is a prompt the way Studio sends one: it queues when it sees the conversation running.
func fromStudio(running bool) map[string]any {
	return map[string]any{"prompt": "only the free ones", "async": true, "queue": running, "locale": "en"}
}

func (s *linkServer) session(id string) apitypes.AgentSessionDTO {
	s.t.Helper()
	var out apitypes.AgentSessionDTO
	s.call(http.MethodGet, "/api/v1/agent/sessions/"+id, nil, http.StatusOK, &out)
	return out
}

func roles(sess apitypes.AgentSessionDTO) (out []string) {
	for _, m := range sess.Messages {
		role := m.Role
		if m.ProviderMode == "research" {
			role += " research"
		}
		out = append(out, role)
	}
	return out
}

func TestAPromptFromStudioSteersARunningRunAndStartsNoTurn(t *testing.T) {
	for _, path := range []string{"/api/v1/acp/sessions/%s:prompt", "/api/v1/agent/sessions/%s:prompt"} {
		s := newLinkServer(t, true)
		release := s.web.hold(skillsPage)
		defer release()
		run := s.start(map[string]any{"urls": []string{skillsPage}, "origin": "composer"}).Run
		var out apitypes.AgentPromptResponse
		s.call(http.MethodPost, fmt.Sprintf(path, run.SessionID), fromStudio(true), http.StatusAccepted, &out)
		release()
		if got := s.done(run.ID); out.RunID != run.ID || out.TurnID != "" || got.Status != "done" || !s.model.saw("only the free ones") {
			t.Fatalf("%s: %+v, run %s", path, out, got.Status)
		}
		// The question, the word and the report: no turn of the conversation ran beside the research.
		if got := roles(s.session(run.SessionID)); !slices.Equal(got, []string{"user research", "user research", "assistant research"}) {
			t.Fatalf("%s: %v", path, got)
		}
	}
}

func TestAPromptAfterTheRunHasEndedStartsAnOrdinaryTurn(t *testing.T) {
	s := newLinkServer(t, true)
	run := s.start(map[string]any{"urls": []string{skillsPage}, "origin": "composer"}).Run
	ended := s.done(run.ID)

	// Studio asks first whether the history may go to the chosen Agent. It may: that Agent did the research.
	var preview struct {
		Required *bool `json:"confirmation_required"`
	}
	s.call(http.MethodPost, "/api/v1/acp/sessions/"+run.SessionID+":preview", fromStudio(false), http.StatusOK, &preview)
	if preview.Required == nil || *preview.Required {
		t.Fatalf("preview %+v", preview)
	}
	var out apitypes.AgentPromptResponse
	s.call(http.MethodPost, "/api/v1/acp/sessions/"+run.SessionID+":prompt", fromStudio(false), http.StatusAccepted, &out)
	if out.TurnID == "" || out.RunID == run.ID {
		t.Fatalf("no turn of its own: %+v", out)
	}
	deadline := time.Now().Add(20 * time.Second)
	sess := s.session(run.SessionID)
	for len(sess.Messages) < 4 || sess.Status == "running" {
		if time.Now().After(deadline) {
			t.Fatalf("%s %v", sess.Status, roles(sess))
		}
		time.Sleep(10 * time.Millisecond)
		sess = s.session(run.SessionID)
	}
	if got := roles(sess); !slices.Equal(got, []string{"user research", "assistant research", "user", "assistant"}) {
		t.Fatalf("%v", got)
	}
	if now := s.get(run.ID); len(now.Steps) != len(ended.Steps) || now.Question != ended.Question {
		t.Fatalf("the run was changed: %+v", now)
	}
}

func TestStoppingFromStudioStopsTheRunAndNoReportFollows(t *testing.T) {
	// The first is Studio's stop button; the other two are the older routes.
	for _, path := range []string{"/api/v1/agent/sessions/%s:cancel", "/api/v1/agent/sessions/%s/cancel", "/api/v1/acp/sessions/%s/cancel"} {
		s := newLinkServer(t, true)
		release := s.web.hold(skillsPage)
		run := s.start(map[string]any{"urls": []string{skillsPage}, "origin": "composer"}).Run
		var answer struct {
			Cancelled *bool  `json:"cancelled"`
			Status    string `json:"status"`
		}
		s.call(http.MethodPost, fmt.Sprintf(path, run.SessionID), nil, http.StatusOK, &answer)
		got := s.done(run.ID)
		release()
		if strings.HasSuffix(path, "/cancel") && (answer.Cancelled == nil || !*answer.Cancelled) {
			t.Fatalf("%s: answered that nothing was stopped: %+v", path, answer)
		}
		time.Sleep(40 * time.Millisecond) // anything still on its way would arrive now
		sess := s.session(run.SessionID)
		if answer.Status != "cancelled" || got.Status != "cancelled" || got.Report != nil || sess.Status != "cancelled" {
			t.Fatalf("%s: answer %+v, run %s, conversation %s", path, answer, got.Status, sess.Status)
		}
		if len(sess.Messages) != 2 || sess.Messages[1].ContentMarkdown != "Stopped before anything was saved." {
			t.Fatalf("%s: a report followed: %v %q", path, roles(sess), sess.Messages[len(sess.Messages)-1].ContentMarkdown)
		}
	}
}

func TestARunOnACardAlreadyInTheLibraryCarriesItFromTheFirstAnswer(t *testing.T) {
	s := newLinkServer(t, true)
	card := s.done(s.start(map[string]any{"urls": []string{skillsPage}, "origin": "composer"}).Run.ID).Links[0].AssetID
	release := s.web.hold(skillsPage)
	defer release()
	again := s.start(map[string]any{"urls": []string{skillsPage + "?utm_source=tile", otherPage}, "origin": "library"}).Run
	if card == "" || again.Links[0].AssetID != card || again.Links[1].AssetID != "" {
		t.Fatalf("card %q, links %+v", card, again.Links)
	}
	if got := s.list("?asset_id=" + card); len(got.Items) != 2 || got.Items[0].ID != again.ID {
		t.Fatalf("runs of the card %+v", got.Items)
	}
	release()
	ended := s.done(again.ID)
	if ended.Links[0].AssetID != card || ended.Links[1].AssetID == "" {
		t.Fatalf("links at the end %+v", ended.Links)
	}
}

func TestResearchRunRoutesSayWhatIsWrongInTheLanguageOfThePerson(t *testing.T) {
	s := newLinkServer(t, true)
	var out apitypes.ErrorEnvelope
	s.call(http.MethodPost, "/api/v1/research/runs", map[string]any{"urls": []string{"not a link"}}, http.StatusBadRequest, &out, "Accept-Language", "zh-CN")
	if !strings.HasPrefix(out.Error.Message, "这不是一个网址") {
		t.Fatalf("message %q", out.Error.Message)
	}
	s.call(http.MethodPost, "/api/v1/research/runs", map[string]any{"urls": []string{}}, http.StatusBadRequest, &out)
	if out.Error.Message != "at least one link is needed" {
		t.Fatalf("message %q", out.Error.Message)
	}
	s.call(http.MethodGet, "/api/v1/research/runs/rsr_missing", nil, http.StatusNotFound, nil)
	s.call(http.MethodPost, "/api/v1/research/runs/rsr_missing:cancel", nil, http.StatusNotFound, nil)
	s.call(http.MethodPost, "/api/v1/research/runs/rsr_missing:wave", nil, http.StatusNotFound, nil)
	s.call(http.MethodPost, "/api/v1/research/runs/rsr_missing", nil, http.StatusNotFound, nil)
}

func TestResearchSettingsRoutes(t *testing.T) {
	s := newLinkServer(t, true)
	other, err := s.vault.Store().SaveACPAgent(context.Background(), domain.ACPAgent{Slug: "other-cli", Name: "Other CLI",
		Kind: domain.AgentKindHeadlessCLI, Command: "other-agent", Enabled: true, TimeoutSec: 60})
	if err != nil {
		t.Fatal(err)
	}
	var got apitypes.ResearchSettingsDTO
	s.call(http.MethodGet, "/api/v1/research/settings", nil, http.StatusOK, &got)
	if !got.Auto || got.Effective.Name != "Weft BYOK Agent" || !got.Effective.Usable || got.Effective.Search != "none" || got.Limits.MaxPages == 0 {
		t.Fatalf("settings %+v", got)
	}
	i := slices.IndexFunc(got.Choices, func(a apitypes.ResearchAgentDTO) bool { return a.AgentID == other.ID })
	if i < 0 || got.Choices[i].Usable || got.Choices[i].Reason != "has_tools" {
		t.Fatalf("choices %+v", got.Choices)
	}

	var refused apitypes.ErrorEnvelope
	s.call(http.MethodPut, "/api/v1/research/settings", map[string]any{"auto": true, "agent_id": other.ID}, http.StatusBadRequest, &refused, "Accept-Language", "zh")
	if !strings.Contains(refused.Error.Message, "关不掉自带工具") {
		t.Fatalf("message %q", refused.Error.Message)
	}
	s.call(http.MethodPut, "/api/v1/research/settings", map[string]any{"auto": false, "limits": map[string]int{"max_pages": 3, "max_searches": 1, "max_minutes": 2}}, http.StatusOK, &got)
	s.call(http.MethodGet, "/api/v1/research/settings", nil, http.StatusOK, &got)
	if got.Auto || got.Limits != (apitypes.ResearchLimitsDTO{MaxPages: 3, MaxSearches: 1, MaxMinutes: 2}) {
		t.Fatalf("saved %+v", got)
	}
	if run := s.start(map[string]any{"urls": []string{skillsPage}, "origin": "composer"}).Run; run.Limits != got.Limits {
		t.Fatalf("limits of a run %+v", run.Limits)
	}
}

func TestResearchSettingsSayWhenNoModelIsConnected(t *testing.T) {
	s := newLinkServer(t, false)
	var got apitypes.ResearchSettingsDTO
	s.call(http.MethodGet, "/api/v1/research/settings", nil, http.StatusOK, &got)
	if got.Effective.Usable || got.Effective.Reason != "no_provider" {
		t.Fatalf("effective %+v", got.Effective)
	}
}
