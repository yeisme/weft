package acp_test

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// TestHelperProcess runs inside a subprocess to emulate mock ACP stdio and Headless CLI binaries.
func TestHelperProcess(t *testing.T) {
	mode := os.Getenv("WEFT_ACP_TEST_MODE")
	if mode == "" {
		return
	}
	switch mode {
	case "acp_stdio", "acp_model":
		selected := false
		sc := bufio.NewScanner(os.Stdin)
		for sc.Scan() {
			var req struct {
				ID     *int64          `json:"id"`
				Method string          `json:"method"`
				Params json.RawMessage `json:"params"`
			}
			if json.Unmarshal(sc.Bytes(), &req) != nil {
				continue
			}
			switch req.Method {
			case "initialize":
				fmt.Printf(`{"jsonrpc":"2.0","id":%d,"result":{"protocolVersion":1,"serverInfo":{"name":"mock-acp"}}}`+"\n", *req.ID)
			case "session/new":
				if mode == "acp_model" {
					fmt.Printf(`{"jsonrpc":"2.0","id":%d,"result":{"sessionId":"peer_ses_1","configOptions":[{"id":"engine","category":"model","type":"select","currentValue":"original","options":[{"value":"chosen"}]},{"id":"speed","currentValue":true}]}}`+"\n", *req.ID)
					continue
				}
				fmt.Printf(`{"jsonrpc":"2.0","id":%d,"result":{"sessionId":"peer_ses_1"}}`+"\n", *req.ID)
			case "session/set_config_option":
				var option struct{ SessionID, ConfigID, Value string }
				if json.Unmarshal(req.Params, &option) != nil || option.ConfigID != "engine" || option.Value != "chosen" || option.SessionID != "peer_ses_1" {
					os.Exit(2)
				}
				selected = true
				fmt.Printf(`{"jsonrpc":"2.0","id":%d,"result":{"configOptions":[{"id":"engine","category":"model","type":"select","currentValue":"chosen"}]}}`+"\n", *req.ID)
			case "session/prompt":
				if mode == "acp_model" && !selected {
					os.Exit(3)
				}
				fmt.Println(`{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"peer_ses_1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Hello "}}}}`)
				fmt.Println(`{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"peer_ses_1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"from ACP!"}}}}`)
				fmt.Printf(`{"jsonrpc":"2.0","id":%d,"result":{"stopReason":"end_turn"}}`+"\n", *req.ID)
			}
		}
		os.Exit(0)
	case "headless_claude":
		// Verify host secret env was NOT leaked unless allowlisted.
		leaked := os.Getenv("WEFT_TEST_FORBIDDEN_SECRET")
		allowed := os.Getenv("WEFT_TEST_ALLOWED_VAR")
		fmt.Println(`{"type":"content_block_delta","delta":{"text":"Streamed "}}`)
		fmt.Printf(`{"type":"item.completed","item":{"text":"headless reply (allowed=%s leaked=%s)"}}`+"\n", allowed, leaked)
		os.Exit(0)
	case "headless_sleep":
		time.Sleep(5 * time.Second)
		os.Exit(0)
	case "headless_slow":
		time.Sleep(150 * time.Millisecond)
		fmt.Println("ok-slow")
		os.Exit(0)
	}
	os.Exit(1)
}

func TestACPStdioProtocolAndStreaming(t *testing.T) {
	var chunks []acp.StreamChunk
	out, err := acp.RunACPPrompt(context.Background(), acp.StdioConfig{
		Command: os.Args[0],
		Args:    []string{"-test.run=TestHelperProcess"},
		Env:     append(acp.BuildSanitizedEnv(nil), "WEFT_ACP_TEST_MODE=acp_stdio"),
		Timeout: 5 * time.Second,
	}, "Summarize assets", func(ch acp.StreamChunk) {
		chunks = append(chunks, ch)
	})
	if err != nil {
		t.Fatalf("RunACPPrompt failed: %v", err)
	}
	if out != "Hello from ACP!" || len(chunks) != 2 {
		t.Fatalf("unexpected output=%q chunks=%+v", out, chunks)
	}
}

func TestHeadlessEnvIsolationTimeoutAndWorkdir(t *testing.T) {
	t.Setenv("WEFT_TEST_FORBIDDEN_SECRET", "top-secret-xyz")
	t.Setenv("WEFT_TEST_ALLOWED_VAR", "safe-val")

	env := acp.BuildSanitizedEnv([]string{"WEFT_TEST_ALLOWED_VAR"})
	for _, kv := range env {
		if strings.HasPrefix(kv, "WEFT_TEST_FORBIDDEN_SECRET=") {
			t.Fatalf("forbidden secret leaked into sanitized env: %q", kv)
		}
	}
	out, err := acp.RunHeadlessCLI(context.Background(), acp.HeadlessConfig{
		Command: os.Args[0],
		Args:    []string{"-test.run=TestHelperProcess"},
		Env:     append(env, "WEFT_ACP_TEST_MODE=headless_claude"),
		Timeout: 5 * time.Second,
	}, "ping", nil)
	if err != nil {
		t.Fatalf("RunHeadlessCLI failed: %v", err)
	}
	if !strings.Contains(out, "allowed=safe-val") || !strings.Contains(out, "leaked=") || strings.Contains(out, "top-secret-xyz") {
		t.Fatalf("unexpected headless output: %q", out)
	}

	// Verify timeout kills sleeping child process promptly.
	start := time.Now()
	_, tErr := acp.RunHeadlessCLI(context.Background(), acp.HeadlessConfig{
		Command: os.Args[0],
		Args:    []string{"-test.run=TestHelperProcess"},
		Env:     append(env, "WEFT_ACP_TEST_MODE=headless_sleep"),
		Timeout: 120 * time.Millisecond,
	}, "sleep", nil)
	if tErr == nil || time.Since(start) > 2*time.Second {
		t.Fatalf("expected quick timeout kill, err=%v elapsed=%v", tErr, time.Since(start))
	}

	// Verify workdir sandbox validation.
	dataDir := t.TempDir()
	outsideDir := t.TempDir()
	if _, err := acp.ValidateWorkdir(dataDir, nil, dataDir); err != nil {
		t.Fatalf("expected dataDir allowed: %v", err)
	}
	if _, err := acp.ValidateWorkdir(outsideDir, nil, dataDir); err == nil {
		t.Fatal("expected outside workdir denied")
	}
	if _, err := acp.ValidateWorkdir(outsideDir, []string{outsideDir}, dataDir); err != nil {
		t.Fatalf("expected allowlisted workdir allowed: %v", err)
	}
}

func TestManagerConcurrencyHealthAndSSEEvents(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	idx := index.New()
	hub := events.NewHub(64)
	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()

	mgr := acp.NewManager(st, idx, agent.NewCredentials(dir), hub, dir, nil)

	// Builtin BYOK health check
	h, err := mgr.CheckHealth(ctx, "weft-byok")
	if err != nil || !h.OK || h.Status != "ready" {
		t.Fatalf("CheckHealth(weft-byok) = (%+v, %v)", h, err)
	}

	// Create session and run BYOK prompt in Chinese
	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{
		AgentID: "agt_weft_byok", AgentSlug: "weft-byok", Locale: "zh-CN",
	})
	if err != nil {
		t.Fatal(err)
	}
	updated, msg, queued, err := mgr.PromptSession(ctx, sess.ID, apitypes.AgentPromptRequest{
		Prompt: "帮我整理素材", Locale: "zh-CN",
	})
	if err != nil || queued || msg == nil || updated.Status != "completed" || !strings.Contains(msg.ContentMarkdown, "还没有接模型") {
		t.Fatalf("PromptSession = (status=%s queued=%v msg=%+v err=%v)", updated.Status, queued, msg, err)
	}

	// Verify SSE hub received agent.chunk and agent.status
	var sawChunk, sawStatus bool
	deadline := time.After(500 * time.Millisecond)
	for !sawChunk || !sawStatus {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventAgentChunk {
				sawChunk = true
			}
			if ev.Type == domain.EventAgentStatus {
				sawStatus = true
			}
		case <-deadline:
			t.Fatalf("missing SSE events: sawChunk=%v sawStatus=%v", sawChunk, sawStatus)
		}
	}

	// Verify per-agent max_concurrency=1 serializes two concurrent CompleteWithAgent calls.
	t.Setenv("WEFT_ACP_TEST_MODE", "headless_slow")
	slowAgent, err := st.SaveACPAgent(ctx, domain.ACPAgent{
		Slug: "slow-test", Name: "Slow Test", Kind: domain.AgentKindHeadlessCLI,
		Command: os.Args[0], Args: []string{"-test.run=TestHelperProcess"},
		Workdir: dir, MaxConcurrency: 1, TimeoutSec: 10,
		EnvAllowlist: []string{"WEFT_ACP_TEST_MODE"}, Enabled: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	var succeeded atomic.Int32
	t0 := time.Now()
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if out, mode, err := mgr.CompleteWithAgent(ctx, slowAgent.ID, "", "run"); err == nil && mode == "headless_cli" && strings.Contains(out, "ok-slow") {
				succeeded.Add(1)
			}
		}()
	}
	wg.Wait()
	if succeeded.Load() != 2 || time.Since(t0) < 250*time.Millisecond {
		t.Fatalf("expected serialized max_concurrency=1 (>=250ms, 2 ok), got ok=%d elapsed=%v", succeeded.Load(), time.Since(t0))
	}
}

func TestACPModelNegotiation(t *testing.T) {
	cfg := acp.StdioConfig{Command: os.Args[0], Args: []string{"-test.run=TestHelperProcess"}, Env: append(acp.BuildSanitizedEnv(nil), "WEFT_ACP_TEST_MODE=acp_model"), Timeout: 5 * time.Second, Model: "chosen"}
	if out, err := acp.RunACPPrompt(t.Context(), cfg, "hello", nil); err != nil || out != "Hello from ACP!" {
		t.Fatal(out, err)
	}
	cfg.Model = "absent"
	if out, err := acp.RunACPPrompt(t.Context(), cfg, "must stay local", nil); err == nil || !strings.Contains(err.Error(), "does not offer") || out != "" {
		t.Fatal(out, err)
	}
}
