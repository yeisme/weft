package httpapi

import (
	"github.com/yeisme/weft/internal/domain"
	api "github.com/yeisme/weft/pkg/apitypes"
	"net/http"
	"strings"
)

func (s *Server) registerACPSessions() {
	m := s.mux
	m.HandleFunc("POST /api/v1/agent/asset-comparison", s.handleAgentAssetComparison)
	m.HandleFunc("GET /api/v1/acp/sessions", s.handleListAgentSessions)
	m.HandleFunc("POST /api/v1/acp/sessions", s.handleCreateAgentSession)
	m.HandleFunc("GET /api/v1/acp/sessions/{id}", s.handleGetAgentSession)
	m.HandleFunc("POST /api/v1/acp/sessions/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, ok := strings.CutSuffix(r.PathValue("id"), ":prompt")
		preview := false
		if !ok {
			id, preview = strings.CutSuffix(r.PathValue("id"), ":preview")
		}
		if !ok && !preview {
			s.handleAgentSessionAction(w, r)
			return
		}
		if s.acpMgr == nil {
			writeErrorCode(w, domain.ErrDaemonRequired, "agent manager unavailable", nil)
			return
		}
		var req api.AgentPromptRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		if req.Locale == "" {
			req.Locale = requestLocale(r)
		}
		if preview {
			value, err := s.acpMgr.PreviewHistory(r.Context(), id, req)
			if err != nil {
				WriteError(w, err)
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			WriteJSON(w, http.StatusOK, value)
			return
		}
		if runID, handled, err := s.steerOpenResearch(r.Context(), id, req.Prompt); handled || err != nil {
			s.writeSteered(w, r, id, runID, err)
			return
		}
		turn, err := s.acpMgr.Submit(r.Context(), id, req, nil)
		if err != nil && turn.Message == nil {
			WriteError(w, err)
			return
		}
		out := api.AgentPromptResponse{Session: toAgentSessionDTO(turn.Session), TurnID: turn.TurnID, RunID: turn.RunID, Queued: turn.Queued, QueuedCount: turn.QueuedCount}
		if turn.Message != nil {
			msg := toAgentMessageDTO(*turn.Message)
			out.Message = &msg
			out.RunID = msg.RunID
		}
		status := 200
		if turn.Async {
			status = 202
		}
		if !req.Async && turn.Session.Headless {
			out.Queued = true
			out.JobID = id
		}
		WriteJSON(w, status, out)
	})
}
