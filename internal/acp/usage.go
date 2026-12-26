package acp

import (
	"encoding/json"

	"github.com/yeisme/weft/internal/domain"
)

// cliUsage reads what claude and codex say about their own use in the closing lines of their JSON output. Both count cached
// tokens in different places: claude beside the input, codex inside it. InputTokens here is always everything that went in.
func cliUsage(line []byte) (domain.AgentUsage, bool) {
	var l struct {
		Type  string   `json:"type"`
		Cost  *float64 `json:"total_cost_usd"`
		Usage *struct {
			Input       int64 `json:"input_tokens"`
			Output      int64 `json:"output_tokens"`
			CacheRead   int64 `json:"cache_read_input_tokens"`
			CacheWrite  int64 `json:"cache_creation_input_tokens"`
			CachedInput int64 `json:"cached_input_tokens"`
		} `json:"usage"`
	}
	if json.Unmarshal(line, &l) != nil || l.Usage == nil {
		return domain.AgentUsage{}, false
	}
	u := domain.AgentUsage{OutputTokens: l.Usage.Output}
	switch l.Type {
	case "result": // claude
		u.InputTokens = l.Usage.Input + l.Usage.CacheRead + l.Usage.CacheWrite
		u.CachedTokens = l.Usage.CacheRead
	case "turn.completed": // codex
		u.InputTokens = l.Usage.Input
		u.CachedTokens = l.Usage.CachedInput
	default:
		return domain.AgentUsage{}, false
	}
	if l.Cost != nil {
		u.CostUSD = *l.Cost
	}
	u = counted(u)
	return u, u.Reported
}

// counted marks a report as one, unless it counts nothing at all.
func counted(u domain.AgentUsage) domain.AgentUsage {
	u.Reported = u.InputTokens > 0 || u.OutputTokens > 0 || u.CostUSD > 0
	return u
}
