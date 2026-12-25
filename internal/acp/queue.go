package acp

import (
	"context"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (m *Manager) Queue(ctx context.Context, sessionID string) ([]apitypes.AgentQueueItemDTO, bool, error) {
	if m.store == nil {
		return nil, false, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
	}
	rows, err := m.store.ListAgentQueue(ctx, sessionID)
	if err != nil {
		return nil, false, err
	}
	m.cancelMu.Lock()
	live := append([]queuedTurn(nil), m.queues[sessionID]...)
	busy := m.cancels[sessionID] != nil
	m.cancelMu.Unlock()
	items := make([]apitypes.AgentQueueItemDTO, 0, max(len(rows), len(live)))
	if len(live) > 0 {
		for _, t := range live {
			items = append(items, apitypes.AgentQueueItemDTO{TurnID: t.id, Prompt: t.req.Prompt, AssetIDs: t.req.AssetIDs})
		}
	} else {
		for _, row := range rows {
			items = append(items, apitypes.AgentQueueItemDTO{TurnID: row.TurnID, Prompt: row.Request.Prompt, AssetIDs: row.Request.AssetIDs, CreatedAt: row.CreatedAt})
		}
	}
	return items, !busy && len(items) > 0, nil
}

func (m *Manager) UpdateQueued(ctx context.Context, sessionID, turnID, prompt string) error {
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	for i := range m.queues[sessionID] {
		if m.queues[sessionID][i].id == turnID {
			m.queues[sessionID][i].req.Prompt = strings.TrimSpace(prompt)
			return m.store.UpdateAgentQueuePrompt(ctx, turnID, prompt)
		}
	}
	return m.store.UpdateAgentQueuePrompt(ctx, turnID, prompt)
}

func (m *Manager) RemoveQueued(ctx context.Context, sessionID, turnID string) error {
	m.cancelMu.Lock()
	for i, t := range m.queues[sessionID] {
		if t.id == turnID {
			m.queues[sessionID] = append(m.queues[sessionID][:i], m.queues[sessionID][i+1:]...)
			m.cancelMu.Unlock()
			_ = m.store.RemoveAgentQueue(ctx, turnID)
			if t.done != nil {
				go t.done(domain.AgentMessage{SessionID: sessionID, RunID: t.runID, Status: "cancelled"})
			}
			return nil
		}
	}
	m.cancelMu.Unlock()
	return m.store.RemoveAgentQueue(ctx, turnID)
}

func (m *Manager) DropQueued(ctx context.Context, sessionID string) error {
	m.cancelMu.Lock()
	dropped := append([]queuedTurn(nil), m.queues[sessionID]...)
	delete(m.queues, sessionID)
	m.cancelMu.Unlock()
	for _, t := range dropped {
		if t.done != nil {
			go t.done(domain.AgentMessage{SessionID: sessionID, RunID: t.runID, Status: "cancelled"})
		}
	}
	return m.store.ClearAgentQueue(ctx, sessionID)
}
