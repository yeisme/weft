package acp

import (
	"encoding/json"

	"github.com/yeisme/weft/internal/domain"
)

// publicCopy returns v with host paths and secrets cut out of every string in it, so that it can be stored.
func publicCopy[T any](v T) T {
	var out, none T
	raw, err := json.Marshal(v)
	if err != nil {
		return none
	}
	var tree any
	if json.Unmarshal(raw, &tree) != nil {
		return none
	}
	if raw, err = json.Marshal(scrub(tree)); err != nil || json.Unmarshal(raw, &out) != nil {
		return none
	}
	return out
}

func scrub(v any) any {
	switch x := v.(type) {
	case string:
		return domain.RedactSensitiveText(x)
	case []any:
		for i, e := range x {
			x[i] = scrub(e)
		}
	case map[string]any:
		for k, e := range x {
			x[k] = scrub(e)
		}
	}
	return v
}

// storableProposals keeps the proposals that may be stored as they are. One that quotes a private path is left
// out rather than altered: applying an altered one would do something else than it says.
func storableProposals(in []domain.AgentProposal) []domain.AgentProposal {
	var out []domain.AgentProposal
	for _, p := range in {
		if domain.ValidatePublicData(p) == nil {
			out = append(out, p)
		}
	}
	return out
}
