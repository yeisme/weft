package httpapi

import (
	"context"
	"net/http"

	"github.com/yeisme/weft/pkg/apitypes"
)

// registerResearchRunRoutes serves the routes listed in pkg/apitypes/research_runs.go.
//
// TODO(lane links)
func (s *Server) registerResearchRunRoutes(_ *http.ServeMux) {}

// steerOpenResearch hands a message to the research run that is open in its conversation, if there is one. The prompt
// routes ask this first, because such a conversation has no turn of its own to queue the message behind.
func (s *Server) steerOpenResearch(ctx context.Context, sessionID, text string) (runID string, handled bool, err error) {
	if s.linkRunner == nil {
		return "", false, nil
	}
	run, handled, err := s.linkRunner.SteerSession(ctx, sessionID, text)
	return run.ID, handled, err
}

// writeSteered answers a prompt that went to a research run instead of a turn.
func (s *Server) writeSteered(w http.ResponseWriter, r *http.Request, sessionID, runID string, err error) {
	if err != nil {
		WriteError(w, err)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	sess, err := st.GetAgentSession(r.Context(), sessionID)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusAccepted, apitypes.AgentPromptResponse{Session: toAgentSessionDTO(sess), Queued: true, RunID: runID})
}
