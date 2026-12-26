package httpapi

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerM10Routes() {
	m := s.mux
	// ACP / Headless Agents & Sessions
	m.HandleFunc("GET /api/v1/acp/agents", s.handleListACPAgents)
	m.HandleFunc("POST /api/v1/acp/agents", s.handleCreateACPAgent)
	m.HandleFunc("PATCH /api/v1/acp/agents/{id}", s.handlePatchACPAgent)
	m.HandleFunc("DELETE /api/v1/acp/agents/{id}", s.handleDeleteACPAgent)
	m.HandleFunc("POST /api/v1/acp/agents/{id}", s.handleACPAgentAction)

	m.HandleFunc("GET /api/v1/agent/sessions", s.handleListAgentSessions)
	m.HandleFunc("POST /api/v1/agent/sessions", s.handleCreateAgentSession)
	m.HandleFunc("GET /api/v1/agent/sessions/{id}", s.handleGetAgentSession)
	m.HandleFunc("POST /api/v1/agent/sessions/{id}", s.handleAgentSessionAction)

	// Event-Driven Automation Engine
	m.HandleFunc("GET /api/v1/engine/rules", s.handleListEngineRules)
	m.HandleFunc("POST /api/v1/engine/rules", s.handleCreateEngineRule)
	m.HandleFunc("PATCH /api/v1/engine/rules/{id}", s.handlePatchEngineRule)
	m.HandleFunc("DELETE /api/v1/engine/rules/{id}", s.handleDeleteEngineRule)
	m.HandleFunc("POST /api/v1/engine/rules/{id}", s.handleEngineRuleAction)
	m.HandleFunc("GET /api/v1/engine/runs", s.handleListEngineRuns)
	m.HandleFunc("POST /api/v1/engine:reload", s.handleEngineReload)

	// Native Bilingual Translations & Glossary
	m.HandleFunc("GET /api/v1/translations/{entity_type}/{id}", s.handleListTranslations)
	m.HandleFunc("PUT /api/v1/translations/{entity_type}/{id}/{locale}", s.handleUpsertTranslation)
	m.HandleFunc("DELETE /api/v1/translations/{entity_type}/{id}/{locale}", s.handleDeleteTranslation)
	m.HandleFunc("POST /api/v1/translate:run", s.handleTranslateRun)
	m.HandleFunc("GET /api/v1/glossary", s.handleListGlossary)
	m.HandleFunc("POST /api/v1/glossary", s.handleUpsertGlossary)
	m.HandleFunc("DELETE /api/v1/glossary/{id}", s.handleDeleteGlossary)
}

func toACPAgentDTO(a domain.ACPAgent) apitypes.ACPAgentDTO {
	return apitypes.ACPAgentDTO{
		ID: a.ID, ProviderID: a.ProviderID, Model: a.Model, Slug: a.Slug, Name: a.Name, Kind: string(a.Kind), Command: a.Command,
		Args: nonNilStrs(a.Args), Workdir: a.Workdir, SandboxMode: string(a.SandboxMode),
		MaxConcurrency: a.MaxConcurrency, TimeoutSec: a.TimeoutSec,
		AllowedDirs: nonNilStrs(a.AllowedDirs), EnvAllowlist: nonNilStrs(a.EnvAllowlist),
		Enabled: a.Enabled, Builtin: a.Builtin, Status: a.Status,
		LastHealthAt: a.LastHealthAt, LastError: a.LastError,
		RemoteNodeID: a.RemoteNodeID, EngineID: a.EngineID,
		CreatedAt: a.CreatedAt, UpdatedAt: a.UpdatedAt,
		PermissionSupport: acp.PermissionSupport(a),
	}
}

func toAgentMessageDTO(m domain.AgentMessage) apitypes.AgentMessageDTO {
	props := make([]apitypes.SkillProposalDTO, len(m.Proposals))
	for i, p := range m.Proposals {
		props[i] = apitypes.SkillProposalDTO{
			ID: p.ID, Kind: p.Kind, Title: p.Title, Summary: p.Summary, TargetRef: p.TargetRef,
			BeforeText: p.BeforeText, AfterText: p.AfterText, PatchPayload: p.PatchPayload, Applied: p.Applied,
		}
	}
	var calls []apitypes.SkillToolCallDTO
	// A shared run ID joins the same tool calls to both messages. Display them once.
	if m.Role != "user" && len(m.ToolCalls) > 0 {
		calls = make([]apitypes.SkillToolCallDTO, len(m.ToolCalls))
		for i, c := range m.ToolCalls {
			calls[i] = apitypes.SkillToolCallDTO{
				Tool: c.Tool, ArgsSummary: c.ArgsSummary, Status: c.Status,
				DurationMS: c.DurationMS, ResultPreview: c.ResultPreview,
			}
		}
	}
	return apitypes.AgentMessageDTO{
		ID: m.ID, AgentID: m.AgentID, ProviderID: m.ProviderID, Model: m.Model, SessionID: m.SessionID, Role: m.Role, ContentMarkdown: m.ContentMarkdown,
		ToolName: m.ToolName, Status: m.Status, DurationMS: m.DurationMS,
		ProviderMode: m.ProviderMode, Proposals: props, ToolCalls: calls, RunID: m.RunID, CreatedAt: m.CreatedAt,
	}
}

func toAgentSessionDTO(sess domain.AgentSession) apitypes.AgentSessionDTO {
	var msgs []apitypes.AgentMessageDTO
	if sess.Messages != nil {
		msgs = make([]apitypes.AgentMessageDTO, len(sess.Messages))
		for i, m := range sess.Messages {
			msgs[i] = toAgentMessageDTO(m)
		}
	}
	return apitypes.AgentSessionDTO{
		ID: sess.ID, ProviderID: sess.ProviderID, Model: sess.Model, AgentID: sess.AgentID, AgentSlug: sess.AgentSlug, Title: sess.Title,
		Status: sess.Status, AssetIDs: nonNilStrs(sess.AssetIDs), ProjectID: sess.ProjectID,
		Query: sess.Query, Locale: sess.Locale, Headless: sess.Headless, Messages: msgs,
		CreatedAt: sess.CreatedAt, UpdatedAt: sess.UpdatedAt,
	}
}

func (s *Server) handleListACPAgents(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	list, err := st.ListACPAgents(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.ACPAgentDTO, len(list))
	for i, a := range list {
		items[i] = toACPAgentDTO(a)
	}
	discovered := []apitypes.DiscoveredCLIDTO{}
	if s.acpMgr != nil {
		discovered = s.acpMgr.DiscoverLocalCLIs(r.Context())
	}
	WriteJSON(w, http.StatusOK, apitypes.ListACPAgentsResponse{Items: items, Discovered: discovered})
}

func (s *Server) handleCreateACPAgent(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateACPAgentRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	enabled := false
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	saved, err := st.SaveACPAgent(r.Context(), domain.ACPAgent{
		Slug: req.Slug, ProviderID: strings.TrimSpace(req.ProviderID), Model: strings.TrimSpace(req.Model), Name: req.Name, Kind: domain.ACPAgentKind(req.Kind),
		Command: req.Command, Args: req.Args, Workdir: req.Workdir,
		SandboxMode: domain.SandboxMode(req.SandboxMode), MaxConcurrency: req.MaxConcurrency,
		TimeoutSec: req.TimeoutSec, AllowedDirs: req.AllowedDirs, EnvAllowlist: req.EnvAllowlist,
		RemoteNodeID: req.RemoteNodeID, EngineID: req.EngineID,
		Enabled: enabled, Status: "idle",
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toACPAgentDTO(saved))
}

func (s *Server) handlePatchACPAgent(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	cur, err := st.GetACPAgent(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	var req apitypes.PatchACPAgentRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if req.ProviderID != nil {
		cur.ProviderID = strings.TrimSpace(*req.ProviderID)
	}
	if req.Model != nil {
		cur.Model = strings.TrimSpace(*req.Model)
	}
	if req.Name != nil {
		cur.Name = *req.Name
	}
	if req.Kind != nil && !cur.Builtin {
		cur.Kind = domain.ACPAgentKind(*req.Kind)
	}
	if req.Command != nil && !cur.Builtin {
		cur.Command = *req.Command
	}
	if req.Args != nil {
		cur.Args = *req.Args
	}
	if req.Workdir != nil {
		cur.Workdir = *req.Workdir
	}
	if req.SandboxMode != nil {
		cur.SandboxMode = domain.SandboxMode(*req.SandboxMode)
	}
	if req.MaxConcurrency != nil {
		cur.MaxConcurrency = *req.MaxConcurrency
	}
	if req.TimeoutSec != nil {
		cur.TimeoutSec = *req.TimeoutSec
	}
	if req.AllowedDirs != nil {
		cur.AllowedDirs = *req.AllowedDirs
	}
	if req.EnvAllowlist != nil {
		cur.EnvAllowlist = *req.EnvAllowlist
	}
	if req.RemoteNodeID != nil && !cur.Builtin {
		cur.RemoteNodeID = *req.RemoteNodeID
	}
	if req.EngineID != nil && !cur.Builtin {
		cur.EngineID = *req.EngineID
	}
	if req.Enabled != nil {
		cur.Enabled = *req.Enabled
	}
	saved, err := st.SaveACPAgent(r.Context(), cur)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toACPAgentDTO(saved))
}

func (s *Server) handleDeleteACPAgent(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteACPAgent(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleACPAgentAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || (action != "health" && action != "models") || strings.TrimSpace(id) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown acp agent action", nil)
		return
	}
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "acp manager unavailable", nil)
		return
	}
	if action == "models" {
		// Expected problems (missing command, refused workdir, timeout, a peer that advertises no
		// models) come back as 200 with source "unavailable" so the UI can fall back to presets.
		res, err := s.acpMgr.ListAgentModels(r.Context(), id)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, res)
		return
	}
	res, err := s.acpMgr.CheckHealth(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleListAgentSessions(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := st.ListAgentSessions(r.Context(), limit)
	if err != nil {
		WriteError(w, err)
		return
	}
	headlessParam := strings.TrimSpace(r.URL.Query().Get("headless"))
	items := make([]apitypes.AgentSessionDTO, 0, len(list))
	for _, sess := range list {
		if headlessParam == "true" && !sess.Headless {
			continue
		}
		if headlessParam == "false" && sess.Headless {
			continue
		}
		items = append(items, toAgentSessionDTO(sess))
	}
	WriteJSON(w, http.StatusOK, apitypes.ListAgentSessionsResponse{Items: items})
}

func (s *Server) handleCreateAgentSession(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateAgentSessionRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	agentRef := strings.TrimSpace(req.AgentID)
	if agentRef == "" {
		agentRef = strings.TrimSpace(req.AgentSlug)
	}
	if agentRef == "" {
		agentRef = "weft-byok"
	}
	ag, err := st.GetACPAgent(r.Context(), agentRef)
	if err != nil {
		WriteError(w, err)
		return
	}
	loc := strings.TrimSpace(req.Locale)
	if loc == "" {
		loc = requestLocale(r)
	}
	sess, err := st.CreateAgentSession(r.Context(), domain.AgentSession{
		AgentID: ag.ID, AgentSlug: ag.Slug, ProviderID: strings.TrimSpace(req.ProviderID), Model: strings.TrimSpace(req.Model), Title: strings.TrimSpace(req.Title), Status: "idle",
		AssetIDs: req.AssetIDs, ProjectID: strings.TrimSpace(req.ProjectID), Query: strings.TrimSpace(req.Query),
		Locale: loc, Headless: req.Headless,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toAgentSessionDTO(sess))
}

func (s *Server) handleGetAgentSession(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	sess, err := st.GetAgentSession(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toAgentSessionDTO(sess))
}

func (s *Server) handleAgentSessionAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || strings.TrimSpace(id) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown agent session action", nil)
		return
	}
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "acp manager unavailable", nil)
		return
	}
	switch action {
	case "prompt":
		var req apitypes.AgentPromptRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		if strings.TrimSpace(req.Locale) == "" {
			req.Locale = requestLocale(r)
		}
		if runID, handled, err := s.steerOpenResearch(r.Context(), id, req.Prompt); handled || err != nil {
			s.writeSteered(w, r, id, runID, err)
			return
		}
		turn, err := s.acpMgr.Submit(r.Context(), id, req, nil)
		sess, msg, queued := turn.Session, turn.Message, turn.Async
		if err != nil && msg == nil {
			WriteError(w, err)
			return
		}
		resp := apitypes.AgentPromptResponse{Session: toAgentSessionDTO(sess), Queued: queued, RunID: turn.RunID, TurnID: turn.TurnID, QueuedCount: turn.QueuedCount}
		if queued {
			resp.JobID = sess.ID
		}
		if msg != nil {
			mDTO := toAgentMessageDTO(*msg)
			resp.Message = &mDTO
			resp.RunID = msg.RunID
		}
		status := http.StatusOK
		if queued {
			status = http.StatusAccepted
		}
		WriteJSON(w, status, resp)
	case "redirect":
		s.handleRedirectAgentSession(w, r, id)
	case "resume":
		queue, err := s.acpMgr.Resume(r.Context(), id)
		s.writeQueue(w, queue, err)
	case "rewind":
		s.handleRewindAgentSession(w, r, id)
	case "cancel":
		s.handleStopAgentSession(w, r, id)
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown agent session action", nil)
	}
}

// handleStopAgentSession stops what works in a conversation: its research run, or else its turn. It answers
// with the conversation.
func (s *Server) handleStopAgentSession(w http.ResponseWriter, r *http.Request, id string) {
	var req apitypes.CancelRunRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	handled, err := s.cancelOpenResearch(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	var sess domain.AgentSession
	if !handled {
		sess, err = s.acpMgr.StopSession(r.Context(), id, req.Queue)
	} else {
		st, ok := s.storeOrErr(w)
		if !ok {
			return
		}
		if req.Queue {
			err = s.acpMgr.DropQueued(r.Context(), id)
		}
		if err == nil {
			sess, err = st.GetAgentSession(r.Context(), id)
		}
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toAgentSessionDTO(sess))
}

// handleRedirectAgentSession sends a message that takes the place of the running turn.
func (s *Server) handleRedirectAgentSession(w http.ResponseWriter, r *http.Request, id string) {
	var req apitypes.AgentPromptRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Locale) == "" {
		req.Locale = requestLocale(r)
	}
	if runID, handled, err := s.steerOpenResearch(r.Context(), id, req.Prompt); handled || err != nil {
		s.writeSteered(w, r, id, runID, err)
		return
	}
	turn, err := s.acpMgr.Redirect(r.Context(), id, req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusAccepted, apitypes.AgentPromptResponse{
		Session: toAgentSessionDTO(turn.Session), Queued: true, JobID: turn.Session.ID,
		RunID: turn.RunID, TurnID: turn.TurnID, QueuedCount: turn.QueuedCount,
	})
}

// handleRewindAgentSession takes a conversation back to before one of its messages.
func (s *Server) handleRewindAgentSession(w http.ResponseWriter, r *http.Request, id string) {
	var req apitypes.RewindSessionRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.MessageID) == "" {
		refuse(w, r, "请指定要回到哪一条消息。", "Choose the message to go back to.")
		return
	}
	sess, removed, err := s.acpMgr.Rewind(r.Context(), id, strings.TrimSpace(req.MessageID))
	if err != nil {
		WriteError(w, err)
		return
	}
	resp := apitypes.RewindSessionResponse{Session: toAgentSessionDTO(sess), Removed: len(removed)}
	for _, m := range removed {
		if m.Role == "user" {
			resp.Prompt = m.ContentMarkdown
			break
		}
	}
	WriteJSON(w, http.StatusOK, resp)
}
