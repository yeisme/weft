package acp

import (
	"context"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// maxTitle is how long a name given to a conversation may be.
const maxTitle = 120

// RenameSession gives a conversation a name. Without one it is only read.
func (m *Manager) RenameSession(ctx context.Context, sessionID string, title *string) (domain.AgentSession, error) {
	m.cancelMu.Lock() // a turn that starts writes the whole session, so the two must not overlap
	defer m.cancelMu.Unlock()
	sess, err := m.store.GetAgentSession(ctx, sessionID)
	if err != nil || title == nil {
		return sess, err
	}
	name := strings.Join(strings.Fields(*title), " ")
	if name == "" {
		return sess, domain.NewError(domain.ErrInvalidArgument, inLocale(sess.Locale, "名称不能是空的。", "The name cannot be empty."))
	}
	sess.Title = truncateRunes(name, maxTitle)
	return sess, m.store.RenameAgentSession(ctx, sessionID, sess.Title)
}

// Rewind removes a message and everything after it from a conversation in which nothing runs, so that it can
// be changed or asked again. It returns what is left and what was removed.
func (m *Manager) Rewind(ctx context.Context, sessionID, messageID string) (domain.AgentSession, []domain.AgentMessage, error) {
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	sess, err := m.store.GetAgentSession(ctx, sessionID)
	if err != nil {
		return sess, nil, err
	}
	researching, err := m.store.OpenResearch(ctx, sessionID)
	if err != nil {
		return sess, nil, err
	}
	if m.cancels[sessionID] != nil || researching {
		return sess, nil, domain.NewError(domain.ErrRepoBusy, inLocale(sess.Locale, "这个对话还在进行中，停下来后才能回到之前的消息。", "This conversation is still working. Stop it before going back to an earlier message."))
	}
	if !slices.ContainsFunc(sess.Messages, func(msg domain.AgentMessage) bool { return msg.ID == messageID }) {
		return sess, nil, domain.NewError(domain.ErrNotFound, inLocale(sess.Locale, "这个对话里没有这条消息。", "This message is not in the conversation."))
	}
	removed, err := m.store.RewindAgentSession(ctx, sessionID, messageID)
	if err != nil {
		return sess, nil, err
	}
	m.forgetRun(sessionID)
	sess, err = m.store.GetAgentSession(ctx, sessionID)
	return sess, removed, err
}

// DeleteSession stops what runs in a conversation, waits until it has ended, so that nothing writes into a
// conversation that is gone, and removes the conversation.
func (m *Manager) DeleteSession(ctx context.Context, sessionID string) error {
	for {
		ended, tell, err := m.deleteIfIdle(ctx, sessionID)
		for _, f := range tell {
			f()
		}
		if ended == nil {
			return err
		}
		select {
		case <-ended:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

// deleteIfIdle removes the conversation when nothing runs in it. Otherwise it stops the turn and returns the
// channel that is closed when it has ended.
func (m *Manager) deleteIfIdle(ctx context.Context, sessionID string) (ended chan struct{}, tell []func(), err error) {
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	sess, err := m.store.GetAgentSession(ctx, sessionID)
	if err != nil {
		return nil, nil, err
	}
	if tell, err = m.dropQueued(ctx, sessionID); err != nil {
		return nil, tell, err
	}
	if m.cancels[sessionID] != nil {
		if _, _, err := m.stopLocked(ctx, sess); err != nil {
			return nil, tell, err
		}
		return m.ended[sessionID], tell, nil
	}
	if err := m.store.DeleteAgentSession(ctx, sessionID); err != nil {
		return nil, tell, err
	}
	m.forgetRun(sessionID)
	return nil, tell, nil
}
