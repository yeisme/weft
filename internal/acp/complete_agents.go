package acp

import (
	"context"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// The reasons an Agent cannot do research, as the API reports them.
const (
	ToolFreeHasTools     = "has_tools"     // it cannot be told to leave its tools alone
	ToolFreeNoProvider   = "no_provider"   // no model provider with a key
	ToolFreeNotInstalled = "not_installed" // its command is not there
)

// The kinds of Agent research knows how to run.
const (
	ToolFreeBuiltIn = "builtin"
	ToolFreeClaude  = "claude"
	ToolFreeCodex   = "codex"
)

// ToolFreeAgent says whether an Agent can be run without tools, and why not.
type ToolFreeAgent struct {
	ID         string
	Slug       string
	Name       string
	Kind       string // one of the kinds above, empty for an Agent Weft cannot run without tools
	Usable     bool
	Reason     string
	CanSearch  bool   // it has a web search of its own
	ProviderID string // built-in Agent: the provider it would use
	Model      string
}

// ToolFreeAgents lists every Agent, each with whether research can use it.
func (m *Manager) ToolFreeAgents(ctx context.Context) ([]ToolFreeAgent, error) {
	if m == nil || m.store == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "no Agent can be used")
	}
	agents, err := m.store.ListACPAgents(ctx)
	if err != nil {
		return nil, err
	}
	out := []ToolFreeAgent{}
	for _, ag := range agents {
		a := m.toolFreeAgent(ctx, ag)
		if !ag.Enabled {
			a.Reason, a.Usable, a.CanSearch = ToolFreeNotInstalled, false, false
		}
		out = append(out, a)
	}
	return out, nil
}

func (m *Manager) toolFreeAgent(ctx context.Context, ag domain.ACPAgent) ToolFreeAgent {
	a := ToolFreeAgent{ID: ag.ID, Slug: ag.Slug, Name: firstNonEmpty(ag.Name, ag.Slug), Model: ag.Model}
	switch ag.Kind {
	case domain.AgentKindBYOK:
		a.Kind = ToolFreeBuiltIn
		if m.creds == nil {
			a.Reason = ToolFreeNoProvider
			break
		}
		target, err := m.resolveTarget(ctx, domain.AgentSession{}, apitypes.AgentPromptRequest{AgentID: ag.ID})
		if err != nil || len(target.providers) == 0 {
			a.Reason = ToolFreeNoProvider
			break
		}
		a.ProviderID, a.Model = target.providers[0].ID, target.providers[0].DefaultModel
	case domain.AgentKindHeadlessCLI:
		switch a.Kind = knownCLI(ag.Command); {
		case a.Kind == "":
			a.Reason = ToolFreeHasTools
		default:
			if _, err := exec.LookPath(ag.Command); err != nil {
				a.Reason = ToolFreeNotInstalled
				break
			}
			a.CanSearch = true
		}
	default:
		a.Reason = ToolFreeHasTools
	}
	a.Usable = a.Reason == ""
	return a
}

// knownCLI names the command line Agents whose tools Weft knows how to switch off.
func knownCLI(command string) string {
	switch base := strings.ToLower(strings.TrimSuffix(filepath.Base(command), filepath.Ext(command))); base {
	case ToolFreeClaude, ToolFreeCodex:
		return base
	}
	return ""
}
