package acp_test

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"sync"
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

type stubToolBridge struct {
	mu      sync.Mutex
	handler func(ctx context.Context, name string, rawArgs json.RawMessage) (string, bool)
}

func (s *stubToolBridge) ListTools() []acp.ToolSchema {
	return []acp.ToolSchema{
		{Name: "weft_task_manage", Description: "Manage tasks", InputSchema: map[string]any{"type": "object"}},
		{Name: "weft_workspace_snapshot", Description: "Snapshot", ReadOnly: true, InputSchema: map[string]any{"type": "object"}},
		{Name: "weft_playbook_query", Description: "Playbook", ReadOnly: true, InputSchema: map[string]any{"type": "object"}},
	}
}

func (s *stubToolBridge) CallTool(ctx context.Context, name string, rawArgs json.RawMessage) (string, bool) {
	s.mu.Lock()
	h := s.handler
	s.mu.Unlock()
	if h != nil {
		return h(ctx, name, rawArgs)
	}
	return `{}`, false
}

func TestRunStatusPhasesToolTelemetryAndArtifacts(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	hub := events.NewHub(128)
	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()

	mgr := acp.NewManager(st, index.New(), agent.NewCredentials(dir), hub, dir, nil)
	defer mgr.Close()
	mgr.SetToolBridge(&stubToolBridge{
		handler: func(ctx context.Context, name string, rawArgs json.RawMessage) (string, bool) {
			switch name {
			case "weft_playbook_query":
				return `{"markdown":"Prefer clean typography."}`, false
			case "weft_task_manage":
				time.Sleep(5 * time.Millisecond)
				return `{"id":"tsk_real_01","title":"Ship telemetry","status":"todo","priority":"medium"}`, false
			default:
				return `{"ok":true}`, false
			}
		},
	})

	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{
		AgentID: "agt_weft_byok", AgentSlug: "weft-byok", Locale: "en",
	})
	if err != nil {
		t.Fatal(err)
	}

	_, msg, queued, err := mgr.PromptSession(ctx, sess.ID, apitypes.AgentPromptRequest{
		Prompt: "Create task Ship telemetry",
		Locale: "en",
	})
	if err != nil || queued || msg == nil {
		t.Fatalf("PromptSession = (msg=%+v queued=%v err=%v)", msg, queued, err)
	}

	// Drain SSE events and assert real phase progression + tool_start/tool + artifact + done.
	phases := map[string]bool{}
	var sawToolStart, sawToolDone, sawArtifact, sawDone bool
	var toolStartID, toolDoneID string
	deadline := time.After(500 * time.Millisecond)
drain:
	for {
		select {
		case ev := <-sub.Events:
			if ev.Type != domain.EventAgentChunk {
				continue
			}
			var payload map[string]any
			_ = json.Unmarshal(ev.Data, &payload)
			if _, hasTopLevelStatus := payload["status"]; hasTopLevelStatus {
				t.Fatalf("EventAgentChunk must never contain top-level 'status' (breaks agentStream isStatus discrimination): %+v", payload)
			}
			kind, _ := payload["kind"].(string)
			switch kind {
			case "phase":
				if ph, _ := payload["phase"].(string); ph != "" {
					phases[ph] = true
				}
			case "tool_start":
				if tn, _ := payload["tool_name"].(string); tn == "weft_task_manage" {
					sawToolStart = true
					toolStartID, _ = payload["step_id"].(string)
					if stVal, _ := payload["step_status"].(string); stVal != "running" {
						t.Fatalf("expected tool_start step_status=running, got %q", stVal)
					}
				}
			case "tool":
				if tn, _ := payload["tool_name"].(string); tn == "weft_task_manage" {
					sawToolDone = true
					toolDoneID, _ = payload["step_id"].(string)
					if stVal, _ := payload["step_status"].(string); stVal != "ok" {
						t.Fatalf("expected tool step_status=ok, got %q", stVal)
					}
				}
			case "artifact":
				if art, ok := payload["artifact"].(map[string]any); ok {
					if art["id"] == "tsk_real_01" && art["kind"] == "task" {
						sawArtifact = true
					}
				}
			case "done":
				sawDone = true
				break drain
			}
		case <-deadline:
			break drain
		}
	}

	for _, want := range []string{acp.PhaseContext, acp.PhaseThinking, acp.PhaseTools, acp.PhaseSynthesizing} {
		if !phases[want] {
			t.Fatalf("missing expected phase %q in emitted phases %+v", want, phases)
		}
	}
	if !sawToolStart || !sawToolDone || toolStartID == "" || toolStartID != toolDoneID {
		t.Fatalf("expected matching tool_start/tool step_id, got start=(%v,%q) done=(%v,%q)", sawToolStart, toolStartID, sawToolDone, toolDoneID)
	}
	if !sawArtifact || !sawDone {
		t.Fatalf("expected artifact and done events, got artifact=%v done=%v", sawArtifact, sawDone)
	}

	// Verify live in-memory status endpoint payload
	status, err := mgr.GetSessionStatus(ctx, sess.ID)
	if err != nil {
		t.Fatalf("GetSessionStatus: %v", err)
	}
	if status.Active || status.Phase != acp.PhaseDone || status.Status != "completed" || status.RunID == "" {
		t.Fatalf("unexpected completed status: %+v", status)
	}
	if !strings.Contains(status.Goal, "Ship telemetry") || len(status.Artifacts) != 1 || status.Artifacts[0].ID != "tsk_real_01" {
		t.Fatalf("unexpected goal/artifacts: %+v", status)
	}
	foundToolStep := false
	for _, s := range status.Steps {
		if s.Tool == "weft_task_manage" && s.Status == "ok" && s.DurationMS >= 0 {
			foundToolStep = true
		}
	}
	if !foundToolStep {
		t.Fatalf("expected weft_task_manage step in status.Steps: %+v", status.Steps)
	}

	// Verify cold-restart recovery from SQLite history
	freshMgr := acp.NewManager(st, index.New(), agent.NewCredentials(dir), hub, dir, nil)
	defer freshMgr.Close()
	recovered, err := freshMgr.GetSessionStatus(ctx, sess.ID)
	if err != nil {
		t.Fatalf("freshMgr.GetSessionStatus: %v", err)
	}
	if recovered.Active || recovered.Phase != acp.PhaseDone || !strings.Contains(recovered.Goal, "Ship telemetry") || len(recovered.Steps) == 0 {
		t.Fatalf("unexpected recovered status after restart: %+v", recovered)
	}
}

func TestRealCancellationInterruptsInFlightToolAndPersistsState(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	hub := events.NewHub(128)
	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()

	toolStarted := make(chan struct{}, 1)
	toolCancelled := make(chan struct{}, 1)

	mgr := acp.NewManager(st, index.New(), agent.NewCredentials(dir), hub, dir, nil)
	defer mgr.Close()
	mgr.SetToolBridge(&stubToolBridge{
		handler: func(toolCtx context.Context, name string, rawArgs json.RawMessage) (string, bool) {
			if name == "weft_playbook_query" {
				return `{}`, false
			}
			select {
			case toolStarted <- struct{}{}:
			default:
			}
			<-toolCtx.Done()
			select {
			case toolCancelled <- struct{}{}:
			default:
			}
			return `{"error":"cancelled"}`, true
		},
	})

	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{
		AgentID: "agt_weft_byok", AgentSlug: "weft-byok", Locale: "en",
	})
	if err != nil {
		t.Fatal(err)
	}

	doneCh := make(chan domain.AgentMessage, 1)
	receipt, err := mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{
		Prompt: "Inspect workspace overview",
		Locale: "en",
		Async:  true,
	}, func(m domain.AgentMessage) {
		doneCh <- m
	})
	if err != nil || !receipt.Async || receipt.RunID == "" {
		t.Fatalf("Submit async = (%+v, %v)", receipt, err)
	}

	select {
	case <-toolStarted:
	case <-time.After(2 * time.Second):
		t.Fatal("tool never started")
	}

	// Check live status while tool is actively executing
	liveStatus, err := mgr.GetSessionStatus(ctx, sess.ID)
	if err != nil {
		t.Fatalf("GetSessionStatus(live): %v", err)
	}
	if !liveStatus.Active || liveStatus.Phase != acp.PhaseTools || liveStatus.RunID != receipt.RunID {
		t.Fatalf("expected active tools phase, got %+v", liveStatus)
	}
	var hasRunningTool bool
	for _, s := range liveStatus.Steps {
		if s.Kind == "tool" && s.Status == "running" {
			hasRunningTool = true
		}
	}
	if !hasRunningTool {
		t.Fatalf("expected running tool step during execution, got %+v", liveStatus.Steps)
	}

	// Cancel via real CancelFunc
	cancelRes, _, err := mgr.CancelSessionRun(ctx, sess.ID)
	if err != nil {
		t.Fatalf("CancelSessionRun: %v", err)
	}
	if !cancelRes.Cancelled || cancelRes.SessionID != sess.ID || cancelRes.RunID != receipt.RunID || cancelRes.Status != "cancelled" {
		t.Fatalf("unexpected CancelSessionRun response: %+v", cancelRes)
	}

	select {
	case <-toolCancelled:
	case <-time.After(2 * time.Second):
		t.Fatal("real context cancellation did not interrupt running tool")
	}

	select {
	case m := <-doneCh:
		if m.Status != "cancelled" {
			t.Fatalf("expected cancelled assistant message, got %+v", m)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("turn did not finish cleanly after cancellation")
	}

	afterStatus, err := mgr.GetSessionStatus(ctx, sess.ID)
	if err != nil {
		t.Fatalf("GetSessionStatus(after): %v", err)
	}
	if afterStatus.Active || afterStatus.Phase != acp.PhaseCancelled || afterStatus.Status != "cancelled" {
		t.Fatalf("expected cancelled final status, got %+v", afterStatus)
	}

	// Verify cancelled SSE chunk was emitted
	sawCancelledChunk := false
	deadline := time.After(300 * time.Millisecond)
	for !sawCancelledChunk {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventAgentChunk {
				var p map[string]any
				_ = json.Unmarshal(ev.Data, &p)
				if p["kind"] == "cancelled" && p["run_id"] == receipt.RunID {
					sawCancelledChunk = true
				}
			}
		case <-deadline:
			t.Fatal("expected cancelled SSE chunk event")
		}
	}

	// Second cancel when idle returns cancelled=false cleanly
	secondCancel, _, err := mgr.CancelSessionRun(ctx, sess.ID)
	if err != nil || secondCancel.Cancelled {
		t.Fatalf("expected second cancel to report cancelled=false, got (%+v, %v)", secondCancel, err)
	}
}

func TestApprovalRequiredToolStepStatusAndNoFakeArtifacts(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	mgr := acp.NewManager(st, index.New(), agent.NewCredentials(dir), events.NewHub(64), dir, nil)
	defer mgr.Close()
	mgr.SetToolBridge(&stubToolBridge{
		handler: func(ctx context.Context, name string, rawArgs json.RawMessage) (string, bool) {
			if name == "weft_task_manage" {
				return `{"status":"queued_for_approval","proposal_id":"prop_123","title":"Create task: Gated"}`, false
			}
			return `{}`, false
		},
	})

	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{
		AgentID: "agt_weft_byok", AgentSlug: "weft-byok", Locale: "en",
	})
	if err != nil {
		t.Fatal(err)
	}
	_, _, _, err = mgr.PromptSession(ctx, sess.ID, apitypes.AgentPromptRequest{
		Prompt: "Create task Gated",
		Locale: "en",
	})
	if err != nil {
		t.Fatalf("PromptSession: %v", err)
	}

	status, err := mgr.GetSessionStatus(ctx, sess.ID)
	if err != nil {
		t.Fatalf("GetSessionStatus: %v", err)
	}
	if len(status.Artifacts) != 0 {
		t.Fatalf("expected 0 artifacts for approval-gated write, got %+v", status.Artifacts)
	}
	foundApproval := false
	for _, s := range status.Steps {
		if s.Tool == "weft_task_manage" && s.Status == "approval_required" {
			foundApproval = true
		}
	}
	if !foundApproval {
		t.Fatalf("expected approval_required tool step status, got %+v", status.Steps)
	}
}
