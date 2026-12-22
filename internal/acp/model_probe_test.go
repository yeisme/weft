package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// TestModelProbeHelperProcess is a fake ACP peer. It only acts when WEFT_ACP_PROBE_MODE is set, so
// it is inert in a normal test run, and it appends what it sees to WEFT_ACP_PROBE_LOG.
func TestModelProbeHelperProcess(t *testing.T) {
	mode := os.Getenv("WEFT_ACP_PROBE_MODE")
	if mode == "" {
		return
	}
	// Never outlive a test run, even if the code under test fails to stop this process.
	time.AfterFunc(30*time.Second, func() { os.Exit(3) })
	logf := func(format string, args ...any) {
		path := os.Getenv("WEFT_ACP_PROBE_LOG")
		if path == "" {
			return
		}
		f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		if err != nil {
			return
		}
		defer f.Close()
		fmt.Fprintf(f, format+"\n", args...)
	}
	logf("start pid=%d", os.Getpid())
	reply := func(id int64, result string) {
		fmt.Printf(`{"jsonrpc":"2.0","id":%d,"result":%s}`+"\n", id, result)
	}
	fail := func(id int64, message string) {
		fmt.Printf(`{"jsonrpc":"2.0","id":%d,"error":{"code":-32000,"message":%q}}`+"\n", id, message)
	}
	sc := bufio.NewScanner(os.Stdin)
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for sc.Scan() {
		var req struct {
			ID     *int64          `json:"id"`
			Method string          `json:"method"`
			Params json.RawMessage `json:"params"`
		}
		if json.Unmarshal(sc.Bytes(), &req) != nil || req.ID == nil {
			continue
		}
		logf("method %s", req.Method)
		switch req.Method {
		case "initialize":
			if mode == "init_error" {
				fail(*req.ID, "no thanks")
				continue
			}
			reply(*req.ID, `{"protocolVersion":1,"agentInfo":{"name":"probe-peer"}}`)
		case "session/new":
			logf("params %s", req.Params)
			switch mode {
			case "hang":
				time.Sleep(time.Hour)
			case "slow":
				time.Sleep(400 * time.Millisecond)
				reply(*req.ID, probeFlat)
			case "session_error":
				fail(*req.ID, "Authentication required")
			case "garbage":
				reply(*req.ID, `"not an object"`)
			case "no_session_id":
				reply(*req.ID, `{"configOptions":[{"id":"model","category":"model","type":"select","currentValue":"a","options":[{"value":"a"}]}]}`)
			case "grouped":
				reply(*req.ID, probeGrouped)
			case "mixed":
				reply(*req.ID, probeMixed)
			case "none":
				reply(*req.ID, `{"sessionId":"s1","configOptions":[{"id":"mode","category":"mode","type":"select","currentValue":"ask","options":[{"value":"ask","name":"Ask"}]}]}`)
			case "absent":
				reply(*req.ID, `{"sessionId":"s1"}`)
			case "weird_text":
				reply(*req.ID, `{"sessionId":"s1","configOptions":[{"id":"model","category":"model","type":"select","currentValue":"a","options":[{"value":"a","name":{"x":1},"description":5},{"value":"b","name":"B","description":null}]}]}`)
			case "env":
				names := fmt.Sprintf("forbidden=%s;allowed=%s", os.Getenv("WEFT_PROBE_FORBIDDEN"), os.Getenv("WEFT_PROBE_ALLOWED"))
				raw, _ := json.Marshal(names)
				reply(*req.ID, `{"sessionId":"s1","configOptions":[{"id":"model","category":"model","type":"select","currentValue":"env","options":[{"value":"env","name":`+string(raw)+`}]}]}`)
			default:
				reply(*req.ID, probeFlat)
			}
		case "session/prompt":
			logf("PROMPT RECEIVED")
			reply(*req.ID, `{"stopReason":"end_turn"}`)
		}
	}
	os.Exit(0)
}

const (
	probeFlat = `{"sessionId":"s1","configOptions":[` +
		`{"id":"mode","category":"mode","type":"select","currentValue":"ask","options":[{"value":"ask","name":"Ask"}]},` +
		`{"id":"model","category":"model","type":"select","currentValue":"sonnet","options":[` +
		`{"value":"sonnet","name":"Sonnet","description":"Balanced"},{"value":"opus","name":"Opus"},{"value":"sonnet","name":"Duplicate"}]}]}`
	probeGrouped = `{"sessionId":"s1","configOptions":[{"id":"model","category":"model","type":"select","currentValue":"gpt-b","options":[` +
		`{"group":"fast","name":"Fast models","options":[{"value":"gpt-a","name":"A"},{"value":"gpt-b","name":"B","description":"Default"}]},` +
		`{"group":"deep","options":[{"value":"gpt-c","name":"C"}]}]}]}`
	probeMixed = `{"sessionId":"s1","configOptions":[` +
		`{"id":"effort","category":"thought_level","type":"select","currentValue":"low","options":[{"value":"low","name":"Low"}]},` +
		`{"id":"flag","category":"model","type":"boolean","currentValue":true},` +
		`{"category":"model","type":"select","currentValue":"orphan","options":[{"value":"orphan"}]},` +
		`{"id":"model","category":"model","type":"select","currentValue":"-sneaky","options":[` +
		`{"value":"good-1","name":"Good\u0007 One","description":"See /Users/alice/notes for details"},` +
		`{"value":"-flag-like"},{"value":"{{prompt}}"},{"value":""},{"value":"good-1"},` +
		`{"group":"g","name":"Group","options":[{"value":"good-2"}]}]},` +
		`{"id":"model2","category":"model","type":"select","currentValue":"good-3","options":[{"value":"good-3","name":"Third"}]}]}`
)

func probeCfg(t *testing.T, mode string, extra ...string) (StdioConfig, string) {
	t.Helper()
	log := filepath.Join(t.TempDir(), "peer.log")
	env := append(BuildSanitizedEnv(nil), "WEFT_ACP_PROBE_MODE="+mode, "WEFT_ACP_PROBE_LOG="+log)
	return StdioConfig{
		Command: os.Args[0], Args: []string{"-test.run=TestModelProbeHelperProcess"},
		Workdir: t.TempDir(), Env: append(env, extra...), Timeout: 5 * time.Second,
	}, log
}

func readLog(t *testing.T, path string) []string {
	t.Helper()
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		t.Fatal(err)
	}
	return strings.Split(strings.TrimSpace(string(raw)), "\n")
}

func countLog(lines []string, prefix string) int {
	n := 0
	for _, l := range lines {
		if strings.HasPrefix(l, prefix) {
			n++
		}
	}
	return n
}

func TestListModelsParsesFlatAndGroupedOptions(t *testing.T) {
	cases := []struct {
		mode        string
		wantCurrent string
		want        []ModelChoice
	}{
		{"flat", "sonnet", []ModelChoice{
			{ID: "sonnet", Name: "Sonnet", Description: "Balanced"},
			{ID: "opus", Name: "Opus"},
		}},
		{"grouped", "gpt-b", []ModelChoice{
			{ID: "gpt-a", Name: "A", Group: "Fast models"},
			{ID: "gpt-b", Name: "B", Description: "Default", Group: "Fast models"},
			{ID: "gpt-c", Name: "C", Group: "deep"},
		}},
		// An option of another category, a non-select, an option without id, unusable IDs and a
		// duplicate are dropped; a second model select still counts, as newSession would use it.
		// The first option's current value is not a valid target, so the second one's is reported.
		{"mixed", "good-3", []ModelChoice{
			{ID: "good-1", Name: "Good  One", Description: "See [REDACTED_PATH] for details"},
			{ID: "good-2", Name: "", Group: "Group"},
			{ID: "good-3", Name: "Third"},
		}},
		// Name and description are best-effort text: a peer sending another JSON type for them
		// must not lose the model.
		{"weird_text", "a", []ModelChoice{{ID: "a"}, {ID: "b", Name: "B"}}},
	}
	for _, tc := range cases {
		t.Run(tc.mode, func(t *testing.T) {
			cfg, _ := probeCfg(t, tc.mode)
			current, got, err := ListModels(context.Background(), cfg)
			if err != nil {
				t.Fatalf("ListModels: %v", err)
			}
			if current != tc.wantCurrent || !slices.Equal(got, tc.want) {
				t.Fatalf("ListModels = (%q, %+v), want (%q, %+v)", current, got, tc.wantCurrent, tc.want)
			}
		})
	}
}

// Everything ListModels returns must be something newSession would accept for that peer.
func TestListModelsOffersOnlyWhatNewSessionCanNegotiate(t *testing.T) {
	var parsed struct{ ConfigOptions []modelOption }
	if err := json.Unmarshal([]byte(probeMixed), &parsed); err != nil {
		t.Fatal(err)
	}
	_, choices := modelChoices(parsed.ConfigOptions)
	if len(choices) == 0 {
		t.Fatal("expected choices")
	}
	for _, ch := range choices {
		offered := false
		for _, opt := range parsed.ConfigOptions {
			if opt.Category == "model" && opt.Type == "select" && opt.ID != "" && opt.offers(ch.ID) {
				offered = true
			}
		}
		if !offered {
			t.Errorf("%q is listed but no model select option of the peer offers it", ch.ID)
		}
		if err := domain.ValidateAgentTarget("", ch.ID); err != nil {
			t.Errorf("%q cannot be used as a target: %v", ch.ID, err)
		}
	}
}

func TestListModelsSendsNoPromptAndNoMCPServers(t *testing.T) {
	cfg, log := probeCfg(t, "flat")
	if _, _, err := ListModels(context.Background(), cfg); err != nil {
		t.Fatal(err)
	}
	lines := readLog(t, log)
	var methods []string
	var params string
	for _, l := range lines {
		if m, ok := strings.CutPrefix(l, "method "); ok {
			methods = append(methods, m)
		}
		if p, ok := strings.CutPrefix(l, "params "); ok {
			params = p
		}
	}
	if !slices.Equal(methods, []string{"initialize", "session/new"}) || countLog(lines, "PROMPT") != 0 {
		t.Fatalf("peer saw %v (log %v), want only initialize and session/new", methods, lines)
	}
	var sent struct {
		CWD        string `json:"cwd"`
		MCPServers []any  `json:"mcpServers"`
	}
	if json.Unmarshal([]byte(params), &sent) != nil || sent.CWD != cfg.Workdir || sent.MCPServers == nil || len(sent.MCPServers) != 0 {
		t.Fatalf("session/new params = %s, want cwd %q and an empty mcpServers array", params, cfg.Workdir)
	}
}

func TestListModelsFailures(t *testing.T) {
	cases := []struct {
		mode string
		is   error
	}{
		{"none", ErrNoModelOption},
		{"absent", ErrNoModelOption},
		{"init_error", errProbeHandshake},
		{"session_error", errProbeSession},
		{"garbage", errProbeSession},
		{"no_session_id", errProbeSession},
	}
	for _, tc := range cases {
		t.Run(tc.mode, func(t *testing.T) {
			cfg, _ := probeCfg(t, tc.mode)
			_, models, err := ListModels(context.Background(), cfg)
			if !errors.Is(err, tc.is) || len(models) != 0 {
				t.Fatalf("ListModels = (%v, %v), want %v", models, err, tc.is)
			}
		})
	}
	t.Run("command that does not start", func(t *testing.T) {
		_, _, err := ListModels(context.Background(), StdioConfig{Command: filepath.Join(t.TempDir(), "missing-peer"), Timeout: time.Second})
		if err == nil {
			t.Fatal("expected a start error")
		}
	})
}

func TestListModelsTimesOutAndStopsThePeer(t *testing.T) {
	cfg, log := probeCfg(t, "hang")
	cfg.Timeout = 300 * time.Millisecond
	started := time.Now()
	_, _, err := ListModels(context.Background(), cfg)
	if !errors.Is(err, context.DeadlineExceeded) || time.Since(started) > 4*time.Second {
		t.Fatalf("ListModels = %v after %v, want a prompt deadline error", err, time.Since(started))
	}
	if runtime.GOOS == "windows" {
		return
	}
	var pid int
	for _, l := range readLog(t, log) {
		if v, ok := strings.CutPrefix(l, "start pid="); ok {
			pid, _ = strconv.Atoi(v)
		}
	}
	if pid == 0 {
		t.Fatal("peer never started")
	}
	deadline := time.Now().Add(2 * time.Second)
	for {
		// Signal 0 only checks that the process still exists.
		if proc, _ := os.FindProcess(pid); proc.Signal(syscall.Signal(0)) != nil {
			return // gone
		}
		if time.Now().After(deadline) {
			t.Fatalf("peer %d still running after ListModels returned", pid)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// A peer that already accepts a model through newSession keeps working: the descriptive fields
// added for the catalogue are lenient, so they cannot make session/new fail.
func TestModelOptionDecodingIsLenientAboutDescriptiveFields(t *testing.T) {
	var parsed struct{ ConfigOptions []modelOption }
	raw := `{"configOptions":[{"id":"m","category":"model","type":"select","currentValue":"a","options":[{"value":"a","name":{"x":1},"description":[1],"group":7},{"group":9,"name":false,"options":[{"value":"b","name":null}]}]}]}`
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		t.Fatalf("unexpected decode failure: %v", err)
	}
	if !parsed.ConfigOptions[0].offers("a") || !parsed.ConfigOptions[0].offers("b") || parsed.ConfigOptions[0].offers("c") {
		t.Fatalf("offers() broke: %+v", parsed.ConfigOptions[0])
	}
	// A malformed value is still rejected, exactly as before.
	if json.Unmarshal([]byte(`{"configOptions":[{"id":"m","options":[{"value":5}]}]}`), &parsed) == nil {
		t.Fatal("a non-string value must still fail to decode")
	}
}

func newProbeManager(t *testing.T) (*Manager, *store.Store, string) {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(context.Background(), filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return NewManager(st, index.New(), agent.NewCredentials(dir), events.NewHub(16), dir, nil), st, dir
}

var probeAgentSeq atomic.Int64

func saveProbeAgent(t *testing.T, st *store.Store, mutate func(*domain.ACPAgent)) domain.ACPAgent {
	t.Helper()
	n := strconv.FormatInt(probeAgentSeq.Add(1), 10)
	ag := domain.ACPAgent{
		Slug: "probe-peer-" + n, Name: "Probe Peer " + n, Kind: domain.AgentKindACPStdio,
		Command: os.Args[0], Args: []string{"-test.run=TestModelProbeHelperProcess"},
		EnvAllowlist: []string{"WEFT_ACP_PROBE_MODE", "WEFT_ACP_PROBE_LOG", "WEFT_PROBE_ALLOWED"},
		Enabled:      true,
	}
	if mutate != nil {
		mutate(&ag)
	}
	saved, err := st.SaveACPAgent(context.Background(), ag)
	if err != nil {
		t.Fatal(err)
	}
	return saved
}

func TestListAgentModelsProbesThenServesTheCache(t *testing.T) {
	mgr, st, _ := newProbeManager(t)
	log := filepath.Join(t.TempDir(), "peer.log")
	t.Setenv("WEFT_ACP_PROBE_MODE", "flat")
	t.Setenv("WEFT_ACP_PROBE_LOG", log)
	ag := saveProbeAgent(t, st, nil)

	first, err := mgr.ListAgentModels(context.Background(), ag.Slug)
	if err != nil {
		t.Fatal(err)
	}
	if first.Source != apitypes.ACPModelsSourceProbe || first.ID != ag.ID || first.Slug != ag.Slug || first.Current != "sonnet" || first.Message != "" || first.CheckedAt == "" {
		t.Fatalf("first = %+v", first)
	}
	want := []apitypes.ACPAgentModelChoice{{ID: "sonnet", Name: "Sonnet", Description: "Balanced"}, {ID: "opus", Name: "Opus"}}
	if !slices.Equal(first.Models, want) {
		t.Fatalf("first.Models = %+v, want %+v", first.Models, want)
	}

	second, err := mgr.ListAgentModels(context.Background(), ag.ID)
	if err != nil {
		t.Fatal(err)
	}
	if second.Source != apitypes.ACPModelsSourceCache || !slices.Equal(second.Models, want) || second.Current != "sonnet" || second.CheckedAt != first.CheckedAt {
		t.Fatalf("second = %+v, want a cache hit identical to the first answer", second)
	}
	if n := countLog(readLog(t, log), "start "); n != 1 {
		t.Fatalf("peer started %d times, want 1 (the second call must not spawn)", n)
	}
	// What a caller does with its copy must not change the cache.
	second.Models[0].ID = "tampered"
	third, _ := mgr.ListAgentModels(context.Background(), ag.ID)
	if third.Models[0].ID != "sonnet" {
		t.Fatalf("cache entry was mutated through a returned slice: %+v", third.Models)
	}
}

func TestListAgentModelsReprobesWhenTheAgentChangesOrTheTTLPasses(t *testing.T) {
	mgr, st, _ := newProbeManager(t)
	log := filepath.Join(t.TempDir(), "peer.log")
	t.Setenv("WEFT_ACP_PROBE_MODE", "flat")
	t.Setenv("WEFT_ACP_PROBE_LOG", log)
	clock := time.Date(2026, 12, 19, 9, 0, 0, 0, time.UTC)
	mgr.modelProbes.now = func() time.Time { return clock }
	ag := saveProbeAgent(t, st, nil)
	starts := func() int { return countLog(readLog(t, log), "start ") }

	probe := func() apitypes.ACPAgentModelsResponse {
		t.Helper()
		res, err := mgr.ListAgentModels(context.Background(), ag.ID)
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	if r := probe(); r.Source != apitypes.ACPModelsSourceProbe || starts() != 1 {
		t.Fatalf("first: %+v starts=%d", r, starts())
	}
	clock = clock.Add(modelCacheTTL - time.Second)
	if r := probe(); r.Source != apitypes.ACPModelsSourceCache || starts() != 1 {
		t.Fatalf("inside the TTL: %+v starts=%d", r, starts())
	}
	clock = clock.Add(2 * time.Second)
	if r := probe(); r.Source != apitypes.ACPModelsSourceProbe || starts() != 2 {
		t.Fatalf("after the TTL: %+v starts=%d", r, starts())
	}

	// Editing the agent (here: different arguments) changes the key even though the ID is the same.
	ag.Args = append(slices.Clone(ag.Args), "-test.v=false")
	if _, err := st.SaveACPAgent(context.Background(), ag); err != nil {
		t.Fatal(err)
	}
	if r := probe(); r.Source != apitypes.ACPModelsSourceProbe || starts() != 3 {
		t.Fatalf("after editing the agent: %+v starts=%d", r, starts())
	}
}

func TestListAgentModelsSharesOneProbeAmongConcurrentCallers(t *testing.T) {
	mgr, st, _ := newProbeManager(t)
	log := filepath.Join(t.TempDir(), "peer.log")
	t.Setenv("WEFT_ACP_PROBE_MODE", "slow") // answers session/new after 400ms
	t.Setenv("WEFT_ACP_PROBE_LOG", log)
	ag := saveProbeAgent(t, st, nil)

	const callers = 8
	results := make([]apitypes.ACPAgentModelsResponse, callers)
	errs := make([]error, callers)
	var wg sync.WaitGroup
	for i := range callers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i], errs[i] = mgr.ListAgentModels(context.Background(), ag.ID)
		}()
	}
	wg.Wait()
	for i := range callers {
		if errs[i] != nil || len(results[i].Models) != 2 || results[i].Source == apitypes.ACPModelsSourceUnavailable {
			t.Fatalf("caller %d got %+v, %v", i, results[i], errs[i])
		}
	}
	if n := countLog(readLog(t, log), "start "); n != 1 {
		t.Fatalf("%d concurrent callers started the peer %d times, want 1", callers, n)
	}
}

func TestListAgentModelsUnavailableIsNotAnError(t *testing.T) {
	ctx := context.Background()
	t.Setenv("WEFT_ACP_PROBE_LOG", filepath.Join(t.TempDir(), "peer.log"))
	mgr, st, _ := newProbeManager(t) // every agent below has its own ID, so they cannot share cache entries

	check := func(t *testing.T, ref, wantMessage string) apitypes.ACPAgentModelsResponse {
		t.Helper()
		res, err := mgr.ListAgentModels(ctx, ref)
		if err != nil {
			t.Fatalf("ListAgentModels returned an error instead of an unavailable answer: %v", err)
		}
		if res.Source != apitypes.ACPModelsSourceUnavailable || res.Models == nil || len(res.Models) != 0 || res.Message != wantMessage || res.CheckedAt == "" {
			t.Fatalf("res = %+v, want unavailable with %q and an empty, non-nil model list", res, wantMessage)
		}
		raw, _ := json.Marshal(res)
		if !strings.Contains(string(raw), `"models":[]`) {
			t.Fatalf("models must marshal as [] not null: %s", raw)
		}
		return res
	}

	t.Run("disabled", func(t *testing.T) {
		t.Setenv("WEFT_ACP_PROBE_MODE", "flat")
		ag := saveProbeAgent(t, st, func(a *domain.ACPAgent) { a.Enabled = false })
		check(t, ag.ID, "Agent is disabled.")
		if n := countLog(readLog(t, os.Getenv("WEFT_ACP_PROBE_LOG")), "start "); n != 0 {
			t.Fatalf("a disabled agent was started %d times", n)
		}
	})
	t.Run("empty command", func(t *testing.T) {
		ag := saveProbeAgent(t, st, func(a *domain.ACPAgent) { a.Command = "  " })
		check(t, ag.ID, "Agent command is empty.")
	})
	t.Run("command not in PATH", func(t *testing.T) {
		ag := saveProbeAgent(t, st, func(a *domain.ACPAgent) { a.Command = "weft-no-such-acp-peer" })
		check(t, ag.ID, "Command not found in PATH.")
	})
	t.Run("workdir outside the allowed directories", func(t *testing.T) {
		ag := saveProbeAgent(t, st, func(a *domain.ACPAgent) { a.Workdir = t.TempDir() })
		res := check(t, ag.ID, "Workdir is not permitted for this agent.")
		if strings.Contains(res.Message, ag.Workdir) {
			t.Fatalf("message leaks the workdir: %q", res.Message)
		}
	})
	t.Run("peer without a model option", func(t *testing.T) {
		t.Setenv("WEFT_ACP_PROBE_MODE", "none")
		ag := saveProbeAgent(t, st, nil)
		check(t, ag.ID, "Agent does not advertise selectable models.")
	})
	t.Run("peer needing sign-in", func(t *testing.T) {
		t.Setenv("WEFT_ACP_PROBE_MODE", "session_error")
		ag := saveProbeAgent(t, st, nil)
		res := check(t, ag.ID, "Agent could not open a session (it may need you to sign in).")
		if strings.Contains(res.Message, "Authentication required") {
			t.Fatalf("message repeats peer text: %q", res.Message)
		}
	})
	t.Run("peer failing the handshake", func(t *testing.T) {
		t.Setenv("WEFT_ACP_PROBE_MODE", "init_error")
		ag := saveProbeAgent(t, st, nil)
		check(t, ag.ID, "Agent did not complete the ACP handshake.")
	})
	t.Run("timeout", func(t *testing.T) {
		mgr.modelProbes.timeout = 300 * time.Millisecond
		t.Setenv("WEFT_ACP_PROBE_MODE", "hang")
		ag := saveProbeAgent(t, st, nil)
		started := time.Now()
		check(t, ag.ID, "Agent did not answer in time.")
		if time.Since(started) > 4*time.Second {
			t.Fatalf("timeout took %v", time.Since(started))
		}
	})
}

func TestListAgentModelsDoesNotCacheFailures(t *testing.T) {
	mgr, st, _ := newProbeManager(t)
	log := filepath.Join(t.TempDir(), "peer.log")
	t.Setenv("WEFT_ACP_PROBE_LOG", log)
	ag := saveProbeAgent(t, st, nil)

	t.Setenv("WEFT_ACP_PROBE_MODE", "session_error")
	res, err := mgr.ListAgentModels(context.Background(), ag.ID)
	if err != nil || res.Source != apitypes.ACPModelsSourceUnavailable {
		t.Fatalf("first = %+v, %v", res, err)
	}
	// The user signs in (or installs the CLI) and asks again: the answer must be fresh.
	t.Setenv("WEFT_ACP_PROBE_MODE", "flat")
	res, err = mgr.ListAgentModels(context.Background(), ag.ID)
	if err != nil || res.Source != apitypes.ACPModelsSourceProbe || len(res.Models) != 2 {
		t.Fatalf("second = %+v, %v", res, err)
	}
	if n := countLog(readLog(t, log), "start "); n != 2 {
		t.Fatalf("peer started %d times, want 2", n)
	}
}

func TestListAgentModelsOtherKindsGetPresetsWithoutSpawning(t *testing.T) {
	mgr, st, _ := newProbeManager(t)
	log := filepath.Join(t.TempDir(), "peer.log")
	t.Setenv("WEFT_ACP_PROBE_MODE", "flat")
	t.Setenv("WEFT_ACP_PROBE_LOG", log)

	headless := saveProbeAgent(t, st, func(a *domain.ACPAgent) { a.Slug, a.Name, a.Kind = "cli-peer", "CLI Peer", domain.AgentKindHeadlessCLI })
	remote := saveProbeAgent(t, st, func(a *domain.ACPAgent) {
		a.Slug, a.Name, a.Kind, a.Command = "remote-peer", "Remote Peer", domain.AgentKindACPRemote, ""
		a.RemoteNodeID, a.EngineID = "node_1", "claude-code-acp"
	})
	for _, ref := range []string{"weft-byok", headless.Slug, remote.ID} {
		res, err := mgr.ListAgentModels(context.Background(), ref)
		if err != nil {
			t.Fatalf("%s: %v", ref, err)
		}
		if res.Source != apitypes.ACPModelsSourcePreset || res.Models == nil || len(res.Models) != 0 || res.Message != "" || res.Current != "" {
			t.Fatalf("%s = %+v, want an empty preset answer", ref, res)
		}
	}
	if n := countLog(readLog(t, log), "start "); n != 0 {
		t.Fatalf("non-stdio agents started %d processes", n)
	}
}

func TestListAgentModelsUnknownAgentIsAnError(t *testing.T) {
	mgr, _, _ := newProbeManager(t)
	_, err := mgr.ListAgentModels(context.Background(), "does-not-exist")
	apiErr, ok := domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrNotFound {
		t.Fatalf("err = %v, want not found", err)
	}
}

func TestListAgentModelsSanitizesTheEnvironment(t *testing.T) {
	mgr, st, _ := newProbeManager(t)
	t.Setenv("WEFT_ACP_PROBE_MODE", "env")
	t.Setenv("WEFT_ACP_PROBE_LOG", filepath.Join(t.TempDir(), "peer.log"))
	t.Setenv("WEFT_PROBE_FORBIDDEN", "top-secret-xyz")
	t.Setenv("WEFT_PROBE_ALLOWED", "safe-val")
	ag := saveProbeAgent(t, st, nil)

	res, err := mgr.ListAgentModels(context.Background(), ag.ID)
	if err != nil || len(res.Models) != 1 {
		t.Fatalf("res = %+v, %v", res, err)
	}
	if name := res.Models[0].Name; name != "forbidden=;allowed=safe-val" {
		t.Fatalf("peer saw env %q: only allow-listed variables may pass", name)
	}
}

func TestListAgentModelsCallerCancellationIsAnErrorNotAnUnavailableAnswer(t *testing.T) {
	mgr, st, _ := newProbeManager(t)
	mgr.modelProbes.timeout = 600 * time.Millisecond
	t.Setenv("WEFT_ACP_PROBE_MODE", "hang")
	t.Setenv("WEFT_ACP_PROBE_LOG", filepath.Join(t.TempDir(), "peer.log"))
	ag := saveProbeAgent(t, st, nil)

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	started := time.Now()
	_, err := mgr.ListAgentModels(ctx, ag.ID)
	if !errors.Is(err, context.DeadlineExceeded) || time.Since(started) > 500*time.Millisecond {
		t.Fatalf("err = %v after %v, want the caller's deadline error without waiting for the probe", err, time.Since(started))
	}
	// The detached probe is still bounded by its own timeout and then releases the key.
	deadline := time.Now().Add(5 * time.Second)
	for {
		mgr.modelProbes.mu.Lock()
		running := len(mgr.modelProbes.inflight)
		mgr.modelProbes.mu.Unlock()
		if running == 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the abandoned probe never finished")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestModelProbeCacheIsBoundedAndEvictsOldestFirst(t *testing.T) {
	var c modelProbeCache
	now := time.Date(2026, 12, 19, 9, 0, 0, 0, time.UTC)
	c.now = func() time.Time { return now }
	ok := func() (modelProbeResult, error) {
		return modelProbeResult{models: []apitypes.ACPAgentModelChoice{{ID: "m"}}}, nil
	}
	for i := range modelCacheMax + 10 {
		if _, cached, err := c.probe(context.Background(), "key-"+strconv.Itoa(i), ok); err != nil || cached {
			t.Fatalf("insert %d: cached=%v err=%v", i, cached, err)
		}
	}
	if len(c.entries) != modelCacheMax {
		t.Fatalf("cache holds %d entries, want exactly %d", len(c.entries), modelCacheMax)
	}
	for _, evicted := range []string{"key-0", "key-9"} {
		if _, hit := c.entries[evicted]; hit {
			t.Errorf("%s should have been evicted first", evicted)
		}
	}
	for _, kept := range []string{"key-10", "key-" + strconv.Itoa(modelCacheMax+9)} {
		if _, hit := c.entries[kept]; !hit {
			t.Errorf("%s should still be cached", kept)
		}
	}
	// Expired entries are dropped before live ones are evicted.
	now = now.Add(modelCacheTTL + time.Second)
	if _, _, err := c.probe(context.Background(), "fresh", ok); err != nil {
		t.Fatal(err)
	}
	if len(c.entries) != 1 {
		t.Fatalf("after expiry the cache holds %d entries, want only the fresh one", len(c.entries))
	}
	// An empty catalogue is not worth keeping.
	empty := func() (modelProbeResult, error) { return modelProbeResult{}, nil }
	if _, _, err := c.probe(context.Background(), "empty", empty); err != nil {
		t.Fatal(err)
	}
	if _, hit := c.entries["empty"]; hit {
		t.Error("an empty catalogue must not be cached")
	}
}

func TestModelProbeCacheSurvivesAPanickingProbe(t *testing.T) {
	var c modelProbeCache
	_, _, err := c.probe(context.Background(), "k", func() (modelProbeResult, error) { panic("peer bug") })
	if err == nil {
		t.Fatal("expected an error for a panicking probe")
	}
	if len(c.inflight) != 0 || len(c.entries) != 0 {
		t.Fatalf("a failed probe left state behind: inflight=%d entries=%d", len(c.inflight), len(c.entries))
	}
	if res, _, err := c.probe(context.Background(), "k", func() (modelProbeResult, error) {
		return modelProbeResult{models: []apitypes.ACPAgentModelChoice{{ID: "ok"}}}, nil
	}); err != nil || len(res.models) != 1 {
		t.Fatalf("the key stayed poisoned: %+v, %v", res, err)
	}
}

func TestModelProbeKeyCoversEverythingThatChangesTheAnswer(t *testing.T) {
	base := domain.ACPAgent{ID: "agt_1", Command: "peer", Args: []string{"a", "b"}, EnvAllowlist: []string{"X", "Y"}, UpdatedAt: time.Unix(100, 0)}
	key := modelProbeKey(base, "/work")
	same := base
	same.EnvAllowlist = []string{"Y", "X"} // order is irrelevant to the environment
	if modelProbeKey(same, "/work") != key {
		t.Error("env allowlist order must not change the key")
	}
	variants := map[string]func(*domain.ACPAgent) string{
		"id":      func(a *domain.ACPAgent) string { a.ID = "agt_2"; return "/work" },
		"command": func(a *domain.ACPAgent) string { a.Command = "other"; return "/work" },
		"args":    func(a *domain.ACPAgent) string { a.Args = []string{"a", "c"}; return "/work" },
		"split":   func(a *domain.ACPAgent) string { a.Args = []string{"ab"}; return "/work" },
		"env":     func(a *domain.ACPAgent) string { a.EnvAllowlist = []string{"X"}; return "/work" },
		"updated": func(a *domain.ACPAgent) string { a.UpdatedAt = time.Unix(101, 0); return "/work" },
		"workdir": func(a *domain.ACPAgent) string { return "/elsewhere" },
	}
	for name, mutate := range variants {
		ag := base
		wd := mutate(&ag)
		if modelProbeKey(ag, wd) == key {
			t.Errorf("changing %s must change the cache key", name)
		}
	}
}
