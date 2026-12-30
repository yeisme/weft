package acp

import (
	"context"

	"github.com/yeisme/weft/internal/domain"
)

// ToolFreeRequest is one prompt to an Agent that may not use any tool. Research reads the pages itself; the Agent only
// sees what it is shown and answers.
type ToolFreeRequest struct {
	AgentID    string // empty: the built-in Agent
	ProviderID string // built-in Agent only; empty: the Agent's own, otherwise the default provider
	LocalOnly  bool   // require a loopback BYOK provider even after waiting for a slot
	Model      string // empty: the Agent's or the provider's own
	System     string
	Prompt     string
	Search     bool // the one tool allowed: the web search claude and codex have of their own
	// OnText receives the answer as it is written; may be nil.
	OnText func(delta string)
}

// ToolFreeResult is the answer and who gave it.
type ToolFreeResult struct {
	Text       string
	Usage      domain.AgentUsage
	AgentID    string
	AgentName  string
	ProviderID string
	LocalOnly  bool // require a loopback BYOK provider even after waiting for a slot
	Model      string
}

// ToolFreeSupport says whether an Agent can be used by CompleteWithoutTools, why not, and whether it can search by
// itself.
func (m *Manager) ToolFreeSupport(ctx context.Context, ag domain.ACPAgent) (reason string, canSearch bool) {
	if !ag.Enabled {
		return ToolFreeNotInstalled, false
	}
	a := m.toolFreeAgent(ctx, ag)
	return a.Reason, a.CanSearch
}

// CompleteWithoutTools runs one prompt on one Agent with its tools switched off. An Agent that cannot be run like that is
// refused. Cancelling ctx stops the request and kills the whole process group of a command line Agent.
func (m *Manager) CompleteWithoutTools(ctx context.Context, req ToolFreeRequest) (ToolFreeResult, error) {
	if m == nil || m.store == nil {
		return ToolFreeResult{}, domain.NewError(domain.ErrDaemonRequired, "no Agent can be used")
	}
	ag, err := m.store.GetACPAgent(ctx, firstNonEmpty(req.AgentID, "weft-byok"))
	if err != nil {
		return ToolFreeResult{}, err
	}
	if req.LocalOnly && (ag.Kind != domain.AgentKindBYOK || req.ProviderID == "") {
		return ToolFreeResult{}, domain.NewError(domain.ErrPreconditionRequired, "local review requires a selected BYOK provider")
	}
	if reason, _ := m.ToolFreeSupport(ctx, ag); reason != "" {
		return ToolFreeResult{}, domain.NewError(domain.ErrPreconditionRequired, "this Agent cannot be used without tools").
			WithDetails(map[string]any{"reason": reason})
	}
	release, err := m.acquireSlot(ctx, ag)
	if err != nil {
		return ToolFreeResult{}, err
	}
	defer release()
	res := ToolFreeResult{AgentID: ag.ID, AgentName: firstNonEmpty(ag.Name, ag.Slug)}
	if ag.Kind == domain.AgentKindBYOK {
		return m.completeWithProvider(ctx, ag, req, res)
	}
	return m.completeWithCLI(ctx, ag, req, res)
}
