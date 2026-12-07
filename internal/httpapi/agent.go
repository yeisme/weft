package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func bad(msg string) error     { return domain.NewError(domain.ErrInvalidArgument, msg) }
func missing(msg string) error { return domain.NewError(domain.ErrNotFound, msg) }
func (s *Server) registerAgentRoutes() {
	for _, method := range []string{"GET", "POST"} {
		s.mux.HandleFunc(method+" /api/v1/agents", s.agentProfiles)
		s.mux.HandleFunc(method+" /api/v1/agent/providers", s.agentProviders)
		s.mux.HandleFunc(method+" /api/v1/agent/runs", s.agentRuns)
	}
	for _, method := range []string{"PATCH", "DELETE"} {
		s.mux.HandleFunc(method+" /api/v1/agents/{id}", s.agentProfiles)
		s.mux.HandleFunc(method+" /api/v1/agent/providers/{id}", s.agentProviders)
	}
	s.mux.HandleFunc("POST /api/v1/agent/providers/{id}", s.agentProviders)
	s.mux.HandleFunc("POST /api/v1/agent/runs/{id}", s.agentRuns)
	s.mux.HandleFunc("GET /api/v1/agent/runs/{id}", s.agentRuns)
}

func mergeFields(r *http.Request, dst any, allowed ...string) error {
	var values map[string]json.RawMessage
	if e := decodeJSONBody(r, &values); e != nil {
		return e
	}
	for k := range values {
		if !slices.Contains(allowed, k) {
			return bad("unsupported field")
		}
	}
	b, _ := json.Marshal(values)
	if e := json.Unmarshal(b, dst); e != nil {
		return bad("invalid field value")
	}
	return nil
}

func (s *Server) agentProviders(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	st, e := s.metadataStore()
	if e != nil {
		WriteError(w, e)
		return
	}
	s.agentMu.Lock()
	defer s.agentMu.Unlock()
	list, e := st.Providers(ctx)
	if e != nil {
		WriteError(w, e)
		return
	}
	creds := s.remotes.Credentials
	items := []domain.AgentProvider{}
	id, action, _ := strings.Cut(r.PathValue("id"), ":")
	var current store.ProviderRecord
	for _, p := range list {
		p.HasAPIKey, e = creds.HasToken(p.CredentialRef)
		if e != nil {
			WriteError(w, e)
			return
		}
		items = append(items, p.AgentProvider)
		if id == p.ID {
			current = p
		}
	}
	if r.Method == "GET" {
		WriteJSON(w, 200, map[string]any{"items": items})
		return
	}
	if id != "" && current.ID == "" {
		WriteError(w, missing("provider not found"))
		return
	}
	if action != "" || r.Method == "POST" && id != "" {
		if action != "test" || r.Method != "POST" {
			WriteError(w, missing("unknown provider action"))
			return
		}
		start := time.Now()
		key, e := creds.GetToken(current.CredentialRef)
		if e == nil {
			_, e = (agent.Runner{Client: s.agentHTTPClient}).Complete(ctx, current.AgentProvider, key, "", "Connectivity test", "Reply OK.")
		}
		msg := "Provider responded"
		if e != nil {
			msg = "Provider unavailable or request rejected"
		}
		WriteJSON(w, 200, map[string]any{"ok": e == nil, "latency_ms": time.Since(start).Milliseconds(), "message": msg})
		return
	}
	if r.Method == "DELETE" {
		if e = st.DeleteProvider(ctx, id); e == nil {
			e = creds.DeleteToken(current.CredentialRef)
		}
		if e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 200, map[string]string{"deleted": id})
		return
	}
	input := struct {
		domain.AgentProvider
		APIKey      *string `json:"api_key"`
		ClearAPIKey bool    `json:"clear_api_key"`
	}{AgentProvider: current.AgentProvider}
	if e := mergeFields(r, &input, "name", "kind", "base_url", "default_model", "api_key", "clear_api_key", "is_default"); e != nil {
		WriteError(w, e)
		return
	}
	p := current
	p.AgentProvider = input.AgentProvider
	oldKey, e := creds.GetToken(current.CredentialRef)
	if e != nil {
		WriteError(w, e)
		return
	}
	newKey := oldKey
	if input.ClearAPIKey {
		newKey = ""
	} else if input.APIKey != nil {
		newKey = *input.APIKey
	}
	if e = s.publicAgentData(ctx, p.AgentProvider); e != nil {
		WriteError(w, e)
		return
	}
	if e = agent.NormalizeProvider(&p.AgentProvider); e == nil {
		e = domain.ValidatePublicData(p.AgentProvider, oldKey, newKey)
	}
	if e != nil {
		WriteError(w, e)
		return
	}
	if p.BaseURL != current.BaseURL && current.HasAPIKey && input.APIKey == nil {
		WriteError(w, bad("supply a key for the new provider endpoint"))
		return
	}
	now := time.Now().UTC()
	status := 200
	if id == "" {
		status = 201
		p.ID = "prov_" + store.NewULID()
		p.CreatedAt = now
	}
	p.UpdatedAt = now
	if p.CredentialRef == "" || input.APIKey != nil || input.ClearAPIKey {
		p.CredentialRef = "agent-key-" + store.NewULID()
		if e = creds.SetToken(p.CredentialRef, newKey); e != nil {
			WriteError(w, e)
			return
		}
	}
	if e = st.SaveProvider(ctx, p); e != nil {
		if p.CredentialRef != current.CredentialRef {
			_ = creds.DeleteToken(p.CredentialRef)
		}
		WriteError(w, e)
		return
	}
	if current.CredentialRef != "" && p.CredentialRef != current.CredentialRef {
		if e = creds.DeleteToken(current.CredentialRef); e != nil {
			WriteError(w, e)
			return
		}
	}
	p.HasAPIKey = newKey != ""
	WriteJSON(w, status, p.AgentProvider)
}

var agentReadTools = []string{"weft_drama_get", "weft_drama_list", "weft_template_search", "weft_template_render", "weft_template_translate", "weft_asset_search", "weft_asset_get", "weft_template_demos", "weft_kit_resolve", "weft_template_assets", "weft_remote_catalog", "weft_drama_compile_export"}

func (s *Server) agentProfiles(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	st, e := s.metadataStore()
	if e != nil {
		WriteError(w, e)
		return
	}
	s.agentMu.Lock()
	defer s.agentMu.Unlock()
	items, e := st.Profiles(ctx)
	if e != nil {
		WriteError(w, e)
		return
	}
	if r.Method == "GET" {
		WriteJSON(w, 200, map[string]any{"items": items})
		return
	}
	id := r.PathValue("id")
	var p domain.AgentProfile
	for _, v := range items {
		if v.ID == id {
			p = v
			break
		}
	}
	if id != "" && p.ID == "" {
		WriteError(w, missing("agent not found"))
		return
	}
	if r.Method == "DELETE" {
		if p.Builtin {
			WriteError(w, bad("built-in profiles cannot be deleted"))
			return
		}
		if e = st.DeleteProfile(ctx, id); e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 200, map[string]string{"deleted": id})
		return
	}
	status := 200
	fields := []string{"name", "description", "icon", "accent_color", "system_prompt", "provider_id", "model", "allowed_tools", "enabled"}
	if !p.Builtin {
		fields = append(fields, "slug")
	}
	if id == "" {
		status = 201
		p.ID = "agent_" + store.NewULID()
		p.Slug = p.ID
		p.Enabled = true
		p.AllowedTools = []string{"weft_template_search"}
		p.CreatedAt = time.Now().UTC()
	}
	if e = mergeFields(r, &p, fields...); e != nil {
		WriteError(w, e)
		return
	}
	if !domain.ValidRemoteID(p.Slug) || strings.TrimSpace(p.Name) == "" {
		WriteError(w, bad("valid slug and name required"))
		return
	}
	for _, tool := range p.AllowedTools {
		if !slices.Contains(agentReadTools, tool) {
			WriteError(w, bad("unsupported agent tool"))
			return
		}
	}
	p.UpdatedAt = time.Now().UTC()
	if e = s.publicAgentData(ctx, p); e == nil {
		e = st.SaveProfile(ctx, p)
	}
	if e != nil {
		WriteError(w, e)
		return
	}
	WriteJSON(w, status, p)
}

func (s *Server) publicAgentData(ctx context.Context, value any) error {
	st, e := s.metadataStore()
	if e != nil {
		return e
	}
	ps, e := st.Providers(ctx)
	if e != nil {
		return e
	}
	var forbidden []string
	for _, p := range ps {
		k, e := s.remotes.Credentials.GetToken(p.CredentialRef)
		if e != nil {
			return e
		}
		forbidden = append(forbidden, k)
	}
	return domain.ValidatePublicData(value, forbidden...)
}

func (s *Server) complete(ctx context.Context, id, model, system, prompt string) (string, string, error) {
	st, e := s.metadataStore()
	if e != nil {
		return "", "", e
	}
	ps, e := st.Providers(ctx)
	if e != nil {
		return "", "", e
	}
	// Providers are returned with the default first. Explicit choices never
	// fall through to another endpoint.
	for _, p := range ps {
		if id != "" && id != p.ID {
			continue
		}
		k, e := s.remotes.Credentials.GetToken(p.CredentialRef)
		if e != nil {
			return "", "", e
		}
		if k == "" && p.Kind != "openai_compatible" {
			if id != "" || p.IsDefault {
				return "", "offline_fallback", nil
			}
			continue
		}
		reply, e := (agent.Runner{Client: s.agentHTTPClient}).Complete(ctx, p.AgentProvider, k, model, system, prompt)
		return reply, "live_llm", e
	}
	if id != "" {
		return "", "", missing("provider not found")
	}
	return "", "offline_fallback", nil
}
