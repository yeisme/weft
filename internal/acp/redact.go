package acp

import (
	"encoding/json"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

var webAddress = regexp.MustCompile(`https?://[^\s<>"'()\[\]]+`)

// PublicText takes host paths and secrets out of a text that a person wrote, so that it can be stored and
// shown. The path of a web address names no file on this computer and stays; an address with a secret in it is
// treated like any other text.
func PublicText(text string) string {
	var b strings.Builder
	last := 0
	for _, at := range webAddress.FindAllStringIndex(text, -1) {
		address := text[at[0]:at[1]]
		if strings.Contains(domain.RedactSensitiveText(address), "[REDACTED_SECRET]") {
			continue
		}
		b.WriteString(domain.RedactSensitiveText(text[last:at[0]]))
		b.WriteString(address)
		last = at[1]
	}
	b.WriteString(domain.RedactSensitiveText(text[last:]))
	return b.String()
}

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
