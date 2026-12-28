package acp

import (
	"context"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// BindSession makes a conversation answer with the Agent that did its research, so that the next message does not ask
// whether the history may go somewhere else.
func (m *Manager) BindSession(ctx context.Context, sessionID, agentID, providerID, model string) error {
	if m == nil || m.store == nil {
		return domain.NewError(domain.ErrDaemonRequired, "no Agent can be used")
	}
	sess, err := m.store.GetAgentSession(ctx, sessionID)
	if err != nil {
		return err
	}
	target, err := m.resolveTarget(ctx, domain.AgentSession{}, apitypes.AgentPromptRequest{AgentID: agentID, ProviderID: providerID, Model: model})
	if err != nil {
		return err
	}
	sess.AgentID, sess.AgentSlug = target.agent.ID, target.agent.Slug
	sess.ProviderID, sess.Model, sess.TargetHash = target.agent.ProviderID, target.agent.Model, target.hash
	return m.store.UpdateAgentSession(ctx, sess)
}
