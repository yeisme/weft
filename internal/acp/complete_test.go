package acp_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

type toolFreeHarness struct {
	st    *store.Store
	creds *agent.Credentials
	mgr   *acp.Manager
	dir   string
}

func newToolFree(t *testing.T) toolFreeHarness {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(context.Background(), filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	creds := agent.NewCredentials(dir)
	mgr := acp.NewManager(st, nil, creds, nil, dir, nil)
	t.Cleanup(func() { mgr.Close(); _ = st.Close() })
	return toolFreeHarness{st: st, creds: creds, mgr: mgr, dir: dir}
}

// fakeScript is a stand-in for claude or codex. It writes down how it was started and prints what the test put in "reply".
const fakeScript = `#!/bin/sh
d="$(cd "$(dirname "$0")" && pwd)"
if [ "$1" = "features" ]; then cat "$d/features" 2>/dev/null; exit 0; fi
pwd -P > "$d/pwd"
printf '%s\n' "$@" > "$d/args"
cat > "$d/stdin"
[ -f "$d/stderr" ] && cat "$d/stderr" >&2
cat "$d/reply" 2>/dev/null
if [ -f "$d/hang" ]; then sleep 30 & echo $! > "$d/child"; wait; fi
[ -f "$d/exit" ] && exit "$(cat "$d/exit")"
exit 0
`

const claudeReply = `{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"model":"claude-x"}
{"type":"assistant","message":{"content":[{"type":"text","text":"{\"ok\":true}"}]}}
{"type":"result","subtype":"success","is_error":false,"result":"{\"ok\":true}","total_cost_usd":0.01,"usage":{"input_tokens":10,"output_tokens":5,"cache_read_input_tokens":3,"cache_creation_input_tokens":2}}
`

const codexReply = `{"type":"thread.started","thread_id":"t1"}
{"type":"item.completed","item":{"type":"reasoning","text":"thinking"}}
{"type":"item.completed","item":{"type":"agent_message","text":"first thoughts"}}
{"type":"item.completed","item":{"type":"agent_message","text":"{\"ok\":true}"}}
{"type":"turn.completed","usage":{"input_tokens":20,"cached_input_tokens":4,"output_tokens":6}}
`

type fakeCLI struct{ dir, path string }

func (f fakeCLI) write(t *testing.T, name, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(f.dir, name), []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func (f fakeCLI) read(t *testing.T, name string) string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(f.dir, name))
	if err != nil {
		t.Fatalf("the fake CLI wrote no %s: %v", name, err)
	}
	return string(raw)
}

func (f fakeCLI) args(t *testing.T) []string {
	t.Helper()
	return strings.Split(strings.TrimSuffix(f.read(t, "args"), "\n"), "\n")
}

// cli installs a fake of claude or codex and registers it as an Agent.
func (h toolFreeHarness) cli(t *testing.T, name, reply string, edit func(*domain.ACPAgent)) (domain.ACPAgent, fakeCLI) {
	t.Helper()
	f := fakeCLI{dir: t.TempDir()}
	f.path = filepath.Join(f.dir, name)
	if err := os.WriteFile(f.path, []byte(fakeScript), 0o755); err != nil {
		t.Fatal(err)
	}
	f.write(t, "reply", reply)
	a := domain.ACPAgent{Slug: name + "-" + strconv.Itoa(int(time.Now().UnixNano()%1e9)), Name: name, Kind: domain.AgentKindHeadlessCLI, Command: f.path, Enabled: true, TimeoutSec: 60}
	if edit != nil {
		edit(&a)
	}
	saved, err := h.st.SaveACPAgent(context.Background(), a)
	if err != nil {
		t.Fatal(err)
	}
	return saved, f
}

var claudeBase = []string{"-p", "--output-format", "stream-json", "--verbose"}

func claudeArgs(tools []string, model string) []string {
	out := append(slices.Clone(claudeBase), tools...)
	out = append(out, "--strict-mcp-config", "--permission-mode", "dontAsk", "--no-session-persistence", "--safe-mode")
	if model != "" {
		out = append(out, "--model", model)
	}
	return out
}

func codexArgs(search string, extra []string, model string) []string {
	out := []string{"exec", "--json", "--ephemeral", "--sandbox", "read-only", "--web-search", search,
		"--disable", "shell_tool", "--disable", "unified_exec", "--disable", "apps", "--disable", "plugins"}
	for _, name := range extra {
		out = append(out, "--disable", name)
	}
	out = append(out, "--ignore-user-config", "--skip-git-repo-check")
	if model != "" {
		out = append(out, "--model", model)
	}
	return append(out, "-")
}

const codexFeatures = `apps                                     stable             true
browser_use                              stable             true
plugins                                  stable             true
shell_tool                               stable             true
view_image                               stable             true
`

var flagCases = []struct {
	name, cli string
	search    bool
	model     string
	features  string
	want      []string
}{
	{"claude", "claude", false, "", "", claudeArgs([]string{"--tools", ""}, "")},
	{"claude search", "claude", true, "", "", claudeArgs([]string{"--tools", "WebSearch", "--allowedTools", "WebSearch"}, "")},
	{"claude model", "claude", false, "sonnet", "", claudeArgs([]string{"--tools", ""}, "sonnet")},
	{"codex", "codex", false, "", codexFeatures, codexArgs("disabled", []string{"browser_use", "view_image"}, "")},
	{"codex search", "codex", true, "", codexFeatures, codexArgs("live", []string{"browser_use", "view_image"}, "")},
	{"codex model", "codex", false, "gpt-x", codexFeatures, codexArgs("disabled", []string{"browser_use", "view_image"}, "gpt-x")},
	{"codex without a feature list", "codex", false, "", "", codexArgs("disabled", nil, "")},
}

func TestToolFreeFlags(t *testing.T) {
	for _, tc := range flagCases {
		t.Run(tc.name, func(t *testing.T) {
			h := newToolFree(t)
			reply := claudeReply
			if tc.cli == "codex" {
				reply = codexReply
			}
			// What the person configured must not come along: it could switch tools back on.
			ag, f := h.cli(t, tc.cli, reply, func(a *domain.ACPAgent) {
				a.Args = []string{"--dangerously-skip-permissions"}
				a.SandboxMode = domain.SandboxWorkspaceWrite
			})
			f.write(t, "features", tc.features)
			if _, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{AgentID: ag.ID, Model: tc.model, Prompt: "hi", Search: tc.search}); err != nil {
				t.Fatal(err)
			}
			if got := f.args(t); !slices.Equal(got, tc.want) {
				t.Fatalf("args:\n got %q\nwant %q", got, tc.want)
			}
		})
	}
}

// The flags must be ones the installed CLIs know. testdata holds what `claude --help` (2.1.358) and `codex exec --help`
// (0.180.0) printed.
func TestToolFreeFlagsAreInTheRecordedHelp(t *testing.T) {
	help := map[string]string{}
	for cli, file := range map[string]string{"claude": "claude-help.txt", "codex": "codex-exec-help.txt"} {
		raw, err := os.ReadFile(filepath.Join("testdata", file))
		if err != nil {
			t.Fatal(err)
		}
		help[cli] = string(raw)
	}
	for _, tc := range flagCases {
		for i, arg := range tc.want {
			if !strings.HasPrefix(arg, "-") || arg == "-" {
				continue
			}
			known := regexp.MustCompile(`(?m)(^|[\s,])` + regexp.QuoteMeta(arg) + `([\s,<=\[]|$)`)
			if !known.MatchString(help[tc.cli]) {
				t.Errorf("%s: %s is not in the help of %s", tc.name, arg, tc.cli)
			}
			if arg == "--permission-mode" || arg == "--sandbox" || arg == "--web-search" || arg == "--output-format" {
				if !strings.Contains(help[tc.cli], tc.want[i+1]) {
					t.Errorf("%s: %s is not a value of %s", tc.name, tc.want[i+1], arg)
				}
			}
		}
	}
}

func TestToolFreePromptGoesThroughStdinInTheAgentsOwnFolder(t *testing.T) {
	h := newToolFree(t)
	elsewhere := t.TempDir()
	ag, f := h.cli(t, "claude", claudeReply, func(a *domain.ACPAgent) {
		a.Workdir, a.AllowedDirs = elsewhere, []string{elsewhere}
	})
	prompt := strings.Repeat("页面内容 ", 60_000) // about 800 KB, far more than an argument may hold
	if _, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{AgentID: ag.ID, System: "You read pages.", Prompt: prompt}); err != nil {
		t.Fatal(err)
	}
	if got := f.read(t, "stdin"); got != "You read pages.\n\n"+prompt {
		t.Fatalf("stdin has %d bytes, want %d", len(got), len(prompt)+len("You read pages.\n\n"))
	}
	for _, arg := range f.args(t) {
		if strings.Contains(arg, "页面内容") {
			t.Fatal("the prompt must not be an argument")
		}
	}
	want, err := filepath.EvalSymlinks(filepath.Join(h.dir, "agents", ag.ID))
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.TrimSpace(f.read(t, "pwd")); got != want {
		t.Fatalf("ran in %s, want Weft's folder %s", got, want)
	}
}

func TestToolFreeAnswersAndUsage(t *testing.T) {
	h := newToolFree(t)
	claude, _ := h.cli(t, "claude", claudeReply, nil)
	res, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{AgentID: claude.ID, Model: "sonnet", Prompt: "p"})
	if err != nil {
		t.Fatal(err)
	}
	want := domain.AgentUsage{InputTokens: 15, CachedTokens: 3, OutputTokens: 5, CostUSD: 0.01, Reported: true}
	if res.Text != `{"ok":true}` || res.Usage != want || res.AgentID != claude.ID || res.AgentName != "claude" || res.Model != "sonnet" {
		t.Fatalf("claude: %+v", res)
	}
	codex, _ := h.cli(t, "codex", codexReply, nil)
	res, err = h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{AgentID: codex.Slug, Prompt: "p"})
	if err != nil {
		t.Fatal(err)
	}
	want = domain.AgentUsage{InputTokens: 20, CachedTokens: 4, OutputTokens: 6, Reported: true}
	if res.Text != `{"ok":true}` || res.Usage != want {
		t.Fatalf("codex: the answer is the last agent_message: %+v", res)
	}
}

func TestToolFreeFailuresSaySo(t *testing.T) {
	for _, tc := range []struct {
		name, cli, reply, stderr, exit, want string
	}{
		{"claude result error", "claude", `{"type":"result","subtype":"success","is_error":true,"result":"Credit balance is too low"}` + "\n", "", "1", "Credit balance is too low"},
		{"codex turn failed", "codex", `{"type":"turn.failed","error":{"message":"model not found"}}` + "\n", "", "1", "model not found"},
		{"exit with a message", "claude", "", "not signed in: run claude login", "1", "not signed in"},
		{"nothing at all", "codex", `{"type":"turn.completed","usage":{}}` + "\n", "", "0", "no answer"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := newToolFree(t)
			ag, f := h.cli(t, tc.cli, tc.reply, nil)
			f.write(t, "stderr", tc.stderr)
			f.write(t, "exit", tc.exit)
			_, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{AgentID: ag.ID, Prompt: "p"})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error = %v, want %q", err, tc.want)
			}
		})
	}
}

func alive(pid int) bool { return syscall.Kill(pid, 0) == nil }

func childPID(t *testing.T, f fakeCLI) int {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		if raw, err := os.ReadFile(filepath.Join(f.dir, "child")); err == nil && strings.HasSuffix(string(raw), "\n") {
			pid, err := strconv.Atoi(strings.TrimSpace(string(raw)))
			if err != nil {
				t.Fatal(err)
			}
			return pid
		}
	}
	t.Fatal("the fake CLI started no child")
	return 0
}

func dies(t *testing.T, pid int) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		if !alive(pid) {
			return
		}
	}
	t.Fatalf("process %d is still running: only the parent was killed", pid)
}

func TestToolFreeCancelKillsTheWholeProcessGroup(t *testing.T) {
	h := newToolFree(t)
	ag, f := h.cli(t, "claude", "", nil)
	f.write(t, "hang", "")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := h.mgr.CompleteWithoutTools(ctx, acp.ToolFreeRequest{AgentID: ag.ID, Prompt: "p"})
		done <- err
	}()
	pid := childPID(t, f)
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("err = %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("cancel did not return")
	}
	dies(t, pid)
}

// A claude that keeps a tool, for example an old version that ignores --tools, is stopped before it can use it.
func TestToolFreeStopsAClaudeThatKeptTools(t *testing.T) {
	for _, init := range []string{
		`{"type":"system","subtype":"init","tools":["Bash"],"mcp_servers":[]}`,
		`{"type":"system","subtype":"init","tools":[],"mcp_servers":[{"name":"files","status":"connected"}]}`,
	} {
		h := newToolFree(t)
		ag, f := h.cli(t, "claude", init+"\n", nil)
		f.write(t, "hang", "")
		start := time.Now()
		_, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{AgentID: ag.ID, Prompt: "p"})
		if err == nil || !strings.Contains(err.Error(), "tools") || time.Since(start) > 3*time.Second {
			t.Fatalf("%s: err=%v after %s", init, err, time.Since(start))
		}
	}
	h := newToolFree(t)
	ag, _ := h.cli(t, "claude", `{"type":"system","subtype":"init","tools":["WebSearch"],"mcp_servers":[]}`+"\n"+claudeReply[strings.Index(claudeReply, "\n")+1:], nil)
	if _, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{AgentID: ag.ID, Prompt: "p", Search: true}); err != nil {
		t.Fatalf("the search tool is the one that is allowed: %v", err)
	}
}

// provider is a model server that records what it was asked.
func (h toolFreeHarness) provider(t *testing.T, id, kind, reply string, status int, def bool) (*atomic.Int32, *string) {
	t.Helper()
	hits, last := &atomic.Int32{}, new(string)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		*last = r.URL.Path + " " + string(raw)
		hits.Add(1)
		w.WriteHeader(status)
		fmt.Fprint(w, reply)
	}))
	t.Cleanup(srv.Close)
	p := domain.AgentProvider{ID: id, Name: id, Kind: kind, DefaultModel: id + "-default", BaseURL: srv.URL, IsDefault: def}
	if kind != "openai_compatible" {
		if err := h.creds.SetToken(id, "test-credential-"+id); err != nil {
			t.Fatal(err)
		}
	}
	if err := h.st.SaveProvider(context.Background(), store.ProviderRecord{AgentProvider: p, CredentialRef: id}); err != nil {
		t.Fatal(err)
	}
	return hits, last
}

const openAIReply = `{"choices":[{"message":{"content":"{\"ok\":true}"}}],"usage":{"prompt_tokens":11,"completion_tokens":7,"prompt_tokens_details":{"cached_tokens":2}}}`

func TestToolFreeBuiltInUsesTheChosenProviderAndModel(t *testing.T) {
	h := newToolFree(t)
	other, _ := h.provider(t, "other", "openai_compatible", openAIReply, 200, true)
	chosen, lastChosen := h.provider(t, "chosen", "openai_compatible", openAIReply, 200, false)
	res, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{ProviderID: "chosen", Model: "picked", System: "sys", Prompt: "question"})
	if err != nil {
		t.Fatal(err)
	}
	if chosen.Load() != 1 || other.Load() != 0 || res.ProviderID != "chosen" || res.Model != "picked" || res.AgentName == "" {
		t.Fatalf("chosen=%d other=%d res=%+v", chosen.Load(), other.Load(), res)
	}
	var body struct {
		Model    string
		Messages []struct{ Role, Content string }
		Tools    []json.RawMessage
	}
	if err := json.Unmarshal([]byte((*lastChosen)[strings.Index(*lastChosen, "{"):]), &body); err != nil {
		t.Fatal(err)
	}
	if body.Model != "picked" || len(body.Tools) != 0 || body.Messages[0].Content != "sys" || body.Messages[1].Content != "question" {
		t.Fatalf("request %+v", body)
	}
	if res.Usage != (domain.AgentUsage{InputTokens: 11, OutputTokens: 7, CachedTokens: 2, Reported: true}) {
		t.Fatalf("usage %+v", res.Usage)
	}
}

func TestToolFreeBuiltInDoesNotSwitchToAnotherProvider(t *testing.T) {
	h := newToolFree(t)
	broken, _ := h.provider(t, "first", "openai_compatible", `{}`, 500, true)
	other, _ := h.provider(t, "second", "openai_compatible", openAIReply, 200, false)
	_, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{Prompt: "p"})
	if err == nil || broken.Load() != 1 || other.Load() != 0 {
		t.Fatalf("err=%v first=%d second=%d", err, broken.Load(), other.Load())
	}
}

func TestToolFreeBuiltInUsageOfOtherProviders(t *testing.T) {
	for _, tc := range []struct {
		kind, reply string
		want        domain.AgentUsage
	}{
		{"anthropic", `{"content":[{"type":"text","text":"hi"}],"usage":{"input_tokens":9,"output_tokens":3,"cache_read_input_tokens":4,"cache_creation_input_tokens":1}}`,
			domain.AgentUsage{InputTokens: 14, CachedTokens: 4, OutputTokens: 3, Reported: true}},
		{"gemini", `{"candidates":[{"content":{"parts":[{"text":"hi"}]}}],"usageMetadata":{"promptTokenCount":8,"candidatesTokenCount":2,"thoughtsTokenCount":5,"cachedContentTokenCount":1}}`,
			domain.AgentUsage{InputTokens: 8, CachedTokens: 1, OutputTokens: 7, Reported: true}},
		{"openai_compatible", `{"choices":[{"message":{"content":"hi"}}]}`, domain.AgentUsage{}},
	} {
		h := newToolFree(t)
		h.provider(t, "p", tc.kind, tc.reply, 200, true)
		res, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{Prompt: "p"})
		if err != nil || res.Text != "hi" || res.Usage != tc.want {
			t.Fatalf("%s: %+v err=%v", tc.kind, res, err)
		}
	}
}

// Pages about programming name paths. The answer keeps them out, as elsewhere in Weft, instead of being thrown away.
func TestToolFreeBuiltInRedactsPathsInsteadOfFailing(t *testing.T) {
	h := newToolFree(t)
	h.provider(t, "p", "openai_compatible", `{"choices":[{"message":{"content":"Install it into /usr/local/bin/tool"}}]}`, 200, true)
	res, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{Prompt: "p"})
	if err != nil || res.Text != "Install it into [REDACTED_PATH]" {
		t.Fatalf("%q %v", res.Text, err)
	}
}

func TestToolFreeBuiltInStopsWhenCancelled(t *testing.T) {
	h := newToolFree(t)
	asked := make(chan struct{})
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(asked)
		<-release
	}))
	defer srv.Close()
	defer close(release)
	if err := h.st.SaveProvider(context.Background(), store.ProviderRecord{AgentProvider: domain.AgentProvider{ID: "slow", Name: "slow", Kind: "openai_compatible", DefaultModel: "m", BaseURL: srv.URL}}); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		_, err := h.mgr.CompleteWithoutTools(ctx, acp.ToolFreeRequest{Prompt: "p"})
		done <- err
	}()
	<-asked
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("err = %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("cancel did not return")
	}
}

func TestToolFreeAgentsSayWhyTheyCannotBeUsed(t *testing.T) {
	h := newToolFree(t)
	claude, _ := h.cli(t, "claude", claudeReply, nil)
	missing, err := h.st.SaveACPAgent(context.Background(), domain.ACPAgent{Slug: "codex-gone", Name: "Codex", Kind: domain.AgentKindHeadlessCLI, Command: filepath.Join(h.dir, "nowhere", "codex"), Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	custom, _ := h.cli(t, "agy", "", nil)
	peer, err := h.st.SaveACPAgent(context.Background(), domain.ACPAgent{Slug: "peer", Name: "Peer", Kind: domain.AgentKindACPStdio, Command: "peer", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	off, _ := h.cli(t, "codex", "", func(a *domain.ACPAgent) { a.Enabled = false })

	got, err := h.mgr.ToolFreeAgents(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	byID := map[string]acp.ToolFreeAgent{}
	for _, a := range got {
		byID[a.ID] = a
	}
	builtin := byID["agt_weft_byok"]
	for _, tc := range []struct {
		a      acp.ToolFreeAgent
		kind   string
		usable bool
		reason string
		search bool
	}{
		{builtin, acp.ToolFreeBuiltIn, false, acp.ToolFreeNoProvider, false},
		{byID[claude.ID], "claude", true, "", true},
		{byID[missing.ID], "codex", false, acp.ToolFreeNotInstalled, false},
		{byID[custom.ID], "", false, acp.ToolFreeHasTools, false},
		{byID[peer.ID], "", false, acp.ToolFreeHasTools, false},
		{byID[off.ID], "codex", false, acp.ToolFreeNotInstalled, false},
	} {
		if tc.a.Kind != tc.kind || tc.a.Usable != tc.usable || tc.a.Reason != tc.reason || tc.a.CanSearch != tc.search || tc.a.Name == "" {
			t.Errorf("%s: %+v", tc.a.Name, tc.a)
		}
	}
	for _, id := range []string{missing.ID, custom.ID, peer.ID, off.ID} {
		if _, err := h.mgr.CompleteWithoutTools(context.Background(), acp.ToolFreeRequest{AgentID: id, Prompt: "p"}); err == nil {
			t.Errorf("%s must be refused", id)
		}
	}

	h.provider(t, "p", "openai_compatible", openAIReply, 200, true)
	got, _ = h.mgr.ToolFreeAgents(context.Background())
	for _, a := range got {
		if a.Kind == acp.ToolFreeBuiltIn && (!a.Usable || a.ProviderID != "p" || a.Model != "p-default") {
			t.Fatalf("with a provider the built-in Agent works: %+v", a)
		}
	}
}

// After a research run the conversation answers with the same Agent, without asking to hand the history elsewhere.
func TestBindSessionMakesTheAgentTheConversationsOwn(t *testing.T) {
	ctx := context.Background()
	h := newToolFree(t)
	h.provider(t, "p", "openai_compatible", openAIReply, 200, true)
	sess, err := h.st.CreateAgentSession(ctx, domain.AgentSession{Title: "skillbay.dev", Locale: "en"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := h.st.AppendAgentMessage(ctx, domain.AgentMessage{SessionID: sess.ID, Role: "user", ContentMarkdown: "https://skillbay.dev"}); err != nil {
		t.Fatal(err)
	}
	if _, err := h.st.AppendAgentMessage(ctx, domain.AgentMessage{SessionID: sess.ID, Role: "assistant", ContentMarkdown: "report"}); err != nil {
		t.Fatal(err)
	}
	if err := h.mgr.BindSession(ctx, sess.ID, "agt_weft_byok", "p", ""); err != nil {
		t.Fatal(err)
	}
	preview, err := h.mgr.PreviewHistory(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "tell me more"})
	if err != nil {
		t.Fatal(err)
	}
	if preview.ConfirmationRequired {
		t.Fatalf("no confirmation is needed: %+v", preview)
	}
	got, _ := h.st.GetAgentSession(ctx, sess.ID)
	if got.AgentID != "agt_weft_byok" || got.ProviderID != "p" || got.Title != "skillbay.dev" {
		t.Fatalf("%+v", got)
	}
}

func TestToolFreeSupportAndTextAsItIsWritten(t *testing.T) {
	ctx := context.Background()
	h := newToolFree(t)
	claude, _ := h.cli(t, "claude", claudeReply, nil)
	if reason, search := h.mgr.ToolFreeSupport(ctx, claude); reason != "" || !search {
		t.Fatalf("claude: %q %v", reason, search)
	}
	claude.Enabled = false
	if reason, search := h.mgr.ToolFreeSupport(ctx, claude); reason != acp.ToolFreeNotInstalled || search {
		t.Fatalf("switched off: %q %v", reason, search)
	}
	builtin, err := h.st.GetACPAgent(ctx, "weft-byok")
	if err != nil {
		t.Fatal(err)
	}
	if reason, search := h.mgr.ToolFreeSupport(ctx, builtin); reason != acp.ToolFreeNoProvider || search {
		t.Fatalf("built in: %q %v", reason, search)
	}

	var written []string
	on := func(s string) { written = append(written, s) }
	claude.Enabled = true
	if _, err := h.mgr.CompleteWithoutTools(ctx, acp.ToolFreeRequest{AgentID: claude.ID, Prompt: "p", OnText: on}); err != nil {
		t.Fatal(err)
	}
	codex, _ := h.cli(t, "codex", codexReply, nil)
	if _, err := h.mgr.CompleteWithoutTools(ctx, acp.ToolFreeRequest{AgentID: codex.ID, Prompt: "p", OnText: on}); err != nil {
		t.Fatal(err)
	}
	h.provider(t, "p", "openai_compatible", openAIReply, 200, true)
	if _, err := h.mgr.CompleteWithoutTools(ctx, acp.ToolFreeRequest{Prompt: "p", OnText: on}); err != nil {
		t.Fatal(err)
	}
	want := []string{`{"ok":true}`, "first thoughts", `{"ok":true}`, `{"ok":true}`}
	if !slices.Equal(written, want) {
		t.Fatalf("written = %q", written)
	}
}

func TestLocalReviewRechecksResolvedProvider(t *testing.T) {
	h := newToolFree(t)
	ctx := t.Context()
	p := domain.AgentProvider{ID: "review", Name: "Review", Kind: "openai_compatible", DefaultModel: "local", BaseURL: "http://127.0.0.1:11434/v1", IsDefault: true}
	save := func() {
		t.Helper()
		if err := h.st.SaveProvider(ctx, store.ProviderRecord{AgentProvider: p, CredentialRef: p.ID}); err != nil {
			t.Fatal(err)
		}
	}
	save()
	req := acp.ToolFreeRequest{ProviderID: p.ID, LocalOnly: true, Prompt: "review"}
	if !acp.LocalProviderURL(p.BaseURL) {
		t.Fatal("loopback rejected")
	}
	p.BaseURL = "https://example.invalid/v1"
	save()
	_, err := h.mgr.CompleteWithoutTools(ctx, req)
	if err == nil || !strings.Contains(err.Error(), "local review provider changed") {
		t.Fatalf("unexpected dispatch result: %v", err)
	}
}
