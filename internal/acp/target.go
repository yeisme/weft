package acp

import (
	"context"
	"path/filepath"
	"strings"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Freeze routing data at admission. Credentials are fetched only when needed,
// never stored in the queue. Only a new, unpinned thread may fail over.
type turnTarget struct {
	original  domain.ACPAgent
	hash      string
	agent     domain.ACPAgent
	providers []store.ProviderRecord
	strict    bool
}

func (t *turnTarget) effectiveProvider() *domain.AgentProvider {
	for i := range t.providers {
		if t.providers[i].ID == t.agent.ProviderID {
			return &t.providers[i].AgentProvider
		}
	}
	return nil
}

func (m *Manager) resolveTarget(ctx context.Context, sess domain.AgentSession, req apitypes.AgentPromptRequest) (turnTarget, error) {
	ag, err := m.store.GetACPAgent(ctx, firstNonEmpty(req.AgentID, sess.AgentID, sess.AgentSlug, "weft-byok"))
	if err != nil {
		return turnTarget{}, err
	}
	if !ag.Enabled {
		return turnTarget{}, domain.NewError(domain.ErrInvalidArgument, "agent is disabled")
	}
	original := ag
	if sess.AgentID == ag.ID && (sess.ProviderID != "" || sess.Model != "") {
		ag.ProviderID, ag.Model = sess.ProviderID, sess.Model
	}
	if id := strings.TrimSpace(req.ProviderID); id != "" {
		ag.ProviderID, ag.Model = id, ""
	}
	ag.Model = firstNonEmpty(req.Model, ag.Model)
	if err := domain.ValidateAgentTarget(ag.ProviderID, ag.Model); err != nil {
		return turnTarget{}, err
	}
	t := turnTarget{original: original, agent: ag, strict: ag.ProviderID != "" || ag.Model != ""}
	if ag.Kind != domain.AgentKindBYOK {
		if ag.ProviderID != "" {
			return turnTarget{}, domain.NewError(domain.ErrInvalidArgument, "provider requires a BYOK agent")
		}
		if ag.Model != "" {
			switch ag.Kind {
			case domain.AgentKindHeadlessCLI:
				t.agent.Args, err = headlessModelArgs(ag.Command, ag.Args, ag.Model)
			case domain.AgentKindACPStdio: // Negotiated before session/prompt.
			default:
				err = domain.NewError(domain.ErrInvalidArgument, "agent does not support model selection")
			}
		}
		t.hash = targetHash(t.original, nil)
		return t, err
	}
	ps, err := m.store.Providers(ctx)
	if err != nil {
		return turnTarget{}, err
	}
	for _, p := range ps {
		if ag.ProviderID != "" && p.ID != ag.ProviderID {
			continue
		}
		p.DefaultModel = firstNonEmpty(ag.Model, p.DefaultModel)
		if agent.NormalizeProvider(&p.AgentProvider) != nil || (p.Kind == "gemini" && strings.ContainsAny(p.DefaultModel, "/\\?#")) {
			continue
		}
		key, keyErr := m.creds.GetToken(p.CredentialRef)
		if keyErr != nil || (key == "" && p.Kind != "openai_compatible") {
			continue
		}
		if domain.ValidatePublicData(p.DefaultModel, key) != nil {
			continue
		}
		t.providers = append(t.providers, p)
		if t.strict || len(sess.Messages) > 0 {
			break
		}
	}
	if len(t.providers) > 0 {
		t.agent.ProviderID, t.agent.Model = t.providers[0].ID, t.providers[0].DefaultModel
	} else if t.strict {
		return turnTarget{}, domain.NewError(domain.ErrInvalidArgument, "selected provider or model unavailable")
	}
	t.hash = targetHash(t.original, t.effectiveProvider())
	return t, nil
}

func headlessModelArgs(command string, args []string, model string) ([]string, error) {
	base := strings.TrimSuffix(strings.ToLower(filepath.Base(command)), ".exe")
	switch base {
	case "claude", "codex":
	default:
		return nil, domain.NewError(domain.ErrInvalidArgument, "CLI does not support model selection")
	}
	if len(args) == 0 {
		args, _ = buildHeadlessArgs(command, nil, "")
		args = args[:len(args)-1]
	}
	out := []string{"--model", model}
	for i := 0; i < len(args); i++ {
		a := args[i]
		if a == "--" {
			out = append(out, args[i:]...)
			break
		}
		if a == "--fallback-model" || strings.HasPrefix(a, "--fallback-model=") {
			return nil, domain.NewError(domain.ErrInvalidArgument, "configured fallback conflicts with explicit model")
		}
		if a == "--model" || (base == "codex" && a == "-m") {
			i++
			if i >= len(args) || strings.HasPrefix(args[i], "-") || args[i] == "{{prompt}}" {
				return nil, domain.NewError(domain.ErrInvalidArgument, "invalid CLI model flag")
			}
			continue
		}
		if strings.HasPrefix(a, "--model=") || (base == "codex" && strings.HasPrefix(a, "-m") && len(a) > 2) {
			continue
		}
		out = append(out, a)
	}
	return out, nil
}
