package acp

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/acp/remote"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Manager orchestrates BYOK, ACP stdio, Headless CLI, and Remote ACP (`acp.remote.v1`)
// agent execution, per-agent concurrency pools, sandboxed env/workdir checks, and SSE streaming.
type Manager struct {
	store      *store.Store
	index      *index.Engine
	creds      *agent.Credentials
	hub        events.Publisher
	remoteHub  *remote.Hub
	dataDir    string
	httpClient *http.Client
	tools      ToolBridge

	semMu    sync.Mutex
	sems     map[string]chan struct{}
	semCaps  map[string]int
	closed   bool
	turns    sync.WaitGroup
	cancelMu sync.Mutex
	cancels  map[string]context.CancelFunc
	queues   map[string][]queuedTurn
}

// SetToolBridge wires native Weft tools (typically backed by mcpserver.Server) into the Agent loop.
func (m *Manager) SetToolBridge(tb ToolBridge) {
	if m != nil {
		m.tools = tb
	}
}

func NewManager(st *store.Store, idx *index.Engine, creds *agent.Credentials, hub events.Publisher, dataDir string, cli *http.Client) *Manager {
	var rHub *remote.Hub
	if st != nil {
		rHub = remote.NewHub(st, creds, remote.NewClient(cli), remote.NewRegistry(""), hub)
	}
	return &Manager{
		store:      st,
		index:      idx,
		creds:      creds,
		hub:        hub,
		remoteHub:  rHub,
		dataDir:    strings.TrimSpace(dataDir),
		httpClient: cli,
		sems:       make(map[string]chan struct{}),
		semCaps:    make(map[string]int),
		cancels:    make(map[string]context.CancelFunc), queues: make(map[string][]queuedTurn),
	}
}

// RemoteHub returns the paired acp.remote.v1 Hub manager.
func (m *Manager) RemoteHub() *remote.Hub {
	if m == nil {
		return nil
	}
	return m.remoteHub
}

// BuildSanitizedEnv builds a minimal child-process environment containing ONLY
// PATH, HOME (USERPROFILE on Windows), LANG, plus explicitly allowlisted env names.
func BuildSanitizedEnv(allowlist []string) []string {
	allowed := map[string]bool{
		"PATH": true,
		"HOME": true,
		"LANG": true,
	}
	if runtime.GOOS == "windows" {
		allowed["USERPROFILE"] = true
		allowed["SYSTEMROOT"] = true
	}
	for _, raw := range allowlist {
		name := strings.TrimSpace(raw)
		if name != "" && !strings.Contains(name, "=") {
			allowed[name] = true
		}
	}
	env := make([]string, 0, len(allowed))
	for _, kv := range os.Environ() {
		k, _, ok := strings.Cut(kv, "=")
		if !ok {
			continue
		}
		if allowed[k] {
			env = append(env, kv)
		}
	}
	return env
}

// ValidateWorkdir verifies that the resolved workdir is strictly inside one of
// allowedDirs or the configured vault dataDir.
func ValidateWorkdir(workdir string, allowedDirs []string, dataDir string) (string, error) {
	roots := make([]string, 0, len(allowedDirs)+1)
	if strings.TrimSpace(dataDir) != "" {
		if abs, err := filepath.Abs(strings.TrimSpace(dataDir)); err == nil {
			roots = append(roots, abs)
		}
	}
	for _, d := range allowedDirs {
		d = strings.TrimSpace(d)
		if d == "" {
			continue
		}
		if abs, err := filepath.Abs(d); err == nil {
			roots = append(roots, abs)
		}
	}
	target := strings.TrimSpace(workdir)
	if target == "" {
		if len(roots) > 0 {
			return roots[0], nil
		}
		return os.Getwd()
	}
	absTarget, err := filepath.Abs(target)
	if err != nil {
		return "", domain.WrapError(domain.ErrPathDenied, "invalid workdir", err)
	}
	if len(roots) == 0 {
		return "", domain.NewError(domain.ErrPathDenied, "workdir is not permitted: no allowed_dirs configured")
	}
	for _, root := range roots {
		rel, rErr := filepath.Rel(root, absTarget)
		if rErr == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return absTarget, nil
		}
	}
	return "", domain.NewError(domain.ErrPathDenied, "workdir is outside allowed_dirs")
}

// DiscoverLocalCLIs checks PATH for common local CLI agents (claude, codex, agy)
// without leaking absolute host filesystem paths.
func (m *Manager) DiscoverLocalCLIs(ctx context.Context) []apitypes.DiscoveredCLIDTO {
	registered := map[string]bool{}
	if m.store != nil {
		if agents, err := m.store.ListACPAgents(ctx); err == nil {
			for _, a := range agents {
				registered[strings.ToLower(a.Slug)] = true
				if base := strings.ToLower(filepath.Base(a.Command)); base != "" {
					registered[base] = true
				}
			}
		}
	}
	candidates := []struct {
		slug, name, kind, cmd string
		args                  []string
	}{
		{"claude-code", "Claude Code CLI", string(domain.AgentKindHeadlessCLI), "claude", []string{"-p", "--output-format", "stream-json"}},
		{"codex-cli", "Codex CLI", string(domain.AgentKindHeadlessCLI), "codex", []string{"exec", "--json"}},
		{"agy-cli", "Antigravity CLI", string(domain.AgentKindHeadlessCLI), "agy", []string{}},
	}
	out := make([]apitypes.DiscoveredCLIDTO, 0, len(candidates))
	for _, c := range candidates {
		_, err := exec.LookPath(c.cmd)
		out = append(out, apitypes.DiscoveredCLIDTO{
			Slug:       c.slug,
			Name:       c.name,
			Kind:       c.kind,
			Command:    c.cmd,
			Args:       c.args,
			Available:  err == nil,
			Registered: registered[c.slug] || registered[c.cmd],
		})
	}
	return out
}

// CheckHealth probes an agent's readiness, updates acp_agents status columns, and emits agent.status.
func (m *Manager) CheckHealth(ctx context.Context, idOrSlug string) (apitypes.ACPAgentHealthResponse, error) {
	if m.store == nil {
		return apitypes.ACPAgentHealthResponse{}, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
	}
	ag, err := m.store.GetACPAgent(ctx, idOrSlug)
	if err != nil {
		return apitypes.ACPAgentHealthResponse{}, err
	}
	started := time.Now()
	now := started.UTC()
	var ok bool
	var status, msg, lastErr string

	switch ag.Kind {
	case domain.AgentKindBYOK:
		ok, status, msg = true, "ready", "Built-in BYOK agent ready (offline fallback active if no provider key is set)"
		if providers, pErr := m.store.Providers(ctx); pErr == nil && len(providers) > 0 {
			for _, p := range providers {
				if p.Kind == "openai_compatible" {
					msg = fmt.Sprintf("Connected to local provider %s (%s)", p.Name, p.DefaultModel)
					break
				}
				if m.creds != nil {
					if has, _ := m.creds.HasToken(p.CredentialRef); has {
						msg = fmt.Sprintf("BYOK provider %s (%s) configured", p.Name, p.DefaultModel)
						break
					}
				}
			}
		}
	case domain.AgentKindACPStdio:
		if strings.TrimSpace(ag.Command) == "" {
			status, lastErr, msg = "error", "command is empty", "ACP stdio command is empty"
		} else if _, lpErr := exec.LookPath(ag.Command); lpErr != nil {
			status, lastErr, msg = "unavailable", "command not found in PATH", "Command not found in PATH"
		} else if wd, wdErr := ValidateWorkdir(ag.Workdir, ag.AllowedDirs, m.dataDir); wdErr != nil {
			status, lastErr, msg = "error", wdErr.Error(), wdErr.Error()
		} else {
			probeErr := ProbeACP(ctx, StdioConfig{
				Command: ag.Command, Args: ag.Args, Workdir: wd,
				Env: BuildSanitizedEnv(ag.EnvAllowlist), Timeout: 5 * time.Second,
			})
			if probeErr != nil {
				status, lastErr, msg = "error", domain.RedactSensitiveText(probeErr.Error()), "ACP initialize probe failed"
			} else {
				ok, status, msg = true, "ready", "ACP stdio initialize succeeded"
			}
		}
	case domain.AgentKindHeadlessCLI:
		if strings.TrimSpace(ag.Command) == "" {
			status, lastErr, msg = "error", "command is empty", "Headless CLI command is empty"
		} else if _, lpErr := exec.LookPath(ag.Command); lpErr != nil {
			status, lastErr, msg = "unavailable", "command not found in PATH", "Command not found in PATH"
		} else if _, wdErr := ValidateWorkdir(ag.Workdir, ag.AllowedDirs, m.dataDir); wdErr != nil {
			status, lastErr, msg = "error", wdErr.Error(), wdErr.Error()
		} else {
			ok, status, msg = true, "ready", fmt.Sprintf("Headless CLI %q found in PATH", filepath.Base(ag.Command))
		}
	case domain.AgentKindACPRemote:
		engID := remote.EngineID(strings.TrimSpace(ag.EngineID))
		if vErr := remote.ValidateRemoteEngine(engID); vErr != nil {
			status, lastErr, msg = "error", vErr.Error(), vErr.Error()
		} else if strings.TrimSpace(ag.RemoteNodeID) == "" {
			status, lastErr, msg = "error", "remote_node_id is required", "Remote ACP agent is not bound to a remote node"
		} else if m.remoteHub == nil {
			status, lastErr, msg = "unavailable", "remote hub unavailable", "Remote ACP hub unavailable"
		} else {
			_, hRes, hErr := m.remoteHub.CheckNodeHealth(ctx, ag.RemoteNodeID)
			if hErr != nil {
				status, lastErr, msg = "unavailable", domain.RedactSensitiveText(hErr.Error()), "Remote node lookup failed"
			} else if !hRes.OK {
				status, lastErr, msg = string(hRes.State), hRes.Message, hRes.Message
			} else {
				ok, status, msg = true, "ready", fmt.Sprintf("Remote %s (%s) ready", ag.EngineID, hRes.Message)
			}
		}
	}

	if !m.store.ReadOnly() {
		_ = m.store.UpdateACPAgentHealth(ctx, ag.ID, status, lastErr, now)
	}
	m.publish(ctx, domain.EventAgentStatus, map[string]any{
		"agent_id": ag.ID, "agent_slug": ag.Slug, "status": status, "ok": ok,
	})
	return apitypes.ACPAgentHealthResponse{
		ID: ag.ID, Slug: ag.Slug, OK: ok, Status: status,
		LatencyMS: time.Since(started).Milliseconds(), Message: msg, CheckedAt: now.Format(time.RFC3339Nano),
	}, nil
}

// acquireSlot enforces per-agent max_concurrency with context cancellation.
func (m *Manager) acquireSlot(ctx context.Context, ag domain.ACPAgent) (func(), error) {
	capN := ag.MaxConcurrency
	if capN <= 0 {
		capN = 2
	}
	m.semMu.Lock()
	sem := m.sems[ag.ID]
	if sem == nil || m.semCaps[ag.ID] != capN {
		sem = make(chan struct{}, capN)
		m.sems[ag.ID] = sem
		m.semCaps[ag.ID] = capN
	}
	m.semMu.Unlock()

	select {
	case sem <- struct{}{}:
		return func() { <-sem }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

type queuedTurn struct {
	id   string
	req  apitypes.AgentPromptRequest
	done func(domain.AgentMessage)
}
type TurnReceipt struct {
	Session       domain.AgentSession
	Message       *domain.AgentMessage
	TurnID        string
	Queued, Async bool
	QueuedCount   int
}

func (m *Manager) CancelSession(ctx context.Context, id string) (domain.AgentSession, error) {
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	sess, err := m.store.GetAgentSession(ctx, id)
	if err != nil {
		return sess, err
	}
	if cancel := m.cancels[id]; cancel != nil {
		cancel()
	}
	sess.Status = "cancelled"
	err = m.store.UpdateAgentSession(ctx, sess)
	m.publish(ctx, domain.EventAgentStatus, map[string]any{"session_id": id, "status": sess.Status, "queued_count": len(m.queues[id])})
	return sess, err
}
func (m *Manager) PromptSession(ctx context.Context, id string, req apitypes.AgentPromptRequest) (domain.AgentSession, *domain.AgentMessage, bool, error) {
	v, err := m.Submit(ctx, id, req, nil)
	return v.Session, v.Message, v.Async, err
}

// Submit reserves a session before preparing the turn. Only the owner hands
// that reservation to the next queued turn, including after cancellation.
func (m *Manager) Submit(ctx context.Context, id string, req apitypes.AgentPromptRequest, done func(domain.AgentMessage)) (v TurnReceipt, err error) {
	if strings.TrimSpace(req.Prompt) == "" && strings.TrimSpace(req.SkillSlug) == "" {
		return v, domain.NewError(domain.ErrInvalidArgument, "prompt required")
	}
	t := queuedTurn{"turn_" + store.NewULID(), req, done}
	v.TurnID = t.id
	m.cancelMu.Lock()
	if m.closed {
		m.cancelMu.Unlock()
		return v, domain.NewError(domain.ErrDaemonRequired, "agent manager is closing")
	}
	if m.cancels[id] != nil {
		if !req.Queue {
			m.cancelMu.Unlock()
			return v, domain.NewError(domain.ErrRepoBusy, "session already running")
		}
		v.Session, err = m.store.GetAgentSession(ctx, id)
		if err == nil {
			m.queues[id] = append(m.queues[id], t)
			v.QueuedCount = len(m.queues[id])
			v.Queued, v.Async = true, true
			m.publish(ctx, domain.EventAgentStatus, map[string]any{"session_id": id, "status": "running", "queued_count": v.QueuedCount})
		}
		m.cancelMu.Unlock()
		return
	}
	sess, ag, prompt, err := m.prepareTurn(ctx, id, req)
	if err != nil {
		m.cancelMu.Unlock()
		return v, err
	}
	v.Session = sess
	v.Async = req.Async || sess.Headless
	parent := ctx
	if v.Async {
		parent = context.WithoutCancel(ctx)
	}
	run, cancel := context.WithCancel(parent)
	m.cancels[id] = cancel
	m.turns.Add(1)
	m.cancelMu.Unlock()
	execute := func() (domain.AgentMessage, error) {
		msg, err := m.executeTurn(run, sess, ag, prompt, t.id, req.WorkspaceContext)
		cancel()
		if done != nil {
			done(msg)
		}
		m.nextTurn(id)
		return msg, err
	}
	if v.Async {
		go execute()
		return v, nil
	}
	msg, err := execute()
	v.Message = &msg
	v.Session, _ = m.store.GetAgentSession(context.WithoutCancel(ctx), id)
	if errors.Is(err, context.Canceled) {
		err = nil
	}
	return v, err
}
func (m *Manager) Close() {
	m.cancelMu.Lock()
	m.closed = true
	clear(m.queues)
	for _, cancel := range m.cancels {
		cancel()
	}
	m.cancelMu.Unlock()
	m.turns.Wait()
}
func (m *Manager) nextTurn(id string) {
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	for len(m.queues[id]) > 0 {
		t := m.queues[id][0]
		m.queues[id] = m.queues[id][1:]
		ctx := context.Background()
		sess, ag, prompt, err := m.prepareTurn(ctx, id, t.req)
		if err != nil {
			m.publish(ctx, domain.EventAgentStatus, map[string]any{"session_id": id, "turn_id": t.id, "status": "failed"})
			continue
		}
		run, cancel := context.WithCancel(ctx)
		m.cancels[id] = cancel
		go func() {
			msg, _ := m.executeTurn(run, sess, ag, prompt, t.id, t.req.WorkspaceContext)
			cancel()
			if t.done != nil {
				t.done(msg)
			}
			m.nextTurn(id)
		}()
		return
	}
	delete(m.cancels, id)
	delete(m.queues, id)
	m.turns.Done()
}
func (m *Manager) prepareTurn(ctx context.Context, sessionID string, req apitypes.AgentPromptRequest) (domain.AgentSession, domain.ACPAgent, string, error) {
	promptText := strings.TrimSpace(req.Prompt)
	skillSlug := strings.TrimSpace(req.SkillSlug)
	if promptText == "" && skillSlug != "" {
		promptText = "/" + skillSlug
	}
	if promptText == "" {
		return domain.AgentSession{}, domain.ACPAgent{}, "", domain.NewError(domain.ErrInvalidArgument, "prompt is required")
	}
	if skillSlug != "" && !strings.HasPrefix(promptText, "/"+skillSlug) {
		promptText = "/" + skillSlug + " " + promptText
	}
	sess, err := m.store.GetAgentSession(ctx, sessionID)
	if err != nil {
		return domain.AgentSession{}, domain.ACPAgent{}, "", err
	}
	ag, err := m.store.GetACPAgent(ctx, firstNonEmpty(sess.AgentID, sess.AgentSlug, "weft-byok"))
	if err != nil {
		return domain.AgentSession{}, domain.ACPAgent{}, "", err
	}
	if !ag.Enabled {
		return domain.AgentSession{}, domain.ACPAgent{}, "", domain.NewError(domain.ErrInvalidArgument, "agent is disabled")
	}

	if req.AssetIDs != nil {
		sess.AssetIDs = req.AssetIDs
	} else if req.WorkspaceContext != nil && len(req.WorkspaceContext.SelectedAssetIDs) > 0 {
		sess.AssetIDs = req.WorkspaceContext.SelectedAssetIDs
	}
	if strings.TrimSpace(req.ProjectID) != "" {
		sess.ProjectID = strings.TrimSpace(req.ProjectID)
	} else if req.WorkspaceContext != nil && strings.TrimSpace(req.WorkspaceContext.ProjectID) != "" {
		sess.ProjectID = strings.TrimSpace(req.WorkspaceContext.ProjectID)
	}
	if strings.TrimSpace(req.Query) != "" {
		sess.Query = strings.TrimSpace(req.Query)
	}
	if strings.TrimSpace(req.Locale) != "" {
		sess.Locale = strings.TrimSpace(req.Locale)
	}
	if sess.Title == "" {
		sess.Title = truncateRunes(promptText, 48)
	}
	headless := req.Headless || sess.Headless
	sess.Headless = headless
	sess.Status = "running"
	if err := m.store.UpdateAgentSession(ctx, sess); err != nil {
		return domain.AgentSession{}, domain.ACPAgent{}, "", err
	}
	if _, err := m.store.AppendAgentMessage(ctx, domain.AgentMessage{
		SessionID: sess.ID, Role: "user", ContentMarkdown: promptText, Status: "done",
	}); err != nil {
		return domain.AgentSession{}, domain.ACPAgent{}, "", err
	}
	m.publish(ctx, domain.EventAgentStatus, map[string]any{
		"session_id": sess.ID, "agent_id": ag.ID, "agent_slug": ag.Slug, "status": "running", "headless": headless,
	})

	return sess, ag, promptText, nil
}

func (m *Manager) executeTurn(ctx context.Context, sess domain.AgentSession, ag domain.ACPAgent, promptText, turnID string, wctx *apitypes.WorkspaceContextDTO) (domain.AgentMessage, error) {
	started := time.Now()
	release, err := m.acquireSlot(ctx, ag)
	if err != nil {
		return m.finishFailedTurn(ctx, sess, ag, started, err), err
	}
	defer release()

	step := func(id, label, status string) {
		m.publish(ctx, domain.EventAgentChunk, map[string]any{"session_id": sess.ID, "turn_id": turnID, "kind": "step", "step_id": id, "step_label": label, "step_status": status})
	}
	step("context", "Load context", "running")
	assets, proj := m.gatherContext(ctx, sess)
	step("context", "Load context", "done")
	step("assets", "Mount assets", "running")
	history := collectConversationHistory(sess.Messages)
	fullPrompt := m.buildRichContextPrompt(ctx, promptText, sess.Locale, assets, proj, wctx)
	cliPrompt := appendHistoryBlockForCLI(fullPrompt, history)
	step("assets", "Mount assets", "done")
	var partial strings.Builder
	var streamMu sync.Mutex
	onChunk := func(ch StreamChunk) {
		streamMu.Lock()
		defer streamMu.Unlock()
		emit := func(delta string) {
			if ctx.Err() != nil {
				return
			}
			if ch.Kind == "text" {
				partial.WriteString(delta)
			}
			payload := map[string]any{"session_id": sess.ID, "turn_id": turnID, "agent_id": ag.ID, "agent_slug": ag.Slug, "kind": ch.Kind, "delta": delta, "content": delta, "tool_name": ch.ToolName}
			if len(ch.Metadata) > 0 {
				payload["metadata"] = ch.Metadata
			}
			m.publish(ctx, domain.EventAgentChunk, payload)
		}
		safe := domain.RedactSensitiveText(ch.Content)
		if ch.Kind == "text" {
			smoothText(ctx, safe, emit)
		} else {
			emit(safe)
		}
	}
	fail := func(err error) (domain.AgentMessage, error) {
		streamMu.Lock()
		defer streamMu.Unlock()
		return m.finishFailedTurn(ctx, sess, ag, started, err, partial.String()), err
	}
	step("agent", "Invoke agent", "running")
	var replyMD, providerMode string
	var proposals []domain.AgentProposal
	var toolCalls []domain.AgentToolCall
	switch ag.Kind {
	case domain.AgentKindBYOK:
		replyMD, providerMode, proposals, toolCalls = m.runBYOK(ctx, ag, sess.Locale, promptText, fullPrompt, history, assets, proj, wctx, onChunk)
		if providerMode == "stream_error" {
			return fail(errors.New("model stream interrupted"))
		}
	case domain.AgentKindACPStdio:
		wd, wdErr := ValidateWorkdir(ag.Workdir, ag.AllowedDirs, m.dataDir)
		if wdErr != nil {
			return fail(wdErr)
		}
		out, runErr := RunACPPrompt(ctx, StdioConfig{
			Command: ag.Command, Args: ag.Args, Workdir: wd,
			Env: BuildSanitizedEnv(ag.EnvAllowlist), Timeout: time.Duration(ag.TimeoutSec) * time.Second,
		}, cliPrompt, onChunk)
		if runErr != nil {
			return fail(runErr)
		}
		replyMD, providerMode = domain.RedactSensitiveText(out), "acp_stdio"

	case domain.AgentKindHeadlessCLI:
		wd, wdErr := ValidateWorkdir(ag.Workdir, ag.AllowedDirs, m.dataDir)
		if wdErr != nil {
			return fail(wdErr)
		}
		out, runErr := RunHeadlessCLI(ctx, HeadlessConfig{
			Command: ag.Command, Args: ag.Args, Workdir: wd,
			Env: BuildSanitizedEnv(ag.EnvAllowlist), Timeout: time.Duration(ag.TimeoutSec) * time.Second,
		}, cliPrompt, onChunk)
		if runErr != nil {
			return fail(runErr)
		}
		replyMD, providerMode = domain.RedactSensitiveText(out), "headless_cli"

	case domain.AgentKindACPRemote:
		engID := remote.EngineID(strings.TrimSpace(ag.EngineID))
		if vErr := remote.ValidateRemoteEngine(engID); vErr != nil {
			return fail(vErr)
		}
		if m.remoteHub == nil {
			rErr := domain.NewError(domain.ErrDaemonRequired, "remote ACP hub unavailable")
			return fail(rErr)
		}
		res, runErr := m.remoteHub.ExecuteTurn(
			ctx, ag.RemoteNodeID, engID, sess.ID, cliPrompt,
			time.Duration(ag.TimeoutSec)*time.Second,
			func(delta string) { onChunk(StreamChunk{Kind: "text", Content: delta}) },
		)
		if runErr != nil {
			return fail(runErr)
		}
		replyMD, providerMode = domain.RedactSensitiveText(res.Output), "acp_remote"

	default:
		return fail(errors.New("unsupported agent kind"))
	}

	if err := ctx.Err(); err != nil {
		return fail(err)
	}
	step("agent", "Invoke agent", "done")
	step("proposals", "Prepare proposals", "running")
	if len(proposals) == 0 {
		proposals = buildSafeProposals(sess.Locale, assets, proj)
	}
	if toolCalls == nil {
		toolCalls = []domain.AgentToolCall{}
	}
	elapsedMS := time.Since(started).Milliseconds()
	runID := ""
	if (len(proposals) > 0 || len(toolCalls) > 0) && !m.store.ReadOnly() {
		runID = "run_" + store.NewULID()
		_ = m.store.SaveRun(ctx, domain.AgentRun{
			ID:               runID,
			AgentID:          ag.Slug,
			ContextKind:      "agent_session",
			ContextRef:       sess.ID,
			Prompt:           promptText,
			Mode:             providerMode,
			Status:           "ok",
			ResponseMarkdown: replyMD,
			ToolCalls:        toolCalls,
			Proposals:        proposals,
			DurationMS:       elapsedMS,
			CreatedAt:        started.UTC(),
			CompletedAt:      time.Now().UTC(),
		})
	}
	if len(proposals) > 0 {
		m.publish(ctx, domain.EventAgentChunk, map[string]any{"session_id": sess.ID, "turn_id": turnID, "kind": "proposal", "proposals": proposals, "run_id": runID})
	}
	step("proposals", "Prepare proposals", "done")
	msg, saveErr := m.store.AppendAgentMessage(ctx, domain.AgentMessage{
		SessionID:       sess.ID,
		Role:            "assistant",
		ContentMarkdown: replyMD,
		Status:          "done",
		DurationMS:      elapsedMS,
		ProviderMode:    providerMode,
		Proposals:       proposals,
		ToolCalls:       toolCalls,
		RunID:           runID,
	})
	if saveErr != nil {
		return fail(saveErr)
	}
	msg.ToolCalls = toolCalls
	sess.Status = "completed"
	_ = m.store.UpdateAgentSession(ctx, sess)
	m.publish(ctx, domain.EventAgentStatus, map[string]any{
		"session_id": sess.ID, "agent_id": ag.ID, "agent_slug": ag.Slug, "status": "completed",
		"message_id": msg.ID, "provider_mode": providerMode, "duration_ms": msg.DurationMS,
	})
	return msg, nil
}

func (m *Manager) finishFailedTurn(ctx context.Context, sess domain.AgentSession, ag domain.ACPAgent, started time.Time, err error, partial ...string) domain.AgentMessage {
	status := "failed"
	if errors.Is(err, context.Canceled) {
		status = "cancelled"
	}
	safeErr := domain.RedactSensitiveText(err.Error())
	content := fmt.Sprintf("Agent execution %s: %s", status, safeErr)
	if len(partial) > 0 && partial[0] != "" {
		content = domain.RedactSensitiveText(partial[0])
	}
	msg, _ := m.store.AppendAgentMessage(context.Background(), domain.AgentMessage{
		SessionID:       sess.ID,
		Role:            "assistant",
		ContentMarkdown: content,
		Status:          status,
		DurationMS:      time.Since(started).Milliseconds(),
		ProviderMode:    string(ag.Kind),
	})
	sess.Status = status
	_ = m.store.UpdateAgentSession(context.Background(), sess)
	m.publish(context.Background(), domain.EventAgentStatus, map[string]any{
		"session_id": sess.ID, "agent_id": ag.ID, "agent_slug": ag.Slug, "status": status, "error": safeErr,
	})
	return msg
}

// CompleteWithAgent executes a single bounded prompt against a specified ACP/Headless/BYOK agent.
func (m *Manager) CompleteWithAgent(ctx context.Context, agentIDOrSlug, systemPrompt, userPrompt string) (string, string, error) {
	if m.store == nil {
		return "", "", domain.NewError(domain.ErrDaemonRequired, "store unavailable")
	}
	ag, err := m.store.GetACPAgent(ctx, agentIDOrSlug)
	if err != nil {
		return "", "", err
	}
	if !ag.Enabled {
		return "", "", domain.NewError(domain.ErrInvalidArgument, "agent is disabled")
	}
	release, err := m.acquireSlot(ctx, ag)
	if err != nil {
		return "", "", err
	}
	defer release()

	combined := userPrompt
	if strings.TrimSpace(systemPrompt) != "" {
		combined = systemPrompt + "\n\n" + userPrompt
	}
	switch ag.Kind {
	case domain.AgentKindBYOK:
		if out, ok := m.tryCompleteBYOK(ctx, systemPrompt, userPrompt); ok {
			return out, "live_llm", nil
		}
		return "", "offline_fallback", nil
	case domain.AgentKindACPStdio:
		wd, err := ValidateWorkdir(ag.Workdir, ag.AllowedDirs, m.dataDir)
		if err != nil {
			return "", "", err
		}
		out, err := RunACPPrompt(ctx, StdioConfig{
			Command: ag.Command, Args: ag.Args, Workdir: wd,
			Env: BuildSanitizedEnv(ag.EnvAllowlist), Timeout: time.Duration(ag.TimeoutSec) * time.Second,
		}, combined, nil)
		return domain.RedactSensitiveText(out), "acp_stdio", err
	case domain.AgentKindHeadlessCLI:
		wd, err := ValidateWorkdir(ag.Workdir, ag.AllowedDirs, m.dataDir)
		if err != nil {
			return "", "", err
		}
		out, err := RunHeadlessCLI(ctx, HeadlessConfig{
			Command: ag.Command, Args: ag.Args, Workdir: wd,
			Env: BuildSanitizedEnv(ag.EnvAllowlist), Timeout: time.Duration(ag.TimeoutSec) * time.Second,
		}, combined, nil)
		return domain.RedactSensitiveText(out), "headless_cli", err
	case domain.AgentKindACPRemote:
		engID := remote.EngineID(strings.TrimSpace(ag.EngineID))
		if vErr := remote.ValidateRemoteEngine(engID); vErr != nil {
			return "", "", vErr
		}
		if m.remoteHub == nil {
			return "", "", domain.NewError(domain.ErrDaemonRequired, "remote ACP hub unavailable")
		}
		res, runErr := m.remoteHub.ExecuteTurn(
			ctx, ag.RemoteNodeID, engID, "complete_"+store.NewULID(), combined,
			time.Duration(ag.TimeoutSec)*time.Second, nil,
		)
		if runErr != nil {
			return "", "acp_remote", runErr
		}
		return domain.RedactSensitiveText(res.Output), "acp_remote", nil
	default:
		return "", "", domain.NewError(domain.ErrInvalidArgument, "unsupported agent kind")
	}
}

func (m *Manager) runBYOK(ctx context.Context, ag domain.ACPAgent, locale, userPrompt, fullPrompt string, history []chatTurn, assets []domain.Asset, proj *domain.CreatorProject, wctx *apitypes.WorkspaceContextDTO, onChunk func(StreamChunk)) (string, string, []domain.AgentProposal, []domain.AgentToolCall) {
	isZH := isChineseLocale(locale)
	sys := "You are Weft's built-in creative workbench assistant with direct access to native Weft tools (Vault, Unified Search, Topics, Projects/Docs, Prototype Studio observe/edit/autofix/diff/restore/from_project, Spatial Canvas, Tasks, Playbook, Undo History). Observe before editing, use surgical patches, verify results after modifying prototypes or layouts, and self-correct if a tool returns an error. Be concise, concrete, and structured. Never invent file paths. Reply in English. Write Markdown directly, never wrap the whole reply in a Markdown code block. Use weft-svg fenced blocks for inline SVG diagrams, weft-ui fenced JSON with kind metrics, callout, steps, or bars for structured cards, $...$ or $$...$$ for KaTeX math, and @[title](weft://asset/<id>) when citing vault assets."
	if isZH {
		sys = "你是 Weft 创作工作台的内置助手，拥有直接调用 Weft 原生工具（素材库、跨实体全局搜索、话题与研究、项目文档、原型工作台实时观察/补丁/自动修复/版本对比与恢复/从文档生成原型、空间画布、任务、Playbook 与撤销历史）的能力。修改前先观察现状，优先使用局部补丁，修改原型或画布后复验结果并在报错时自主修正。回答保持克制、具体、结构清晰，不编造文件路径，使用自然中文直接书写 Markdown。行内 SVG 使用 weft-svg 围栏块，结构化卡片使用 weft-ui 围栏 JSON，引用 Vault 素材使用 @[标题](weft://asset/<id>)。"
	}
	proposals := buildSafeProposals(locale, assets, proj)
	visionImgs := loadVisionImages(m.dataDir, assets)
	approvalMode := ApprovalModeDirect
	if ag.SandboxMode == domain.SandboxConfirmAll {
		approvalMode = ApprovalModeReview
	}
	if m.tools != nil {
		if reply, used, gatedProps, toolCalls, err := m.runBYOKToolLoop(ctx, approvalMode, sys, fullPrompt, history, visionImgs, onChunk); used {
			if len(gatedProps) > 0 {
				proposals = append(gatedProps, proposals...)
			}
			if err == nil {
				return domain.RedactSensitiveText(reply), "live_llm_tools", proposals, toolCalls
			}
			if reply != "" && ctx.Err() == nil {
				return reply, "stream_error", nil, toolCalls
			}
		}
	}
	if reply, used, err := m.streamProvider(ctx, sys, fullPrompt, history, onChunk); used {
		if err == nil {
			return domain.RedactSensitiveText(reply), "live_llm", proposals, nil
		}
		if reply != "" && ctx.Err() == nil {
			return reply, "stream_error", nil, nil
		}
	}
	if m.tools != nil {
		reply, nativeProps, toolCalls := m.runNativeToolOrchestrator(ctx, locale, userPrompt, assets, proj, wctx, onChunk)
		if len(nativeProps) > 0 {
			proposals = append(nativeProps, proposals...)
		}
		onChunk(StreamChunk{Kind: "text", Content: reply})
		return reply, "native_tools", proposals, toolCalls
	}
	reply := synthesizeOfflineAgentReply(locale, userPrompt, assets, proj)
	onChunk(StreamChunk{Kind: "text", Content: reply})
	return reply, "offline_fallback", proposals, nil
}

func (m *Manager) tryCompleteBYOK(ctx context.Context, system, prompt string) (string, bool) {
	if m.store == nil || m.creds == nil {
		return "", false
	}
	providers, err := m.store.Providers(ctx)
	if err != nil {
		return "", false
	}
	sort.SliceStable(providers, func(i, j int) bool { return providers[i].IsDefault && !providers[j].IsDefault })
	for _, p := range providers {
		key, err := m.creds.GetToken(p.CredentialRef)
		if err != nil {
			continue
		}
		if key == "" && p.Kind != "openai_compatible" {
			continue
		}
		if reply, err := (agent.Runner{Client: m.httpClient}).Complete(ctx, p.AgentProvider, key, "", system, prompt); err == nil && reply != "" {
			return reply, true
		}
	}
	return "", false
}

func (m *Manager) gatherContext(ctx context.Context, sess domain.AgentSession) ([]domain.Asset, *domain.CreatorProject) {
	var assets []domain.Asset
	if m.index != nil {
		if len(sess.AssetIDs) > 0 {
			for _, id := range sess.AssetIDs {
				if a, ok := m.index.GetAsset(id); ok {
					assets = append(assets, a)
				}
			}
		} else if strings.TrimSpace(sess.Query) != "" {
			assets = m.index.Search(index.SearchRequest{Query: sess.Query, Limit: 8, IncludeUserPrivate: true}).Items
		}
	}
	var proj *domain.CreatorProject
	if strings.TrimSpace(sess.ProjectID) != "" && m.store != nil {
		if p, err := m.store.GetProject(ctx, sess.ProjectID); err == nil {
			proj = &p
		}
	}
	return assets, proj
}

func buildAgentContextPrompt(prompt, locale string, assets []domain.Asset, proj *domain.CreatorProject) string {
	var b strings.Builder
	b.WriteString(prompt)
	if proj != nil {
		b.WriteString(fmt.Sprintf("\n\nActive Project: %s (stage=%s, assets=%d)\nSummary: %s", proj.Title, proj.Stage, len(proj.Assets), proj.Summary))
	}
	if len(assets) > 0 {
		b.WriteString(fmt.Sprintf("\n\nReferenced Assets (%d):\n", len(assets)))
		for _, a := range assets {
			b.WriteString(fmt.Sprintf("- [%s] %s (stage=%s): %s\n", a.ID, a.Title, a.Stage, cleanAssetSummaryForAgent(a, locale)))
		}
	}
	if isChineseLocale(locale) {
		b.WriteString("\n\nPlease respond in natural Simplified Chinese.")
	}
	return b.String()
}

func localizeProjectStageZH(stage domain.ProjectStage) string {
	switch stage {
	case domain.ProjectIdea:
		return "构想"
	case domain.ProjectBuilding:
		return "落地实现"
	case domain.ProjectRealized:
		return "已落地"
	case domain.ProjectMonetized:
		return "已变现"
	default:
		return string(stage)
	}
}

func synthesizeOfflineAgentReply(locale, prompt string, assets []domain.Asset, proj *domain.CreatorProject) string {
	var b strings.Builder
	if isChineseLocale(locale) {
		b.WriteString("### 工作台整理建议（本地离线模式）\n\n")
		b.WriteString(fmt.Sprintf("已接收指令：%s\n\n", prompt))
		if proj != nil {
			b.WriteString(fmt.Sprintf("- **关联项目**：%s（当前阶段：%s，关联素材 %d 项）\n", proj.Title, localizeProjectStageZH(proj.Stage), len(proj.Assets)))
		}
		if len(assets) > 0 {
			b.WriteString(fmt.Sprintf("- **参考素材**（共 %d 项）：\n", len(assets)))
			for _, a := range assets {
				b.WriteString(fmt.Sprintf("  - @[%s](weft://asset/%s) · %s\n", assetLinkTitle(a.Title), a.ID, cleanAssetSummaryForAgent(a, locale)))
			}
		} else {
			b.WriteString("- 当前未附带具体素材，可在输入框中使用 `@` 引用素材或筛选查询后再提问。\n")
		}
		b.WriteString("\n> 如需实时大模型推理，请在「AI 与 MCP → 模型接入」配置 API 密钥，或在「Agent 管理」启用本机 ACP / 无头 CLI。\n")
		return b.String()
	}
	b.WriteString("### Workbench Assistant (Offline Fallback)\n\n")
	b.WriteString(fmt.Sprintf("Prompt: %s\n\n", prompt))
	if proj != nil {
		b.WriteString(fmt.Sprintf("- **Project**: %s (stage: `%s`, %d linked assets)\n", proj.Title, proj.Stage, len(proj.Assets)))
	}
	if len(assets) > 0 {
		b.WriteString(fmt.Sprintf("- **Context Assets** (%d):\n", len(assets)))
		for _, a := range assets {
			b.WriteString(fmt.Sprintf("  - @[%s](weft://asset/%s) · %s\n", assetLinkTitle(a.Title), a.ID, cleanAssetSummaryForAgent(a, locale)))
		}
	} else {
		b.WriteString("- No assets attached yet. Reference items with `@` or a filter query to generate concrete Diff proposals.\n")
	}
	b.WriteString("\n> Configure a BYOK provider or enable a local ACP / Headless CLI agent for live model responses.\n")
	return b.String()
}

func buildSafeProposals(locale string, assets []domain.Asset, _ *domain.CreatorProject) []domain.AgentProposal {
	var untagged []string
	var suggestedTag string
	for _, a := range assets {
		if len(a.Tags) == 0 {
			untagged = append(untagged, a.ID)
			if suggestedTag == "" {
				sugs := capture.SuggestTagsLocal(a.Title, a.Note+" "+a.Excerpt, a.Language, a.SourceURL, a.Blob)
				if len(sugs) > 0 {
					suggestedTag = sugs[0]
				}
			}
		}
	}
	if len(untagged) == 0 {
		return []domain.AgentProposal{}
	}
	if suggestedTag == "" {
		suggestedTag = "curated"
	}
	title := fmt.Sprintf("Tag %d untagged assets with #%s", len(untagged), suggestedTag)
	summary := fmt.Sprintf("Propose adding #%s (Approve-Before-Apply, undoable)", suggestedTag)
	before := "(untagged)"
	if isChineseLocale(locale) {
		title = fmt.Sprintf("为 %d 项待打标素材添加 #%s", len(untagged), suggestedTag)
		summary = fmt.Sprintf("确认后应用 #%s 标签，支持 ⌘Z 撤销", suggestedTag)
		before = "（未打标）"
	}
	return []domain.AgentProposal{{
		ID:           "prop_" + store.NewULID(),
		Kind:         "tag_batch",
		Title:        title,
		Summary:      summary,
		TargetRef:    fmt.Sprintf("%d assets", len(untagged)),
		BeforeText:   before,
		AfterText:    "#" + suggestedTag,
		PatchPayload: map[string]any{"asset_ids": untagged, "add_tags": []string{suggestedTag}},
	}}
}

func (m *Manager) publish(ctx context.Context, evType domain.EventType, payload any) {
	if m.hub != nil {
		_, _ = m.hub.Publish(ctx, evType, payload)
	}
}

func isChineseLocale(loc string) bool {
	l := strings.ToLower(strings.TrimSpace(loc))
	return strings.HasPrefix(l, "zh")
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}

func truncateRunes(s string, maxLen int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= maxLen {
		return string(r)
	}
	return string(r[:maxLen]) + "…"
}
