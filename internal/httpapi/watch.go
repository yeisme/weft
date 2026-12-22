package httpapi

import (
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/watch"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) watchOrErr(w http.ResponseWriter) (*watch.Service, bool) {
	if s.watcher == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "watch folder service unavailable", nil)
		return nil, false
	}
	return s.watcher, true
}

func (s *Server) handleListWatchFolders(w http.ResponseWriter, r *http.Request) {
	if !s.requirePrimaryAuth(w, r) {
		return
	}
	ws, ok := s.watchOrErr(w)
	if !ok {
		return
	}
	rules, err := ws.Config().List()
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.WatchFolderConfigDTO, len(rules))
	for i, rule := range rules {
		items[i] = rule.ToDTO()
	}
	w.Header().Set("Cache-Control", "no-store")
	WriteJSON(w, http.StatusOK, apitypes.ListWatchFoldersResponse{Items: items})
}

func (s *Server) handleAddWatchFolder(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	if !s.requirePrimaryAuth(w, r) {
		return
	}
	ws, ok := s.watchOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateWatchFolderRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	rule, err := ws.Config().Add(watch.AddRuleInput{
		Path:         req.Path,
		CollectionID: req.CollectionID,
		Tags:         req.Tags,
		Stage:        req.Stage,
		Recursive:    req.Recursive,
		Enabled:      req.Enabled,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	WriteJSON(w, http.StatusCreated, rule.ToDTO())
}

func (s *Server) handlePatchWatchFolder(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	if !s.requirePrimaryAuth(w, r) {
		return
	}
	ws, ok := s.watchOrErr(w)
	if !ok {
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	var req apitypes.UpdateWatchFolderRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	enabled := req.Enabled
	if enabled == nil && req.Paused != nil {
		v := !*req.Paused
		enabled = &v
	}
	rule, err := ws.Config().Update(id, watch.UpdateRulePatch{
		CollectionID: req.CollectionID,
		Tags:         req.Tags,
		Stage:        req.Stage,
		Recursive:    req.Recursive,
		Enabled:      enabled,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	WriteJSON(w, http.StatusOK, rule.ToDTO())
}

func (s *Server) handleDeleteWatchFolder(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	if !s.requirePrimaryAuth(w, r) {
		return
	}
	ws, ok := s.watchOrErr(w)
	if !ok {
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	removed, err := ws.Config().Remove(id)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true, "id": removed.ID})
}

func (s *Server) handleWatchFolderAction(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	if !s.requirePrimaryAuth(w, r) {
		return
	}
	id, action, hasColon := strings.Cut(strings.TrimSpace(r.PathValue("id")), ":")
	if !hasColon || id == "" || action != "scan" {
		writeErrorCode(w, domain.ErrNotFound, "unknown watch folder action", nil)
		return
	}
	ws, ok := s.watchOrErr(w)
	if !ok {
		return
	}
	res, err := ws.ScanRule(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	if res.Ingested > 0 {
		s.invalidateCacheDomains(assetMutationDomains...)
	}
	WriteJSON(w, http.StatusOK, res)
}
