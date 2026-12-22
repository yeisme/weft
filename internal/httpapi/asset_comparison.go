package httpapi

import (
	"encoding/json"
	"net/http"
)

func (s *Server) handleAgentAssetComparison(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var args json.RawMessage
	if !decodeOrErr(w, r, &args) {
		return
	}
	session, err := s.acpMgr.CompareAssets(r.Context(), args)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toAgentSessionDTO(session))
}
