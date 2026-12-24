package acp

import (
	"context"

	"github.com/yeisme/weft/internal/domain"
)

// ToolFreeRequest is one prompt for an Agent that must not touch anything: no files, no commands, no network of its own.
type ToolFreeRequest struct {
	AgentID    string // id or slug; empty means the built-in Agent
	ProviderID string
	Model      string
	System     string
	Prompt     string
	// Search asks for the Agent's own web search and nothing else. The prompt is then only the query.
	Search bool
	// OnText receives the answer as it is written; may be nil.
	OnText func(delta string)
}

type ToolFreeResult struct {
	Text       string
	Usage      domain.AgentUsage
	AgentID    string
	AgentName  string
	ProviderID string
	Model      string
}

// Reasons why an Agent cannot be used without its tools.
const (
	ToolFreeHasTools     = "has_tools"     // Weft knows no way to switch them off
	ToolFreeNoProvider   = "no_provider"   // the built-in Agent has no model to ask
	ToolFreeNotInstalled = "not_installed" // the program is not on this computer, or the Agent is switched off
)

// CompleteWithoutTools runs one prompt and returns the answer. It fails rather than fall back to an Agent that has tools or
// to a text of Weft's own.
//
// TODO(lane links)
func (m *Manager) CompleteWithoutTools(context.Context, ToolFreeRequest) (ToolFreeResult, error) {
	return ToolFreeResult{}, domain.NewError(domain.ErrDaemonRequired, "no Agent can be used without tools")
}

// ToolFreeSupport says whether an Agent can be used by CompleteWithoutTools, why not, and whether it can search by itself.
//
// TODO(lane links)
func (m *Manager) ToolFreeSupport(context.Context, domain.ACPAgent) (reason string, canSearch bool) {
	return ToolFreeHasTools, false
}
