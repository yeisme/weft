package httpapi

import (
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpclient"
)

func (s *Server) handleListMCPClientPresets(w http.ResponseWriter, _ *http.Request) {
	items := mcpclient.BuiltinPresets()
	WriteJSON(w, http.StatusOK, map[string]any{
		"items": items,
		"total": len(items),
	})
}

func (s *Server) handleListMCPClients(w http.ResponseWriter, _ *http.Request) {
	if s.mcpClients == nil {
		WriteJSON(w, http.StatusOK, map[string]any{"items": []mcpclient.ServerConfig{}, "total": 0})
		return
	}
	items, err := s.mcpClients.Store().List()
	if err != nil {
		WriteError(w, err)
		return
	}
	if items == nil {
		items = []mcpclient.ServerConfig{}
	}
	WriteJSON(w, http.StatusOK, map[string]any{
		"items": items,
		"total": len(items),
	})
}

func (s *Server) handleUpsertMCPClient(w http.ResponseWriter, r *http.Request) {
	if s.mcpClients == nil {
		WriteError(w, domain.NewError(domain.ErrDaemonRequired, "mcp client manager unavailable"))
		return
	}
	var req mcpclient.UpsertRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	cfg, err := s.mcpClients.Store().Upsert(req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.mcpClients.InvalidateCache(cfg.ID)
	WriteJSON(w, http.StatusOK, cfg)
}

func (s *Server) handleDeleteMCPClient(w http.ResponseWriter, r *http.Request) {
	if s.mcpClients == nil {
		WriteError(w, domain.NewError(domain.ErrDaemonRequired, "mcp client manager unavailable"))
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "server id is required"))
		return
	}
	if err := s.mcpClients.Store().Delete(id); err != nil {
		WriteError(w, err)
		return
	}
	s.mcpClients.InvalidateCache(id)
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true, "id": id})
}

func (s *Server) handleTestMCPClient(w http.ResponseWriter, r *http.Request) {
	if s.mcpClients == nil {
		WriteError(w, domain.NewError(domain.ErrDaemonRequired, "mcp client manager unavailable"))
		return
	}
	raw := strings.TrimSpace(r.PathValue("id"))
	id := strings.TrimSuffix(raw, ":test")
	if id == "" {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "server id is required"))
		return
	}
	report := s.mcpClients.TestServer(r.Context(), id)
	status := http.StatusOK
	if !report.OK && strings.Contains(report.Error, "not found") {
		status = http.StatusNotFound
	}
	WriteJSON(w, status, report)
}
