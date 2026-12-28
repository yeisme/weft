package acp

import (
	"context"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// The messages that wait are rows in the store, in the order they run. Everything here holds cancelMu while
// it reads or changes them, as the hand-over from one turn to the next does, so a message cannot be changed
// or removed while it is being started.

// Queue lists the messages that wait in a conversation. Paused means that nothing is about to run them: they
// are left over from before a restart, or nothing works in the conversation.
func (m *Manager) Queue(ctx context.Context, sessionID string) (apitypes.AgentQueueResponse, error) {
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	if _, err := m.store.GetAgentSession(ctx, sessionID); err != nil {
		return apitypes.AgentQueueResponse{}, err
	}
	return m.queueLocked(ctx, sessionID)
}

func (m *Manager) queueLocked(ctx context.Context, sessionID string) (apitypes.AgentQueueResponse, error) {
	rows, err := m.store.Queue(ctx, sessionID)
	if err != nil {
		return apitypes.AgentQueueResponse{}, err
	}
	items := make([]apitypes.AgentQueueItemDTO, 0, len(rows))
	for _, row := range rows {
		assets := row.Request.AssetIDs
		if assets == nil {
			assets = []string{}
		}
		items = append(items, apitypes.AgentQueueItemDTO{TurnID: row.TurnID, Prompt: queuedText(row.Request), AssetIDs: assets, CreatedAt: row.CreatedAt})
	}
	paused := len(rows) > 0 && (m.cancels[sessionID] == nil || !slices.ContainsFunc(rows, m.live))
	return apitypes.AgentQueueResponse{Items: items, Paused: paused}, nil
}

func (m *Manager) queuedCount(ctx context.Context, sessionID string) int {
	rows, err := m.store.Queue(ctx, sessionID)
	if err != nil {
		return 0
	}
	return len(rows)
}

// UpdateQueued changes the words of a waiting message.
func (m *Manager) UpdateQueued(ctx context.Context, sessionID, turnID, prompt string) (apitypes.AgentQueueResponse, error) {
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	sess, row, err := m.waitingRow(ctx, sessionID, turnID)
	if err != nil {
		return apitypes.AgentQueueResponse{}, err
	}
	req := row.Request
	req.Prompt = strings.TrimSpace(prompt)
	if req.Prompt == "" {
		return apitypes.AgentQueueResponse{}, domain.NewError(domain.ErrInvalidArgument, inLocale(sess.Locale, "消息不能是空的。", "The message cannot be empty."))
	}
	if !strings.HasPrefix(req.Prompt, "/"+req.SkillSlug) {
		req.SkillSlug = "" // taking the command out of the text takes the skill out of the message
	}
	if err := m.store.SetQueuedRequest(ctx, turnID, req); err != nil {
		return apitypes.AgentQueueResponse{}, err
	}
	return m.queueLocked(ctx, sessionID)
}

// RemoveQueued takes a waiting message out of the queue. It will not run.
func (m *Manager) RemoveQueued(ctx context.Context, sessionID, turnID string) (apitypes.AgentQueueResponse, error) {
	tell := func() {}
	defer func() { tell() }() // after the lock is released
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	_, row, err := m.waitingRow(ctx, sessionID, turnID)
	if err != nil {
		return apitypes.AgentQueueResponse{}, err
	}
	if err := m.store.Dequeue(ctx, row); err != nil {
		return apitypes.AgentQueueResponse{}, err
	}
	tell = m.forget(row)
	m.announceRemoved(ctx, row)
	return m.queueLocked(ctx, sessionID)
}

// announceRemoved tells a working conversation that a message will not run. cancelMu is held.
func (m *Manager) announceRemoved(ctx context.Context, row store.AgentQueueRow) {
	if m.cancels[row.SessionID] == nil {
		return
	}
	m.publish(ctx, domain.EventAgentStatus, map[string]any{"session_id": row.SessionID, "status": "running", "queued_count": m.queuedCount(ctx, row.SessionID)})
}

// Dropped says whether a waiting message was removed before it could start.
func (m *Manager) Dropped(ctx context.Context, sessionID, turnID string) bool {
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	_, _, err := m.waitingRow(ctx, sessionID, turnID)
	api, ok := domain.AsAPIError(err)
	return ok && api.Code == domain.ErrNotFound
}

// waitingRow finds a message that still waits, or says why it cannot be changed. cancelMu is held.
func (m *Manager) waitingRow(ctx context.Context, sessionID, turnID string) (domain.AgentSession, store.AgentQueueRow, error) {
	sess, err := m.store.GetAgentSession(ctx, sessionID)
	if err != nil {
		return sess, store.AgentQueueRow{}, err
	}
	rows, err := m.store.Queue(ctx, sessionID)
	if err != nil {
		return sess, store.AgentQueueRow{}, err
	}
	if i := slices.IndexFunc(rows, func(r store.AgentQueueRow) bool { return r.TurnID == turnID }); i >= 0 {
		return sess, rows[i], nil
	}
	started, err := m.store.TurnExists(ctx, sessionID, turnID)
	if err != nil {
		return sess, store.AgentQueueRow{}, err
	}
	if started {
		return sess, store.AgentQueueRow{}, domain.NewError(domain.ErrRepoBusy, inLocale(sess.Locale, "这条消息已经开始执行了。", "This message has already started."))
	}
	return sess, store.AgentQueueRow{}, domain.NewError(domain.ErrNotFound, inLocale(sess.Locale, "这条消息不在等待中。", "This message is not waiting."))
}

// DropQueued removes every waiting message of a conversation.
func (m *Manager) DropQueued(ctx context.Context, sessionID string) error {
	m.cancelMu.Lock()
	tell, err := m.dropQueued(ctx, sessionID)
	m.cancelMu.Unlock()
	for _, f := range tell {
		f()
	}
	return err
}

// dropQueued removes every waiting message and returns the calls that tell their owners. cancelMu is held.
func (m *Manager) dropQueued(ctx context.Context, sessionID string) (tell []func(), err error) {
	rows, err := m.store.Queue(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		if err := m.store.Dequeue(ctx, row); err != nil {
			return tell, err
		}
		tell = append(tell, m.forget(row))
		m.announceRemoved(ctx, row)
	}
	return tell, nil
}

// forget drops what is held about a removed message and returns the call that tells its owner that it was
// cancelled.
func (m *Manager) forget(row store.AgentQueueRow) func() {
	done := m.waiting[row.TurnID].done
	delete(m.waiting, row.TurnID)
	if done == nil {
		done = m.taskDone(row.SessionID, row.RunID)
	}
	return func() {
		done(domain.AgentMessage{SessionID: row.SessionID, RunID: row.RunID, Status: "cancelled"})
	}
}

// taskDone stands in for the callback of a message that waited over a restart: a task still learns how the
// turn it asked for ended.
func (m *Manager) taskDone(sessionID, runID string) func(domain.AgentMessage) {
	return func(msg domain.AgentMessage) {
		status := "failed"
		switch msg.Status {
		case "done":
			status = "completed"
		case "cancelled":
			status = "cancelled"
		}
		ctx := context.Background()
		task, ok, err := m.store.FinishTaskRun(ctx, sessionID, runID, status)
		if err == nil && ok {
			m.publish(ctx, domain.EventCreatorTask, map[string]any{"op": "agent_ran", "id": task.ID, "status": string(task.Status), "session_id": sessionID})
		}
	}
}

// Resume lets the messages left over from before a restart run again, starting with the first when nothing
// else is running.
func (m *Manager) Resume(ctx context.Context, sessionID string) (apitypes.AgentQueueResponse, error) {
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	if m.closed {
		return apitypes.AgentQueueResponse{}, domain.NewError(domain.ErrDaemonRequired, "agent manager is closing")
	}
	if _, err := m.store.GetAgentSession(ctx, sessionID); err != nil {
		return apitypes.AgentQueueResponse{}, err
	}
	rows, err := m.store.Queue(ctx, sessionID)
	if err != nil {
		return apitypes.AgentQueueResponse{}, err
	}
	for _, row := range rows {
		if !m.live(row) {
			m.waiting[row.TurnID] = waitingTurn{}
		}
	}
	if m.cancels[sessionID] == nil && len(rows) > 0 {
		m.beginChain(sessionID)
		m.advance(sessionID)
	}
	return m.queueLocked(ctx, sessionID)
}
