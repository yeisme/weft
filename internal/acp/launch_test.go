package acp

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func launchFixture(t *testing.T) (context.Context, *store.Store, *Manager, string) {
	t.Helper()
	ctx, dir := t.Context(), t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	mgr := NewManager(st, index.New(), agent.NewCredentials(dir), events.NewHub(64), dir, nil)
	t.Cleanup(mgr.Close)
	return ctx, st, mgr, dir
}

func saveAgent(t *testing.T, st *store.Store, ag domain.ACPAgent) domain.ACPAgent {
	t.Helper()
	saved, err := st.SaveACPAgent(context.Background(), ag)
	if err != nil {
		t.Fatal(err)
	}
	return saved
}

func newSession(t *testing.T, st *store.Store, ag domain.ACPAgent) domain.AgentSession {
	t.Helper()
	sess, err := st.CreateAgentSession(context.Background(), domain.AgentSession{AgentID: ag.ID, AgentSlug: ag.Slug, Locale: "en"})
	if err != nil {
		t.Fatal(err)
	}
	return sess
}

// Both launch paths answer an ACP peer from the agent's setting, and the refusal is saved with the
// reply so that it is still there after a reload.
func TestManagerAnswersACPPeerFromTheSetting(t *testing.T) {
	ctx, st, mgr, dir := launchFixture(t)
	script, logPath := peerEnv(t,
		toolUpdate("tool_call", map[string]any{"toolCallId": "c1", "title": "Change notes.md", "kind": "edit", "status": "pending"}),
		permissionFor("c1", `41`, "", "edit", bothOnce...),
		toolUpdate("tool_call_update", map[string]any{"toolCallId": "c1", "status": "failed"}),
	)
	t.Setenv("WEFT_ACP_PEER_ASK", script)
	t.Setenv("WEFT_ACP_PEER_LOG", logPath)
	ag := saveAgent(t, st, domain.ACPAgent{
		Slug: "peer", Name: "Peer", Kind: domain.AgentKindACPStdio, Enabled: true, Workdir: dir,
		Command: os.Args[0], Args: []string{"-test.run=^TestPermissionPeerProcess$"}, TimeoutSec: 10,
		EnvAllowlist: []string{"WEFT_ACP_PEER_ASK", "WEFT_ACP_PEER_LOG"}, SandboxMode: domain.SandboxReadOnly,
	})
	lastOutcome := func() string {
		replies := peerReplies(t, logPath)
		return outcomeOf(t, replies[len(replies)-1])
	}

	sess := newSession(t, st, ag)
	sub, err := mgr.hub.(*events.Hub).Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	// A path in the prompt must not stop the record of the run from being saved.
	_, msg, _, err := mgr.PromptSession(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "Edit /Users/alice/project/notes.md"})
	if err != nil || msg == nil || msg.ContentMarkdown != peerFinalText {
		t.Fatalf("prompt = (%+v, %v)", msg, err)
	}
	if got := lastOutcome(); got != "selected opt-reject_once" {
		t.Fatalf("read-only turn answered %q", got)
	}
	var published []string // the events of the one call, as Studio receives them
	for drained := false; !drained; {
		select {
		case ev := <-sub.Events:
			var p map[string]any
			if ev.Type == domain.EventAgentChunk && json.Unmarshal(ev.Data, &p) == nil && p["step_id"] == "c1" {
				published = append(published, fmt.Sprintf("%v %v %v %v", p["kind"], p["step_status"], p["tool_name"], p["step_label"]))
			}
		default:
			drained = true
		}
	}
	want := []string{"tool_start running Change notes.md Change notes.md", "tool denied Change notes.md Change notes.md"}
	if !slices.Equal(published, want) {
		t.Fatalf("published = %q, want %q", published, want)
	}
	live, err := mgr.GetSessionStatus(ctx, sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	var toolSteps []string
	for _, s := range live.Steps {
		if s.Kind == "tool" {
			toolSteps = append(toolSteps, s.ID+" "+s.Status+" "+s.Label)
		}
	}
	if !slices.Equal(toolSteps, []string{"c1 denied Change notes.md"}) {
		t.Fatalf("live run steps = %q", toolSteps)
	}
	reloaded, err := st.GetAgentSession(ctx, sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	saved := reloaded.Messages[len(reloaded.Messages)-1]
	if saved.Role != "assistant" || len(saved.ToolCalls) != 1 || saved.ToolCalls[0].Status != "denied" || saved.ToolCalls[0].Tool != "Change notes.md" {
		t.Fatalf("saved tool calls = %+v", saved.ToolCalls)
	}
	restarted := NewManager(st, index.New(), agent.NewCredentials(dir), nil, dir, nil)
	defer restarted.Close()
	status, err := restarted.GetSessionStatus(ctx, sess.ID)
	if err != nil || len(status.Steps) != 1 || status.Steps[0].Status != "denied" {
		t.Fatalf("status after restart = (%+v, %v)", status.Steps, err)
	}

	for mode, want := range map[domain.SandboxMode]string{
		domain.SandboxReadOnly:       "selected opt-reject_once",
		domain.SandboxConfirmAll:     "selected opt-reject_once",
		domain.SandboxWorkspaceWrite: "selected opt-allow_once",
	} {
		ag.SandboxMode = mode
		ag = saveAgent(t, st, ag)
		out, _, err := mgr.CompleteWithAgent(ctx, ag.ID, "", "single")
		if err != nil || out != peerFinalText {
			t.Fatalf("%s: CompleteWithAgent = (%q, %v)", mode, out, err)
		}
		if got := lastOutcome(); got != want {
			t.Fatalf("%s: CompleteWithAgent answered %q, want %q", mode, got, want)
		}
	}
}

// fakeCLI writes a shell script that stands in for the CLI of that name. It records its arguments
// (NUL separated) and its working directory, then prints one line.
func fakeCLI(t *testing.T, name string) (bin, argsFile, dirFile string) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the fake CLI is a POSIX shell script")
	}
	tmp := t.TempDir()
	bin, argsFile, dirFile = filepath.Join(tmp, name), filepath.Join(tmp, "args"), filepath.Join(tmp, "dir")
	script := "#!/bin/sh\nprintf '%s\\0' \"$@\" > '" + argsFile + "'\npwd -P > '" + dirFile + "'\necho ok\n"
	if err := os.WriteFile(bin, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	return bin, argsFile, dirFile
}

// takeLines reads and removes a file a fake CLI wrote, split at sep.
func takeLines(t *testing.T, path, sep string) []string {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	return strings.Split(strings.TrimSuffix(string(raw), sep), sep)
}

// runBothPaths sends one prompt through executeTurn and one through CompleteWithAgent, calling
// check after each.
func runBothPaths(t *testing.T, st *store.Store, mgr *Manager, ag domain.ACPAgent, check func(path string)) {
	t.Helper()
	sess := newSession(t, st, ag)
	if _, msg, _, err := mgr.PromptSession(t.Context(), sess.ID, apitypes.AgentPromptRequest{Prompt: "turn"}); err != nil || msg == nil || msg.Status != "done" {
		t.Fatalf("prompt = (%+v, %v)", msg, err)
	}
	check("executeTurn")
	if _, _, err := mgr.CompleteWithAgent(t.Context(), ag.ID, "", "single"); err != nil {
		t.Fatalf("CompleteWithAgent: %v", err)
	}
	check("CompleteWithAgent")
}

// Both launch paths start a known CLI with the flags of its setting and without bypass flags.
func TestManagerStartsHeadlessCLIWithTheSetting(t *testing.T) {
	_, st, mgr, dir := launchFixture(t)
	bin, argsFile, _ := fakeCLI(t, "claude")
	ag := saveAgent(t, st, domain.ACPAgent{
		Slug: "fake-claude", Name: "Fake Claude", Kind: domain.AgentKindHeadlessCLI, Enabled: true, Workdir: dir,
		Command: bin, TimeoutSec: 10, SandboxMode: domain.SandboxReadOnly,
		Args: []string{"-p", "{{prompt}}", "--output-format", "stream-json", "--dangerously-skip-permissions", "--tools", "Bash", "Edit"},
	})
	readOnly := []string{"--permission-mode", "dontAsk", "--tools=Read,Glob,Grep,WebFetch,WebSearch", "--disallowedTools=mcp__*"}
	for setting, flags := range map[domain.SandboxMode][]string{
		domain.SandboxReadOnly:       readOnly,
		domain.SandboxConfirmAll:     readOnly,
		domain.SandboxWorkspaceWrite: {"--permission-mode", "acceptEdits"},
	} {
		ag.SandboxMode = setting
		ag = saveAgent(t, st, ag)
		runBothPaths(t, st, mgr, ag, func(path string) {
			t.Helper()
			args := takeLines(t, argsFile, "\x00")
			want := append(slices.Clone(flags), "-p", "PROMPT", "--output-format", "stream-json", "--verbose")
			if setting == domain.SandboxWorkspaceWrite {
				want = append(want, "--tools", "Bash", "Edit") // the creator's own list stays
			}
			if at := len(flags) + 1; len(args) > at && args[at] != "" {
				args[at] = "PROMPT"
			}
			if !slices.Equal(args, want) {
				t.Fatalf("%s %s: started with %q, want %q", setting, path, args, want)
			}
		})
	}
}

// Without a workdir an external agent runs in a folder of its own, never beside the vault. Codex is
// told to skip its repository check there, and only there.
func TestExternalAgentsRunInTheirOwnFolder(t *testing.T) {
	ctx, st, mgr, dir := launchFixture(t)
	bin, argsFile, dirFile := fakeCLI(t, "codex")
	ag := saveAgent(t, st, domain.ACPAgent{
		Slug: "fake-codex", Name: "Fake Codex", Kind: domain.AgentKindHeadlessCLI, Enabled: true,
		Command: bin, Args: []string{"exec", "--json"}, TimeoutSec: 10, SandboxMode: domain.SandboxWorkspaceWrite,
	})
	own := filepath.Join(dir, "agents", ag.ID)
	resolved := func(p string) string {
		t.Helper()
		out, err := filepath.EvalSymlinks(p)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}

	// The health check makes the folder, private to the creator.
	if h, err := mgr.CheckHealth(ctx, ag.ID); err != nil || !h.OK {
		t.Fatalf("health = (%+v, %v)", h, err)
	}
	if info, err := os.Stat(own); err != nil || !info.IsDir() || info.Mode().Perm() != 0o700 {
		t.Fatalf("own folder = (%v, %v)", info, err)
	}

	runBothPaths(t, st, mgr, ag, func(path string) {
		t.Helper()
		if got := takeLines(t, dirFile, "\n"); len(got) != 1 || got[0] != resolved(own) {
			t.Fatalf("%s: ran in %q, want %q", path, got, own)
		}
		args := takeLines(t, argsFile, "\x00")
		want := []string{"exec", "--sandbox", "workspace-write", "--skip-git-repo-check", "--json"}
		if len(args) != len(want)+1 || !slices.Equal(args[:len(want)], want) {
			t.Fatalf("%s: started with %q", path, args)
		}
	})

	// A folder the creator chose keeps codex's check and is where it runs.
	chosen := filepath.Join(dir, "project")
	if err := os.Mkdir(chosen, 0o700); err != nil {
		t.Fatal(err)
	}
	ag.Workdir = chosen
	ag = saveAgent(t, st, ag)
	runBothPaths(t, st, mgr, ag, func(path string) {
		t.Helper()
		if got := takeLines(t, dirFile, "\n"); len(got) != 1 || got[0] != resolved(chosen) {
			t.Fatalf("%s: ran in %q, want %q", path, got, chosen)
		}
		if args := takeLines(t, argsFile, "\x00"); slices.Contains(args, "--skip-git-repo-check") {
			t.Fatalf("%s: started with %q", path, args)
		}
	})
}

// An ACP peer without a workdir runs in its own folder too, on both launch paths, in the health
// check and when its models are listed.
func TestACPAgentRunsInItsOwnFolder(t *testing.T) {
	ctx, st, mgr, dir := launchFixture(t)
	logPath := filepath.Join(t.TempDir(), "probe.log")
	t.Setenv("WEFT_ACP_PROBE_MODE", "flat")
	t.Setenv("WEFT_ACP_PROBE_LOG", logPath)
	ag := saveAgent(t, st, domain.ACPAgent{
		Slug: "stdio", Name: "Stdio", Kind: domain.AgentKindACPStdio, Enabled: true, TimeoutSec: 10,
		Command: os.Args[0], Args: []string{"-test.run=^TestModelProbeHelperProcess$"},
		EnvAllowlist: []string{"WEFT_ACP_PROBE_MODE", "WEFT_ACP_PROBE_LOG"},
	})
	own := filepath.Join(dir, "agents", ag.ID)
	sessionDirs := func() []string {
		t.Helper()
		var out []string
		for _, line := range takeLines(t, logPath, "\n") {
			if params, ok := strings.CutPrefix(line, "params "); ok {
				var sent struct{ CWD string }
				if err := json.Unmarshal([]byte(params), &sent); err != nil {
					t.Fatal(err)
				}
				out = append(out, sent.CWD)
			}
		}
		return out
	}

	runBothPaths(t, st, mgr, ag, func(path string) {
		t.Helper()
		if got := sessionDirs(); !slices.Equal(got, []string{own}) {
			t.Fatalf("%s: session/new cwd = %q, want %q", path, got, own)
		}
	})
	if res, err := mgr.ListAgentModels(ctx, ag.ID); err != nil || res.Source != apitypes.ACPModelsSourceProbe {
		t.Fatalf("models = (%+v, %v)", res, err)
	}
	if got := sessionDirs(); !slices.Equal(got, []string{own}) {
		t.Fatalf("model probe: session/new cwd = %q, want %q", got, own)
	}
	if h, err := mgr.CheckHealth(ctx, ag.ID); err != nil || !h.OK {
		t.Fatalf("health = (%+v, %v)", h, err)
	}
}

// The ID names the folder, so an ID that is not a plain name gets none.
func TestAgentFolderNeedsAPlainID(t *testing.T) {
	_, _, mgr, dir := launchFixture(t)
	for _, id := range []string{"", "..", "../vault", "a/b", `a\b`} {
		if got, own, err := mgr.agentDir(domain.ACPAgent{ID: id}); err == nil || own || got != "" {
			t.Errorf("agentDir(%q) = (%q, %v, %v)", id, got, own, err)
		}
	}
	if entries, err := os.ReadDir(filepath.Join(dir, "agents")); err == nil && len(entries) != 0 {
		t.Fatalf("folders were made: %v", entries)
	}
}

// modeBridge notes the gate each task tool call runs under and holds the first one.
type modeBridge struct {
	mu      sync.Mutex
	modes   []ApprovalMode
	started chan struct{}
	release chan struct{}
}

func (b *modeBridge) ListTools() []ToolSchema { return nil }

func (b *modeBridge) CallTool(ctx context.Context, name string, _ json.RawMessage) (string, bool) {
	if name != "weft_task_manage" {
		return `{}`, false
	}
	b.mu.Lock()
	b.modes = append(b.modes, ApprovalModeFromContext(ctx))
	first := len(b.modes) == 1
	b.mu.Unlock()
	if first {
		close(b.started)
		<-b.release
	}
	return `{"id":"tsk_1"}`, false
}

// A prompt queued under one setting runs under the setting in force when it starts.
func TestQueuedTurnUsesTheCurrentSetting(t *testing.T) {
	ctx, st, mgr, _ := launchFixture(t)
	bridge := &modeBridge{started: make(chan struct{}), release: make(chan struct{})}
	mgr.SetToolBridge(bridge)
	ag, err := st.GetACPAgent(ctx, "weft-byok")
	if err != nil {
		t.Fatal(err)
	}
	sess := newSession(t, st, ag)
	if _, err := mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "Create task one", Async: true}, nil); err != nil {
		t.Fatal(err)
	}
	wait := func(ch <-chan struct{}) {
		t.Helper()
		select {
		case <-ch:
		case <-time.After(5 * time.Second):
			t.Fatal("turn did not progress")
		}
	}
	wait(bridge.started)
	finished := make(chan struct{})
	if _, err := mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "Create task two", Queue: true}, func(domain.AgentMessage) { close(finished) }); err != nil {
		t.Fatal(err)
	}
	ag.SandboxMode = domain.SandboxReadOnly
	saveAgent(t, st, ag)
	close(bridge.release)
	wait(finished)
	bridge.mu.Lock()
	defer bridge.mu.Unlock()
	if !slices.Equal(bridge.modes, []ApprovalMode{ApprovalModeDirect, ApprovalModeReadOnly}) {
		t.Fatalf("gates = %v", bridge.modes)
	}
}

// A call reported again while it runs keeps the time it started.
func TestRunStepKeepsItsStartTime(t *testing.T) {
	_, st, mgr, _ := launchFixture(t)
	ag, err := st.GetACPAgent(t.Context(), "weft-byok")
	if err != nil {
		t.Fatal(err)
	}
	sess := newSession(t, st, ag)
	mgr.startRunState(sess, ag, "go", "run_1", "turn_1")
	for _, at := range []string{"2026-01-01T00:00:00Z", "2026-01-01T00:00:09Z"} {
		mgr.upsertRunStep(sess.ID, "run_1", apitypes.AgentRunStepDTO{ID: "c1", Kind: "tool", Status: "running", StartedAt: at})
	}
	status, err := mgr.GetSessionStatus(t.Context(), sess.ID)
	if err != nil || len(status.Steps) != 1 || status.Steps[0].StartedAt != "2026-01-01T00:00:00Z" {
		t.Fatalf("steps = (%+v, %v)", status.Steps, err)
	}
}
