package acp

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	PhaseIdle         = "idle"
	PhaseContext      = "context"
	PhaseThinking     = "thinking"
	PhaseTools        = "tools"
	PhaseSynthesizing = "synthesizing"
	PhaseDone         = "done"
	PhaseError        = "error"
	PhaseCancelled    = "cancelled"
)

type activeRunState struct {
	SessionID     string
	RunID         string
	TurnID        string
	Goal          string
	LastPrompt    string
	AgentID       string
	AgentSlug     string
	AgentName     string
	Phase         string
	Status        string
	Active        bool
	StartedAt     time.Time
	UpdatedAt     time.Time
	FinishedAt    *time.Time
	Steps         []apitypes.AgentRunStepDTO
	Artifacts     []apitypes.AgentRunArtifactDTO
	Error         string
	CancelEmitted bool
}

func (s *activeRunState) clone() activeRunState {
	cp := *s
	if s.FinishedAt != nil {
		t := *s.FinishedAt
		cp.FinishedAt = &t
	}
	cp.Steps = make([]apitypes.AgentRunStepDTO, len(s.Steps))
	copy(cp.Steps, s.Steps)
	cp.Artifacts = make([]apitypes.AgentRunArtifactDTO, len(s.Artifacts))
	copy(cp.Artifacts, s.Artifacts)
	return cp
}

func (s activeRunState) toDTO(queuedCount int) apitypes.AgentSessionStatusResponse {
	resp := apitypes.AgentSessionStatusResponse{
		SessionID:   s.SessionID,
		RunID:       s.RunID,
		Active:      s.Active,
		Goal:        s.Goal,
		LastPrompt:  s.LastPrompt,
		AgentID:     s.AgentID,
		AgentSlug:   s.AgentSlug,
		AgentName:   s.AgentName,
		Phase:       s.Phase,
		Status:      s.Status,
		Steps:       s.Steps,
		Artifacts:   s.Artifacts,
		QueuedCount: queuedCount,
		Error:       s.Error,
	}
	if resp.Steps == nil {
		resp.Steps = []apitypes.AgentRunStepDTO{}
	}
	if resp.Artifacts == nil {
		resp.Artifacts = []apitypes.AgentRunArtifactDTO{}
	}
	if !s.StartedAt.IsZero() {
		resp.StartedAt = s.StartedAt.UTC().Format(time.RFC3339Nano)
		if s.FinishedAt != nil {
			resp.DurationMS = max(0, s.FinishedAt.Sub(s.StartedAt).Milliseconds())
		} else if s.Active {
			resp.DurationMS = max(0, time.Since(s.StartedAt).Milliseconds())
		}
	}
	if !s.UpdatedAt.IsZero() {
		resp.UpdatedAt = s.UpdatedAt.UTC().Format(time.RFC3339Nano)
	}
	if s.FinishedAt != nil {
		resp.FinishedAt = s.FinishedAt.UTC().Format(time.RFC3339Nano)
	}
	return resp
}

func (m *Manager) startRunState(sess domain.AgentSession, ag domain.ACPAgent, promptText, runID, turnID string) activeRunState {
	now := time.Now().UTC()
	goal := truncateRunes(strings.TrimSpace(promptText), 140)
	agentName := firstNonEmpty(ag.Name, ag.Slug, sess.AgentSlug)
	st := &activeRunState{
		SessionID:  sess.ID,
		RunID:      runID,
		TurnID:     turnID,
		Goal:       goal,
		LastPrompt: strings.TrimSpace(promptText),
		AgentID:    firstNonEmpty(ag.ID, sess.AgentID),
		AgentSlug:  firstNonEmpty(ag.Slug, sess.AgentSlug),
		AgentName:  agentName,
		Phase:      PhaseContext,
		Status:     "running",
		Active:     true,
		StartedAt:  now,
		UpdatedAt:  now,
		Steps:      []apitypes.AgentRunStepDTO{},
		Artifacts:  []apitypes.AgentRunArtifactDTO{},
	}
	m.runMu.Lock()
	m.runs[sess.ID] = st
	snap := st.clone()
	m.runMu.Unlock()
	return snap
}

func (m *Manager) setRunPhase(sessID, runID, phase string) (bool, activeRunState) {
	m.runMu.Lock()
	defer m.runMu.Unlock()
	st := m.runs[sessID]
	if st == nil || st.RunID != runID || !st.Active {
		return false, activeRunState{}
	}
	changed := st.Phase != phase
	st.Phase = phase
	st.UpdatedAt = time.Now().UTC()
	return changed, st.clone()
}

func (m *Manager) currentRunPhase(sessID, runID string) string {
	m.runMu.RLock()
	defer m.runMu.RUnlock()
	st := m.runs[sessID]
	if st == nil || st.RunID != runID {
		return PhaseContext
	}
	return st.Phase
}

// runStepLabel returns the label a step already has, so a later report without a title keeps it.
func (m *Manager) runStepLabel(sessID, runID, stepID string) string {
	m.runMu.RLock()
	defer m.runMu.RUnlock()
	if st := m.runs[sessID]; st != nil && st.RunID == runID {
		for _, step := range st.Steps {
			if step.ID == stepID {
				return step.Label
			}
		}
	}
	return ""
}

func (m *Manager) upsertRunStep(sessID, runID string, step apitypes.AgentRunStepDTO) {
	if strings.TrimSpace(step.ID) == "" {
		return
	}
	m.runMu.Lock()
	defer m.runMu.Unlock()
	st := m.runs[sessID]
	if st == nil || st.RunID != runID {
		return
	}
	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339Nano)
	st.UpdatedAt = now
	for i := range st.Steps {
		if st.Steps[i].ID == step.ID {
			prev := st.Steps[i]
			if step.Kind == "" {
				step.Kind = prev.Kind
			}
			if step.Label == "" {
				step.Label = prev.Label
			}
			if step.Tool == "" {
				step.Tool = prev.Tool
			}
			if step.ArgsSummary == "" {
				step.ArgsSummary = prev.ArgsSummary
			}
			if step.ResultPreview == "" {
				step.ResultPreview = prev.ResultPreview
			}
			step.StartedAt = firstNonEmpty(prev.StartedAt, step.StartedAt) // a repeated report does not restart it
			if step.Status != "running" && step.FinishedAt == "" {
				step.FinishedAt = nowStr
			}
			st.Steps[i] = step
			return
		}
	}
	if step.StartedAt == "" {
		step.StartedAt = nowStr
	}
	if step.Status != "running" && step.FinishedAt == "" {
		step.FinishedAt = nowStr
	}
	st.Steps = append(st.Steps, step)
}

func (m *Manager) addRunArtifacts(sessID, runID string, artifacts []apitypes.AgentRunArtifactDTO) {
	if len(artifacts) == 0 {
		return
	}
	m.runMu.Lock()
	defer m.runMu.Unlock()
	st := m.runs[sessID]
	if st == nil || st.RunID != runID {
		return
	}
	st.UpdatedAt = time.Now().UTC()
	for _, incoming := range artifacts {
		if incoming.ID == "" {
			continue
		}
		replaced := false
		for i := range st.Artifacts {
			if st.Artifacts[i].Kind == incoming.Kind && st.Artifacts[i].ID == incoming.ID {
				st.Artifacts[i] = incoming
				replaced = true
				break
			}
		}
		if !replaced {
			st.Artifacts = append(st.Artifacts, incoming)
		}
	}
}

func (m *Manager) finishRunState(sessID, runID, phase, sessionStatus, errMsg string) (bool, activeRunState) {
	m.runMu.Lock()
	defer m.runMu.Unlock()
	st := m.runs[sessID]
	if st == nil || st.RunID != runID {
		return false, activeRunState{SessionID: sessID, RunID: runID, Phase: phase, Status: sessionStatus, Error: errMsg}
	}
	alreadyCancelled := st.CancelEmitted && phase == PhaseCancelled
	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339Nano)
	st.Active = false
	st.Phase = phase
	st.Status = sessionStatus
	st.UpdatedAt = now
	if st.FinishedAt == nil {
		st.FinishedAt = &now
	}
	if errMsg != "" {
		st.Error = errMsg
	}
	finalStepStatus := "ok"
	switch phase {
	case PhaseCancelled:
		finalStepStatus = "cancelled"
		st.CancelEmitted = true
	case PhaseError:
		finalStepStatus = "error"
	}
	for i := range st.Steps {
		if st.Steps[i].Status == "running" {
			st.Steps[i].Status = finalStepStatus
			if st.Steps[i].FinishedAt == "" {
				st.Steps[i].FinishedAt = nowStr
			}
		}
	}
	return alreadyCancelled, st.clone()
}

func (m *Manager) markRunCancelledNow(sessID string) (snap activeRunState, hasState bool, wasActive bool) {
	m.runMu.Lock()
	defer m.runMu.Unlock()
	st := m.runs[sessID]
	if st == nil {
		return activeRunState{}, false, false
	}
	wasActive = st.Active && !st.CancelEmitted
	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339Nano)
	if st.Active {
		st.Active = false
		st.Phase = PhaseCancelled
		st.Status = "cancelled"
		st.UpdatedAt = now
		st.FinishedAt = &now
		st.CancelEmitted = true
		for i := range st.Steps {
			if st.Steps[i].Status == "running" {
				st.Steps[i].Status = "cancelled"
				if st.Steps[i].FinishedAt == "" {
					st.Steps[i].FinishedAt = nowStr
				}
			}
		}
	}
	return st.clone(), true, wasActive
}

// GetSessionStatus returns the live in-memory run state or reconstructs the most recent
// run state from persisted session history so route switches and refreshes recover cleanly.
func (m *Manager) GetSessionStatus(ctx context.Context, sessionID string) (apitypes.AgentSessionStatusResponse, error) {
	if m.store == nil {
		return apitypes.AgentSessionStatusResponse{}, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
	}
	sess, err := m.store.GetAgentSession(ctx, sessionID)
	if err != nil {
		return apitypes.AgentSessionStatusResponse{}, err
	}

	m.cancelMu.Lock()
	queuedCount := len(m.queues[sessionID])
	hasCancel := m.cancels[sessionID] != nil
	m.cancelMu.Unlock()

	m.runMu.RLock()
	st := m.runs[sessionID]
	var snap activeRunState
	hasSnap := st != nil
	if hasSnap {
		snap = st.clone()
	}
	m.runMu.RUnlock()

	if hasSnap {
		return snap.toDTO(queuedCount), nil
	}

	// Reconstruct most recent run from persisted session history (e.g., after daemon restart).
	agentName := sess.AgentSlug
	if ag, agErr := m.store.GetACPAgent(ctx, firstNonEmpty(sess.AgentID, sess.AgentSlug, "weft-byok")); agErr == nil {
		agentName = firstNonEmpty(ag.Name, ag.Slug, agentName)
	}

	phase := PhaseIdle
	switch strings.ToLower(strings.TrimSpace(sess.Status)) {
	case "completed", "done":
		phase = PhaseDone
	case "failed", "error":
		phase = PhaseError
	case "cancelled", "canceled":
		phase = PhaseCancelled
	case "running":
		if hasCancel {
			phase = PhaseThinking
		} else {
			phase = PhaseIdle
		}
	}

	resp := apitypes.AgentSessionStatusResponse{
		SessionID:   sess.ID,
		Active:      hasCancel,
		AgentID:     sess.AgentID,
		AgentSlug:   sess.AgentSlug,
		AgentName:   agentName,
		Phase:       phase,
		Status:      firstNonEmpty(sess.Status, "idle"),
		UpdatedAt:   sess.UpdatedAt.UTC().Format(time.RFC3339Nano),
		Steps:       []apitypes.AgentRunStepDTO{},
		Artifacts:   []apitypes.AgentRunArtifactDTO{},
		QueuedCount: queuedCount,
	}

	var lastUser *domain.AgentMessage
	var lastAssistant *domain.AgentMessage
	for i := len(sess.Messages) - 1; i >= 0; i-- {
		msg := sess.Messages[i]
		if lastAssistant == nil && msg.Role == "assistant" {
			cp := msg
			lastAssistant = &cp
		}
		if lastUser == nil && msg.Role == "user" {
			cp := msg
			lastUser = &cp
		}
		if lastUser != nil && lastAssistant != nil {
			break
		}
	}
	if lastUser != nil {
		resp.LastPrompt = strings.TrimSpace(lastUser.ContentMarkdown)
		resp.Goal = truncateRunes(resp.LastPrompt, 140)
		resp.StartedAt = lastUser.CreatedAt.UTC().Format(time.RFC3339Nano)
	}
	if lastAssistant != nil {
		resp.RunID = lastAssistant.RunID
		resp.DurationMS = lastAssistant.DurationMS
		if !lastAssistant.CreatedAt.IsZero() && !hasCancel {
			resp.FinishedAt = lastAssistant.CreatedAt.UTC().Format(time.RFC3339Nano)
		}
		for i, tc := range lastAssistant.ToolCalls {
			stVal := firstNonEmpty(tc.Status, "ok")
			resp.Steps = append(resp.Steps, apitypes.AgentRunStepDTO{
				ID:            fmt.Sprintf("hist_tool_%d_%s", i, tc.Tool),
				Kind:          "tool",
				Label:         tc.Tool,
				Tool:          tc.Tool,
				ArgsSummary:   tc.ArgsSummary,
				ResultPreview: tc.ResultPreview,
				Status:        stVal,
				DurationMS:    tc.DurationMS,
			})
		}
	}
	return resp, nil
}

// CancelSessionRun cancels the real in-flight context.CancelFunc for session id and returns
// structured cancellation telemetry.
func (m *Manager) CancelSessionRun(ctx context.Context, id string) (apitypes.CancelAgentSessionResponse, domain.AgentSession, error) {
	if m.store == nil {
		return apitypes.CancelAgentSessionResponse{}, domain.AgentSession{}, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
	}
	m.cancelMu.Lock()
	sess, err := m.store.GetAgentSession(ctx, id)
	if err != nil {
		m.cancelMu.Unlock()
		return apitypes.CancelAgentSessionResponse{}, sess, err
	}
	cancel := m.cancels[id]
	queuedCount := len(m.queues[id])
	snap, hasState, wasActive := m.markRunCancelledNow(id)
	wasRunning := cancel != nil && (!hasState || wasActive)
	if cancel != nil {
		cancel()
	}
	runID := snap.RunID
	finalStatus := sess.Status
	if wasRunning {
		sess.Status = "cancelled"
		finalStatus = "cancelled"
		err = m.store.UpdateAgentSession(ctx, sess)
	}
	m.cancelMu.Unlock()

	if wasRunning && wasActive {
		dur := int64(0)
		if !snap.StartedAt.IsZero() {
			dur = time.Since(snap.StartedAt).Milliseconds()
		}
		m.publish(ctx, domain.EventAgentChunk, map[string]any{
			"session_id":  id,
			"run_id":      runID,
			"turn_id":     snap.TurnID,
			"agent_id":    snap.AgentID,
			"agent_slug":  snap.AgentSlug,
			"agent_name":  snap.AgentName,
			"goal":        snap.Goal,
			"kind":        "cancelled",
			"phase":       PhaseCancelled,
			"duration_ms": dur,
			"artifacts":   snap.Artifacts,
		})
		m.publish(ctx, domain.EventAgentStatus, map[string]any{
			"session_id":   id,
			"run_id":       runID,
			"turn_id":      snap.TurnID,
			"agent_id":     snap.AgentID,
			"agent_slug":   snap.AgentSlug,
			"agent_name":   snap.AgentName,
			"goal":         snap.Goal,
			"status":       "cancelled",
			"phase":        PhaseCancelled,
			"duration_ms":  dur,
			"artifacts":    snap.Artifacts,
			"queued_count": queuedCount,
		})
	}
	return apitypes.CancelAgentSessionResponse{
		Cancelled: wasRunning,
		SessionID: id,
		RunID:     runID,
		Status:    finalStatus,
	}, sess, err
}
