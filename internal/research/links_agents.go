package research

import (
	"context"
	"slices"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// PickAgent is who does research: the first usable of the named ones (in the request, then the settings), the built-in
// Agent, claude, codex. Names are ids or slugs; empty ones are skipped.
func PickAgent(agents []acp.ToolFreeAgent, wanted ...string) (acp.ToolFreeAgent, bool) {
	usable := func(match func(acp.ToolFreeAgent) bool) (acp.ToolFreeAgent, bool) {
		i := slices.IndexFunc(agents, func(a acp.ToolFreeAgent) bool { return a.Usable && match(a) })
		if i < 0 {
			return acp.ToolFreeAgent{}, false
		}
		return agents[i], true
	}
	for _, name := range wanted {
		if name == "" {
			continue
		}
		if a, ok := usable(func(a acp.ToolFreeAgent) bool { return a.ID == name || a.Slug == name }); ok {
			return a, true
		}
	}
	for _, kind := range []string{acp.ToolFreeBuiltIn, acp.ToolFreeClaude, acp.ToolFreeCodex} {
		if a, ok := usable(func(a acp.ToolFreeAgent) bool { return a.Kind == kind }); ok {
			return a, true
		}
	}
	return acp.ToolFreeAgent{}, false
}

func (r *LinkRunner) agents(ctx context.Context) ([]acp.ToolFreeAgent, error) {
	if r.cfg.ACP == nil {
		return nil, nil
	}
	return r.cfg.ACP.ToolFreeAgents(ctx)
}

// Settings is how research starts and works, with who would do it now and which Agents may be chosen.
func (r *LinkRunner) Settings(ctx context.Context) (apitypes.ResearchSettingsDTO, error) {
	if r == nil || r.store == nil {
		return apitypes.ResearchSettingsDTO{}, domain.NewError(domain.ErrDaemonRequired, "research from links is not available")
	}
	v, err := r.store.GetResearchSettings(ctx)
	if err != nil {
		return apitypes.ResearchSettingsDTO{}, err
	}
	agents, err := r.agents(ctx)
	if err != nil {
		return apitypes.ResearchSettingsDTO{}, err
	}
	_, mcp := r.searchTool(ctx)
	view := func(a acp.ToolFreeAgent) apitypes.ResearchAgentDTO {
		search := "none"
		switch {
		case a.Usable && a.CanSearch:
			search = "own"
		case a.Usable && mcp:
			search = "mcp"
		}
		return apitypes.ResearchAgentDTO{AgentID: a.ID, Name: a.Name, Usable: a.Usable, Search: search, Reason: a.Reason}
	}
	out := apitypes.ResearchSettingsDTO{Auto: v.Auto, AgentID: v.AgentID, ProviderID: v.ProviderID, Model: v.Model,
		Limits:  apitypes.ResearchLimitsDTO{MaxPages: v.Limits.MaxPages, MaxSearches: v.Limits.MaxSearches, MaxMinutes: v.Limits.MaxMinutes},
		Choices: []apitypes.ResearchAgentDTO{}}
	for _, a := range agents {
		out.Choices = append(out.Choices, view(a))
	}
	if a, ok := PickAgent(agents, v.AgentID); ok {
		out.Effective = view(a)
		return out, nil
	}
	// Nobody can: say why the built-in Agent, the one most people would set up, cannot.
	out.Effective = apitypes.ResearchAgentDTO{Search: "none", Reason: acp.ToolFreeNoProvider}
	if i := slices.IndexFunc(agents, func(a acp.ToolFreeAgent) bool { return a.Kind == acp.ToolFreeBuiltIn }); i >= 0 {
		out.Effective = view(agents[i])
	}
	return out, nil
}

// SaveSettings keeps the settings. An Agent that can never be run without tools is refused, in the person's language.
func (r *LinkRunner) SaveSettings(ctx context.Context, req apitypes.ResearchSettingsDTO, locale string) (apitypes.ResearchSettingsDTO, error) {
	if err := r.unavailable(); err != nil {
		return apitypes.ResearchSettingsDTO{}, err
	}
	if req.AgentID != "" {
		ag, err := r.store.GetACPAgent(ctx, req.AgentID)
		if err != nil {
			return apitypes.ResearchSettingsDTO{}, err
		}
		if r.cfg.ACP != nil {
			if reason, _ := r.cfg.ACP.ToolFreeSupport(ctx, ag); reason == acp.ToolFreeHasTools {
				return apitypes.ResearchSettingsDTO{}, wordsFor(locale).problem(domain.ErrInvalidArgument,
					"这个 Agent 关不掉自带工具，不能用来做调研", "this Agent cannot work without its tools")
			}
		}
		req.AgentID = ag.ID
	}
	if err := domain.ValidateAgentTarget(req.ProviderID, req.Model); err != nil {
		return apitypes.ResearchSettingsDTO{}, err
	}
	_, err := r.store.SaveResearchSettings(ctx, domain.ResearchSettings{Auto: req.Auto, AgentID: req.AgentID, ProviderID: req.ProviderID,
		Model: req.Model, Limits: domain.ResearchLimits{MaxPages: req.Limits.MaxPages, MaxSearches: req.Limits.MaxSearches, MaxMinutes: req.Limits.MaxMinutes}})
	if err != nil {
		return apitypes.ResearchSettingsDTO{}, err
	}
	return r.Settings(ctx)
}
