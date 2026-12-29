package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func bad(msg string) error     { return domain.NewError(domain.ErrInvalidArgument, msg) }
func missing(msg string) error { return domain.NewError(domain.ErrNotFound, msg) }

func (s *Server) registerAgentAndSkillRoutes() {
	m := s.mux
	m.HandleFunc("GET /api/v1/agent/providers", s.agentProviders)
	m.HandleFunc("GET /api/v1/agent/providers/{id}/models", s.providerModels)
	m.HandleFunc("POST /api/v1/agent/providers:models", s.providerModelsPreview)
	m.HandleFunc("POST /api/v1/agent/providers", s.agentProviders)
	m.HandleFunc("PATCH /api/v1/agent/providers/{id}", s.agentProviders)
	m.HandleFunc("DELETE /api/v1/agent/providers/{id}", s.agentProviders)
	m.HandleFunc("POST /api/v1/agent/providers/{id}", s.agentProviders)
	m.HandleFunc("GET /api/v1/skills", s.handleSkills)
	m.HandleFunc("POST /api/v1/skills", s.handleSkills)
	m.HandleFunc("PATCH /api/v1/skills/{id}", s.handleSkills)
	m.HandleFunc("DELETE /api/v1/skills/{id}", s.handleSkills)
	m.HandleFunc("POST /api/v1/skills/{slug}", s.handleSkillAction)
	m.HandleFunc("GET /api/v1/agent/runs", s.handleAgentRuns)
	m.HandleFunc("POST /api/v1/agent/runs/{id}", s.handleAgentRunAction)
}

func mergeFields(r *http.Request, dst any, allowed ...string) error {
	var values map[string]json.RawMessage
	if err := decodeJSONBody(r, &values); err != nil {
		return err
	}
	for k := range values {
		if !slices.Contains(allowed, k) {
			return bad("unsupported field")
		}
	}
	b, _ := json.Marshal(values)
	if err := json.Unmarshal(b, dst); err != nil {
		return bad("invalid field value")
	}
	return nil
}

func toProviderDTO(p store.ProviderRecord) apitypes.AgentProviderDTO {
	return apitypes.AgentProviderDTO{
		ID: p.ID, Name: p.Name, Kind: p.Kind, BaseURL: p.BaseURL, DefaultModel: p.DefaultModel,
		HasAPIKey: p.HasAPIKey, IsDefault: p.IsDefault, CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt,
	}
}

func (s *Server) agentProviders(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	s.agentMu.Lock()
	defer s.agentMu.Unlock()
	list, err := st.Providers(ctx)
	if err != nil {
		WriteError(w, err)
		return
	}
	id, action, _ := strings.Cut(r.PathValue("id"), ":")
	items := make([]apitypes.AgentProviderDTO, 0, len(list))
	var current store.ProviderRecord
	for _, p := range list {
		if s.creds != nil {
			p.HasAPIKey, _ = s.creds.HasToken(p.CredentialRef)
		}
		items = append(items, toProviderDTO(p))
		if id == p.ID {
			current = p
		}
	}
	if r.Method == http.MethodGet {
		WriteJSON(w, http.StatusOK, map[string]any{"items": items})
		return
	}
	if id != "" && current.ID == "" {
		WriteError(w, missing("provider not found"))
		return
	}
	if action != "" || (r.Method == http.MethodPost && id != "") {
		if action != "test" || r.Method != http.MethodPost {
			WriteError(w, missing("unknown provider action"))
			return
		}
		s.testAgentProvider(w, ctx, current)
		return
	}
	if r.Method == http.MethodDelete {
		if err = st.DeleteProvider(ctx, id); err == nil && s.creds != nil {
			err = s.creds.DeleteToken(current.CredentialRef)
		}
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
		return
	}
	s.writeAgentProvider(w, r, st, current)
}

func (s *Server) testAgentProvider(w http.ResponseWriter, ctx context.Context, current store.ProviderRecord) {
	start, key := time.Now(), ""
	if s.creds != nil {
		key, _ = s.creds.GetToken(current.CredentialRef)
	}
	_, err := (agent.Runner{Client: s.agentHTTPClient}).Complete(ctx, current.AgentProvider, key, "", "Connectivity test", "Reply OK.")
	msg := "Provider responded"
	if err != nil {
		msg = domain.RedactSensitiveText(strings.TrimSpace(err.Error()))
		if msg == "" {
			msg = "Provider unavailable or request rejected"
		}
	}
	WriteJSON(w, http.StatusOK, map[string]any{"ok": err == nil, "latency_ms": time.Since(start).Milliseconds(), "message": msg})
}

func (s *Server) writeAgentProvider(w http.ResponseWriter, r *http.Request, st *store.Store, current store.ProviderRecord) {
	input := struct {
		domain.AgentProvider
		APIKey      *string `json:"api_key"`
		ClearAPIKey bool    `json:"clear_api_key"`
	}{AgentProvider: current.AgentProvider}
	if err := mergeFields(r, &input, "name", "kind", "base_url", "default_model", "api_key", "clear_api_key", "is_default"); err != nil {
		WriteError(w, err)
		return
	}
	p := current
	p.AgentProvider = input.AgentProvider
	oldKey := ""
	if s.creds != nil {
		oldKey, _ = s.creds.GetToken(current.CredentialRef)
	}
	newKey := oldKey
	if input.ClearAPIKey {
		newKey = ""
	} else if input.APIKey != nil {
		newKey = *input.APIKey
	}
	err := agent.NormalizeProvider(&p.AgentProvider)
	if err == nil {
		err = domain.ValidatePublicData(p.AgentProvider, oldKey, newKey)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	if p.BaseURL != current.BaseURL && current.HasAPIKey && input.APIKey == nil {
		WriteError(w, bad("supply a key for the new provider endpoint"))
		return
	}
	now, status := time.Now().UTC(), http.StatusOK
	if current.ID == "" {
		status, p.ID, p.CreatedAt = http.StatusCreated, "prov_"+store.NewULID(), now
	}
	p.UpdatedAt = now
	if err := s.saveAgentProvider(r.Context(), st, p, newKey, input.APIKey != nil || input.ClearAPIKey); err != nil {
		WriteError(w, err)
		return
	}
	p.HasAPIKey = newKey != ""
	WriteJSON(w, status, toProviderDTO(p))
}

// The old credential remains usable until its replacement is durable. If the
// record cannot be saved, only discard the newly allocated credential.
func (s *Server) saveAgentProvider(ctx context.Context, st *store.Store, p store.ProviderRecord, newKey string, replaceKey bool) error {
	previous := p.CredentialRef
	if s.creds != nil && (p.CredentialRef == "" || replaceKey) {
		p.CredentialRef = "agent-key-" + store.NewULID()
		if err := s.creds.SetToken(p.CredentialRef, newKey); err != nil {
			return err
		}
	}
	if err := st.SaveProvider(ctx, p); err != nil {
		if s.creds != nil && p.CredentialRef != previous {
			_ = s.creds.DeleteToken(p.CredentialRef)
		}
		return err
	}
	if s.creds != nil && previous != "" && p.CredentialRef != previous {
		_ = s.creds.DeleteToken(previous)
	}
	return nil
}

func (s *Server) handleSkills(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	s.agentMu.Lock()
	defer s.agentMu.Unlock()
	list, err := st.Profiles(ctx)
	if err != nil {
		WriteError(w, err)
		return
	}
	if r.Method == http.MethodGet {
		items := make([]apitypes.CreatorSkillDTO, len(list))
		for i, p := range list {
			items[i] = toSkillDTO(p)
		}
		WriteJSON(w, http.StatusOK, map[string]any{"items": items})
		return
	}
	id := r.PathValue("id")
	var p domain.AgentProfile
	for _, v := range list {
		if v.ID == id || v.Slug == id {
			p = v
			break
		}
	}
	if id != "" && p.ID == "" {
		WriteError(w, missing("skill not found"))
		return
	}
	if r.Method == http.MethodDelete {
		if p.Builtin {
			WriteError(w, bad("built-in creator skills cannot be deleted"))
			return
		}
		if err = st.DeleteProfile(ctx, p.ID); err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]string{"deleted": p.ID})
		return
	}
	status := http.StatusOK
	fields := []string{"name", "description", "icon", "system_prompt", "provider_id", "model", "allowed_tools", "enabled"}
	if !p.Builtin {
		fields = append(fields, "slug")
	}
	if id == "" {
		status = http.StatusCreated
		p = domain.AgentProfile{
			ID: "skl_" + store.NewULID(), Icon: "sparkles", AccentColor: "neutral", Enabled: true,
			AllowedTools: []string{mcpserver.ToolFind, mcpserver.ToolAssetGet}, CreatedAt: time.Now().UTC(),
		}
		p.Slug = p.ID
	}
	if err = mergeFields(r, &p, fields...); err != nil {
		WriteError(w, err)
		return
	}
	if !domain.ValidSlug(p.Slug) || strings.TrimSpace(p.Name) == "" {
		WriteError(w, bad("valid slug and name required"))
		return
	}
	for _, tool := range p.AllowedTools {
		if !mcpserver.IsWhitelistedTool(tool) {
			WriteError(w, bad("unsupported tool in allowed_tools"))
			return
		}
	}
	p.UpdatedAt = time.Now().UTC()
	if err = domain.ValidatePublicData(p); err == nil {
		err = st.SaveProfile(ctx, p)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, status, toSkillDTO(p))
}

func (s *Server) handleSkillAction(w http.ResponseWriter, r *http.Request) {
	slug, action, hasColon := strings.Cut(r.PathValue("slug"), ":")
	if !hasColon || action != "run" || strings.TrimSpace(slug) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown skill action", nil)
		return
	}
	if s.skills == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "skills engine unavailable", nil)
		return
	}
	var req apitypes.RunSkillRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Locale) == "" {
		req.Locale = requestLocale(r)
	}
	run, err := s.skills.Run(r.Context(), slug, req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toSkillRunDTO(run))
}

func (s *Server) handleAgentRuns(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	runs, err := st.Runs(r.Context(), r.URL.Query().Get("skill_id"), "", limit)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.SkillRunDTO, len(runs))
	for i, run := range runs {
		items[i] = toSkillRunDTO(run)
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleAgentRunAction(w http.ResponseWriter, r *http.Request) {
	runID, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || action != "apply-proposal" || strings.TrimSpace(runID) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown run action", nil)
		return
	}
	if s.skills == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "skills engine unavailable", nil)
		return
	}
	var req apitypes.ApplyProposalRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	run, chgID, msg, err := s.skills.ApplyProposal(r.Context(), runID, req.ProposalID)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.ApplyProposalResponse{Run: toSkillRunDTO(run), AppliedProposalID: req.ProposalID, ChangeID: chgID, Message: msg})
}

func (s *Server) handleGetAgentSessionStatus(w http.ResponseWriter, r *http.Request) {
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "acp manager unavailable", nil)
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "session id is required", nil)
		return
	}
	res, err := s.acpMgr.Status(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleCancelAgentSessionRun(w http.ResponseWriter, r *http.Request) {
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "acp manager unavailable", nil)
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "session id is required", nil)
		return
	}
	var req apitypes.CancelRunRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	handled, err := s.cancelOpenResearch(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	res := apitypes.CancelAgentSessionResponse{Cancelled: true, SessionID: id, Status: "cancelled"}
	switch {
	case !handled:
		res, _, err = s.acpMgr.CancelRun(r.Context(), id, req.Queue)
	case req.Queue:
		err = s.acpMgr.DropQueued(r.Context(), id)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleAgentSessionMessages(w http.ResponseWriter, r *http.Request) {
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "acp manager unavailable", nil)
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "session id is required", nil)
		return
	}
	var body struct {
		apitypes.AgentPromptRequest
		Content string `json:"content,omitempty"`
		Stream  bool   `json:"stream,omitempty"`
	}
	if !decodeOrErr(w, r, &body) {
		return
	}
	req := body.AgentPromptRequest
	if strings.TrimSpace(req.Prompt) == "" && strings.TrimSpace(body.Content) != "" {
		req.Prompt = body.Content
	}
	if strings.TrimSpace(req.Locale) == "" {
		req.Locale = requestLocale(r)
	}

	if runID, handled, err := s.steerOpenResearch(r.Context(), id, req.Prompt); handled || err != nil {
		s.writeSteered(w, r, id, runID, err)
		return
	}

	wantsSSE := strings.Contains(strings.ToLower(r.Header.Get("Accept")), "text/event-stream") ||
		strings.EqualFold(r.URL.Query().Get("stream"), "true") ||
		body.Stream
	if !wantsSSE {
		turn, err := s.acpMgr.Submit(r.Context(), id, req, nil)
		if err != nil && turn.Message == nil {
			WriteError(w, err)
			return
		}
		out := apitypes.AgentPromptResponse{
			Session:     toAgentSessionDTO(turn.Session),
			TurnID:      turn.TurnID,
			RunID:       turn.RunID,
			Queued:      turn.Queued,
			QueuedCount: turn.QueuedCount,
		}
		if turn.Message != nil {
			mDTO := toAgentMessageDTO(*turn.Message)
			out.Message = &mDTO
			if mDTO.RunID != "" {
				out.RunID = mDTO.RunID
			}
		}
		status := http.StatusOK
		if turn.Async {
			status = http.StatusAccepted
		}
		WriteJSON(w, status, out)
		return
	}

	if s.hub == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "event stream unavailable", nil)
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeErrorCode(w, domain.ErrInternal, "streaming unsupported", nil)
		return
	}
	sub, err := s.hub.Subscribe(r.Context(), 0)
	if err != nil {
		WriteError(w, err)
		return
	}
	defer sub.Cancel()

	req.Async = true
	turn, err := s.acpMgr.Submit(r.Context(), id, req, nil)
	if err != nil {
		WriteError(w, err)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, ": connected\n\n")
	flusher.Flush()

	writeSSE := func(eventName string, payload map[string]any) {
		raw, _ := json.Marshal(payload)
		_, _ = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", eventName, raw)
		flusher.Flush()
	}

	ticker := time.NewTicker(s.sseHeartbeat)
	defer ticker.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
			_, _ = io.WriteString(w, ": keepalive\n\n")
			flusher.Flush()
		case ev, open := <-sub.Events:
			if !open {
				return
			}
			if ev.Type != domain.EventAgentChunk && ev.Type != domain.EventAgentStatus {
				continue
			}
			var payload map[string]any
			if json.Unmarshal(ev.Data, &payload) != nil || payload == nil {
				continue
			}
			if sid, _ := payload["session_id"].(string); sid != id {
				continue
			}
			if tid, _ := payload["turn_id"].(string); tid != "" && turn.TurnID != "" && tid != turn.TurnID {
				continue
			}
			if rid, _ := payload["run_id"].(string); rid != "" && turn.RunID != "" && rid != turn.RunID {
				continue
			}
			// A message removed while it waited never starts, so nothing else would end this stream.
			if turn.Queued && payload["turn_id"] == nil && s.acpMgr.Dropped(r.Context(), id, turn.TurnID) {
				writeSSE("cancelled", map[string]any{"session_id": id, "turn_id": turn.TurnID, "run_id": turn.RunID, "kind": "cancelled", "status": "cancelled"})
				return
			}

			if ev.Type == domain.EventAgentChunk {
				kind, _ := payload["kind"].(string)
				switch kind {
				case "tool_start":
					if stVal, ok := payload["step_status"]; ok {
						payload["status"] = stVal
					}
					writeSSE("tool_start", payload)
				case "tool":
					payload["kind"] = "tool_result"
					if stVal, ok := payload["step_status"]; ok {
						payload["status"] = stVal
					}
					writeSSE("tool_result", payload)
				case "done", "error", "cancelled":
					writeSSE(kind, payload)
					return
				case "":
					writeSSE("text", payload)
				default:
					writeSSE(kind, payload)
				}
				continue
			}

			statusVal, _ := payload["status"].(string)
			switch statusVal {
			case "completed":
				payload["kind"] = "done"
				writeSSE("done", payload)
				return
			case "failed":
				payload["kind"] = "error"
				writeSSE("error", payload)
				return
			case "cancelled":
				payload["kind"] = "cancelled"
				writeSSE("cancelled", payload)
				return
			}
		}
	}
}

func (s *Server) completeLLM(ctx context.Context, providerID, model, system, prompt string) (string, bool, error) {
	st, err := s.metadataStore()
	if err != nil || s.creds == nil {
		return "", false, err
	}
	ps, err := st.Providers(ctx)
	if err != nil {
		return "", false, err
	}
	for _, p := range ps {
		if providerID != "" && p.ID != providerID {
			continue
		}
		key, err := s.creds.GetToken(p.CredentialRef)
		if err != nil {
			return "", false, err
		}
		if key == "" && p.Kind != "openai_compatible" {
			if providerID != "" || p.IsDefault {
				return "", false, nil
			}
			continue
		}
		reply, err := (agent.Runner{Client: s.agentHTTPClient}).Complete(ctx, p.AgentProvider, key, model, system, prompt)
		return reply, err == nil, err
	}
	return "", false, nil
}

func (s *Server) providerModels(w http.ResponseWriter, r *http.Request) {
	s.savedProviderModels(w, r, r.PathValue("id"))
}

// savedProviderModels lists the catalogue of a registered provider, queried with its stored key.
func (s *Server) savedProviderModels(w http.ResponseWriter, r *http.Request, id string) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	list, err := st.Providers(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	for _, p := range list {
		if p.ID != id {
			continue
		}
		key, err := s.creds.GetToken(p.CredentialRef)
		if err != nil {
			WriteError(w, err)
			return
		}
		s.writeProviderModels(w, r, p.AgentProvider, key)
		return
	}
	WriteError(w, missing("provider not found"))
}

// writeProviderModels queries one provider's catalogue. The key is only ever sent upstream: it is
// not logged, stored or echoed, and Runner.Models drops any model ID that contains it.
func (s *Server) writeProviderModels(w http.ResponseWriter, r *http.Request, p domain.AgentProvider, key string) {
	models, err := (agent.Runner{Client: s.agentHTTPClient}).Models(r.Context(), p, key)
	if err != nil {
		WriteError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	WriteJSON(w, http.StatusOK, apitypes.ProviderModelsResponse{Models: models})
}

// providerModelsPreview lists a model catalogue before a provider is saved. The body is either
// {"provider_id"} (a saved provider, queried with its stored key) or {"kind", "base_url"?, "api_key"?}
// (an unsaved one). The forms cannot be mixed: a stored key must never be sent to an endpoint that
// the request chose.
func (s *Server) providerModelsPreview(w http.ResponseWriter, r *http.Request) {
	var req apitypes.ProviderModelsRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	id, kind, baseURL, key := strings.TrimSpace(req.ProviderID), strings.TrimSpace(req.Kind), strings.TrimSpace(req.BaseURL), strings.TrimSpace(req.APIKey)
	if id != "" {
		if kind != "" || baseURL != "" || key != "" {
			WriteError(w, bad("provider_id cannot be combined with kind, base_url or api_key"))
			return
		}
		s.savedProviderModels(w, r, id)
		return
	}
	if kind == "" {
		WriteError(w, bad("provider_id or kind is required"))
		return
	}
	if strings.ContainsAny(key, "\r\n\x00") {
		WriteError(w, bad("invalid api key"))
		return
	}
	p := domain.AgentProvider{Kind: kind, BaseURL: baseURL}
	// Same endpoint rules as saving a provider; a key pasted into the URL would travel in the
	// request path, so refuse it exactly like the save flow does.
	err := agent.NormalizeEndpoint(&p)
	if err == nil {
		err = domain.ValidatePublicData(p, key)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	s.writeProviderModels(w, r, p, key)
}
