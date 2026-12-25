package httpapi

import (
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// registerAgentActivityRoutes serves the routes listed in pkg/apitypes/agent_activity.go.
//
// TODO(lane runs)
func (s *Server) registerAgentActivityRoutes(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/agent/activity", s.handleAgentActivity)
	m.HandleFunc("POST /api/v1/agent/activity:mark-read", s.handleMarkActivityRead)
	m.HandleFunc("GET /api/v1/agent/sessions/{id}/queue", s.handleAgentQueue)
	m.HandleFunc("PATCH /api/v1/agent/sessions/{id}/queue/{turn_id}", s.handlePatchAgentQueue)
	m.HandleFunc("DELETE /api/v1/agent/sessions/{id}/queue/{turn_id}", s.handleDeleteAgentQueue)
}

func (s *Server) handleAgentQueue(w http.ResponseWriter, r *http.Request) {
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "agent manager unavailable", nil)
		return
	}
	items, paused, err := s.acpMgr.Queue(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.AgentQueueResponse{Items: items, Paused: paused})
}
func (s *Server) handlePatchAgentQueue(w http.ResponseWriter, r *http.Request) {
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "agent manager unavailable", nil)
		return
	}
	var req apitypes.PatchQueuedTurnRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if err := s.acpMgr.UpdateQueued(r.Context(), r.PathValue("id"), r.PathValue("turn_id"), req.Prompt); err != nil {
		WriteError(w, err)
		return
	}
	items, paused, err := s.acpMgr.Queue(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.AgentQueueResponse{Items: items, Paused: paused})
}
func (s *Server) handleDeleteAgentQueue(w http.ResponseWriter, r *http.Request) {
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "agent manager unavailable", nil)
		return
	}
	if err := s.acpMgr.RemoveQueued(r.Context(), r.PathValue("id"), r.PathValue("turn_id")); err != nil {
		WriteError(w, err)
		return
	}
	items, paused, err := s.acpMgr.Queue(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.AgentQueueResponse{Items: items, Paused: paused})
}

func toAgentUsageDTO(u *domain.AgentUsage) *apitypes.AgentUsageDTO {
	if u == nil || !u.Reported {
		return nil
	}
	return &apitypes.AgentUsageDTO{InputTokens: u.InputTokens, OutputTokens: u.OutputTokens, CachedTokens: u.CachedTokens, CostUSD: u.CostUSD}
}

func (s *Server) handleAgentActivity(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	rows, active, unread, err := st.ListAgentActivity(r.Context(), limit, parseActivityBefore(r.URL.Query().Get("before")))
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.AgentActivityItemDTO, 0, len(rows))
	for _, row := range rows {
		items = append(items, apitypes.AgentActivityItemDTO{ID: row.ID, Kind: row.Kind, Title: firstActivityLine(row.Title), Status: row.Status, Phase: row.Phase, Note: firstActivityLine(row.Note), SessionID: row.SessionID, AgentID: row.AgentID, AgentSlug: row.AgentSlug, AgentName: row.AgentName, AssetIDs: row.AssetIDs, NeedsYou: row.NeedsYou, Read: row.Read, Usage: toAgentUsageDTO(row.Usage), Error: row.Error, DurationMS: row.DurationMS, CreatedAt: row.CreatedAt, FinishedAt: row.FinishedAt})
	}
	sort.SliceStable(items, func(i, j int) bool {
		oi, oj := items[i].Status, items[j].Status
		oiOpen := oi == "queued" || oi == "running"
		ojOpen := oj == "queued" || oj == "running"
		if oiOpen != ojOpen {
			return oiOpen
		}
		return items[i].CreatedAt.After(items[j].CreatedAt)
	})
	WriteJSON(w, http.StatusOK, apitypes.AgentActivityResponse{Items: items, Active: active, Unread: unread})
}

func (s *Server) handleMarkActivityRead(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.MarkActivityReadRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if err := st.MarkActivityRead(r.Context(), req.IDs, req.All); err != nil {
		WriteError(w, err)
		return
	}
	rows, active, unread, err := st.ListAgentActivity(r.Context(), 50, time.Time{})
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.AgentActivityItemDTO, 0, len(rows))
	for _, row := range rows {
		items = append(items, apitypes.AgentActivityItemDTO{ID: row.ID, Kind: row.Kind, Title: firstActivityLine(row.Title), Status: row.Status, Phase: row.Phase, Read: row.Read, CreatedAt: row.CreatedAt, FinishedAt: row.FinishedAt, Usage: toAgentUsageDTO(row.Usage)})
	}
	WriteJSON(w, http.StatusOK, apitypes.AgentActivityResponse{Items: items, Active: active, Unread: unread})
}

func firstActivityLine(v string) string {
	return strings.TrimSpace(strings.SplitN(strings.ReplaceAll(v, "\r\n", "\n"), "\n", 2)[0])
}
func parseActivityBefore(v string) time.Time {
	t, _ := time.Parse(time.RFC3339Nano, strings.TrimSpace(v))
	return t
}

// activeWork counts what would be lost if the daemon stopped now.
func (s *Server) activeWork() int { return s.acpMgr.ActiveTurns() + s.linkRunner.Active() }
