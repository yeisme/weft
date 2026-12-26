package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// daemonUnderTest is a real daemon on a vault of its own, listening on loopback.
type daemonUnderTest struct {
	t   *testing.T
	rt  *app.Runtime
	cli *client.Client
}

func startDaemon(t *testing.T, dir string, idle ...time.Duration) daemonUnderTest {
	t.Helper()
	cfg := app.ServerConfig{DataDir: dir, Addr: "127.0.0.1:0", Version: "1.0.0"}
	for _, d := range idle {
		cfg.IdleTimeout = d
	}
	rt, err := app.StartServer(context.Background(), cfg)
	if err != nil {
		t.Fatalf("StartServer: %v", err)
	}
	t.Cleanup(func() { _ = rt.Shutdown(context.Background()) })
	cli, err := client.New(client.Options{Endpoint: rt.Endpoint(), Token: rt.APIToken()})
	if err != nil {
		t.Fatal(err)
	}
	return daemonUnderTest{t: t, rt: rt, cli: cli}
}

func (d daemonUnderTest) call(method, path string, body, out any) int {
	d.t.Helper()
	raw, _ := json.Marshal(body)
	req, err := http.NewRequest(method, d.rt.Endpoint()+path, bytes.NewReader(raw))
	if err != nil {
		d.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(client.TokenHeaderName, d.rt.APIToken())
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		d.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	answer, _ := io.ReadAll(resp.Body)
	if resp.StatusCode/100 != 2 {
		d.t.Fatalf("%s %s = %d: %s", method, path, resp.StatusCode, answer)
	}
	if out != nil {
		if err := json.Unmarshal(answer, out); err != nil {
			d.t.Fatal(err)
		}
	}
	return resp.StatusCode
}

// busyWithOneTurn leaves a turn running that never gets an answer, and returns its conversation.
func (d daemonUnderTest) busyWithOneTurn() string {
	d.t.Helper()
	asked, hang := make(chan struct{}, 1), make(chan struct{})
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		select {
		case asked <- struct{}{}:
		default:
		}
		select {
		case <-r.Context().Done():
		case <-hang:
		}
	}))
	d.t.Cleanup(func() {
		close(hang)
		model.Close()
	})
	d.call("POST", "/api/v1/agent/providers", map[string]any{"name": "Local", "kind": "openai_compatible", "base_url": model.URL + "/v1", "default_model": "m", "is_default": true}, nil)
	var sess apitypes.AgentSessionDTO
	d.call("POST", "/api/v1/agent/sessions", map[string]any{"locale": "en"}, &sess)
	d.call("POST", "/api/v1/agent/sessions/"+sess.ID+":prompt", map[string]any{"prompt": "work", "async": true, "locale": "en"}, nil)
	select {
	case <-asked:
	case <-time.After(10 * time.Second):
		d.t.Fatal("the model was never asked")
	}
	return sess.ID
}

// watch holds an event stream open, as Studio does.
func (d daemonUnderTest) watch() {
	d.t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	d.t.Cleanup(cancel)
	req, _ := http.NewRequestWithContext(ctx, "GET", d.rt.Endpoint()+"/api/v1/events", nil)
	req.Header.Set(client.TokenHeaderName, d.rt.APIToken())
	resp, err := http.DefaultClient.Do(req)
	if err != nil || resp.StatusCode != 200 {
		d.t.Fatalf("event stream: %v %v", resp, err)
	}
	go func() {
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
	}()
}

func TestBusyDaemonPutsOffAnUpgradeButStopsWhenTold(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	d := startDaemon(t, dir)
	sid := d.busyWithOneTurn()
	d.watch()

	// A newer client that wants to take over is told the daemon is busy, and the daemon goes on.
	_, err := daemon.AttachOrSpawn(ctx, daemon.AttachOptions{
		DataDir: dir, ClientVersion: "2.0.0", Getenv: func(string) string { return "" },
		Spawner: func(context.Context, daemon.SpawnRequest) error {
			t.Error("a new daemon was started beside a busy one")
			return nil
		},
	})
	if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrDaemonBusyUpgrade {
		t.Fatalf("attach = %v, want DAEMON_BUSY_UPGRADE", err)
	}
	health, err := d.cli.Health(ctx)
	if err != nil || health.ActiveJobs != 1 {
		t.Fatalf("after the refused upgrade: %+v, %v", health, err)
	}
	select {
	case <-d.rt.DrainCh():
		t.Fatal("the daemon began to stop")
	default:
	}

	// The person's stop means it, busy and watched as the daemon is.
	stopped := make(chan error, 1)
	go func() { stopped <- d.rt.Wait(ctx) }()
	resp, err := d.cli.Drain(ctx)
	if err != nil || !resp.Draining || resp.ActiveJobs != 1 {
		t.Fatalf("stop = %+v, %v", resp, err)
	}
	select {
	case err := <-stopped:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the daemon did not stop")
	}

	next := startDaemon(t, dir)
	var got apitypes.AgentSessionDTO
	next.call("GET", "/api/v1/agent/sessions/"+sid, nil, &got)
	if got.Status != "failed" || len(got.Messages) != 2 || got.Messages[1].Status != "interrupted" {
		t.Fatalf("after the restart: %s %+v", got.Status, got.Messages)
	}
}

// A daemon that was killed leaves its turn marked as running. The next one says that it is over.
func TestStartingDaemonEndsTurnsADeadOneLeftOpen(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	first := startDaemon(t, dir)
	var sess apitypes.AgentSessionDTO
	first.call("POST", "/api/v1/agent/sessions", map[string]any{"locale": "zh-CN"}, &sess)
	if err := first.rt.Shutdown(ctx); err != nil {
		t.Fatal(err)
	}

	paths, err := app.ResolvePaths(dir)
	if err != nil {
		t.Fatal(err)
	}
	st, err := store.Open(ctx, paths.DBPath)
	if err != nil {
		t.Fatal(err)
	}
	saved, err := st.GetAgentSession(ctx, sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	saved.Status = "running"
	err = st.BeginTurn(ctx, store.TurnStart{
		Session: saved,
		Message: domain.AgentMessage{SessionID: sess.ID, Role: "user", ContentMarkdown: "整理一下"},
		Turn:    store.AgentTurn{RunID: "run_dead", SessionID: sess.ID, TurnID: "turn_dead", AgentSlug: "weft-byok", Prompt: "整理一下", Phase: "thinking", CreatedAt: time.Now().UTC()},
	})
	if closeErr := st.Close(); err != nil || closeErr != nil {
		t.Fatal(err, closeErr)
	}

	next := startDaemon(t, dir)
	var got apitypes.AgentSessionDTO
	next.call("GET", "/api/v1/agent/sessions/"+sess.ID, nil, &got)
	if got.Status != "failed" || len(got.Messages) != 2 || got.Messages[1].Status != "interrupted" || !strings.Contains(got.Messages[1].ContentMarkdown, "重新发送") {
		t.Fatalf("after the crash: %s %+v", got.Status, got.Messages)
	}
}

func TestDaemonDoesNotStopForBeingIdleWhileATurnRuns(t *testing.T) {
	d := startDaemon(t, t.TempDir(), 100*time.Millisecond)
	sid := d.busyWithOneTurn()
	// Nobody is connected any more; the turn alone keeps the daemon.
	select {
	case <-d.rt.DrainCh():
		t.Fatal("stopped for being idle while the Agent was working")
	case <-time.After(500 * time.Millisecond):
	}
	d.call("POST", "/api/v1/agent/sessions/"+sid+":cancel", nil, nil)
	select {
	case <-d.rt.DrainCh():
	case <-time.After(10 * time.Second):
		t.Fatal("never stopped once nothing was left to do")
	}
}

func TestIdleDaemonMakesWayForAnUpgrade(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	d := startDaemon(t, dir)
	stopped := make(chan error, 1)
	go func() { stopped <- d.rt.Wait(ctx) }()
	spawned := make(chan struct{}, 1)
	_, _ = daemon.AttachOrSpawn(ctx, daemon.AttachOptions{
		DataDir: dir, ClientVersion: "2.0.0", Getenv: func(string) string { return "" }, ReadinessTimeout: 100 * time.Millisecond,
		Spawner: func(context.Context, daemon.SpawnRequest) error {
			spawned <- struct{}{}
			return nil
		},
	})
	select {
	case <-spawned:
	default:
		t.Fatal("the idle daemon did not make way")
	}
	select {
	case <-stopped:
	case <-time.After(10 * time.Second):
		t.Fatal("the idle daemon did not stop")
	}
}
