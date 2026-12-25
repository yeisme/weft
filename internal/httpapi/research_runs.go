package httpapi

import (
	"context"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func (s *Server) registerResearchRunRoutes(m *http.ServeMux) {
	m.HandleFunc("POST /api/v1/research/runs", s.handleStartResearchRun)
	m.HandleFunc("GET /api/v1/research/runs", s.handleListResearchRuns)
	m.HandleFunc("GET /api/v1/research/runs/{id}", s.handleGetResearchRun)
	m.HandleFunc("POST /api/v1/research/runs/{id}", s.handleResearchRunAction)
	m.HandleFunc("DELETE /api/v1/research/runs/{id}", s.handleDeleteResearchRun)
	m.HandleFunc("GET /api/v1/research/settings", s.handleGetResearchSettings)
	m.HandleFunc("PUT /api/v1/research/settings", s.handlePutResearchSettings)
}

func toResearchRunDTO(r domain.ResearchRun) apitypes.ResearchRunDTO {
	links := make([]apitypes.ResearchLinkDTO, len(r.Links))
	for i, v := range r.Links {
		links[i] = apitypes.ResearchLinkDTO{URL: v.URL, Title: v.Title, Host: v.Host, Icon: v.Icon, AssetID: v.AssetID, Status: v.Status, Notice: v.Notice}
	}
	sources := make([]apitypes.ResearchRunSourceDTO, len(r.Sources))
	for i, v := range r.Sources {
		sources[i] = apitypes.ResearchRunSourceDTO{N: v.N, URL: v.URL, Title: v.Title, Site: v.Site, From: v.From, Status: v.Status, Excerpt: v.Excerpt, FetchedAt: v.FetchedAt}
	}
	points := make([]apitypes.ResearchPointDTO, len(r.Report.Points))
	for i, v := range r.Report.Points {
		points[i] = apitypes.ResearchPointDTO{Text: v.Text, Sources: v.Sources, Inferred: v.Inferred}
	}
	var report *apitypes.ResearchReportDTO
	if r.Report.Headline != "" {
		report = &apitypes.ResearchReportDTO{Headline: r.Report.Headline, Points: points, Gaps: r.Report.Gaps, Next: r.Report.Next, Markdown: r.Report.Markdown, By: r.Report.By}
	}
	sug := make([]apitypes.ResearchSuggestionDTO, len(r.Suggestions))
	for i, v := range r.Suggestions {
		sug[i] = apitypes.ResearchSuggestionDTO{ID: v.ID, Kind: v.Kind, Title: v.Title, Detail: v.Detail, AssetIDs: v.AssetIDs, Payload: v.Payload, State: v.State}
	}
	return apitypes.ResearchRunDTO{ID: r.ID, SessionID: r.SessionID, Origin: string(r.Origin), Title: r.Title, Question: r.Question, AgentID: r.AgentID, Model: r.Model, Status: string(r.Status), Phase: string(r.Phase), Note: r.Note, Links: links, Sources: sources, Report: report, Suggestions: sug, Limits: apitypes.ResearchLimitsDTO{MaxPages: r.Limits.MaxPages, MaxSearches: r.Limits.MaxSearches, MaxMinutes: r.Limits.MaxMinutes}, Error: r.Error, Read: !r.ReadAt.IsZero(), CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt}
}
func (s *Server) handleStartResearchRun(w http.ResponseWriter, r *http.Request) {
	if s.linkRunner == nil {
		WriteError(w, domain.NewError(domain.ErrDaemonRequired, "research runner unavailable"))
		return
	}
	var req apitypes.StartResearchRunRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	run, merged, err := s.linkRunner.Start(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusAccepted, apitypes.StartResearchRunResponse{Run: toResearchRunDTO(run), Merged: merged})
}
func (s *Server) handleListResearchRuns(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	items, err := st.ListResearchRuns(r.Context(), store.ResearchRunFilter{Status: q.Get("status"), AssetID: q.Get("asset_id"), SessionID: q.Get("session_id"), Unread: q.Get("unread") != "" && q.Get("unread") != "0", Limit: limit})
	if err != nil {
		WriteError(w, err)
		return
	}
	out := make([]apitypes.ResearchRunDTO, len(items))
	active, unread := 0, 0
	for i, v := range items {
		out[i] = toResearchRunDTO(v)
		if v.Status.Open() {
			active++
		}
		if v.ReadAt.IsZero() {
			unread++
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.ListResearchRunsResponse{Items: out, Unread: unread, Active: active})
}
func (s *Server) handleGetResearchRun(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	v, err := st.GetResearchRun(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toResearchRunDTO(v))
}
func (s *Server) handleCancelResearchRun(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	v, err := st.GetResearchRun(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.linkRunner != nil {
		_, _ = s.linkRunner.CancelSession(r.Context(), v.SessionID)
	}
	v.Status = domain.ResearchRunCancelled
	v.Phase = domain.ResearchPhaseFinished
	v.FinishedAt = time.Now().UTC()
	_ = st.SaveResearchRun(context.WithoutCancel(r.Context()), v)
	WriteJSON(w, http.StatusOK, toResearchRunDTO(v))
}
func (s *Server) handleSteerResearchRun(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.SteerResearchRunRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	v, err := st.GetResearchRun(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.linkRunner != nil {
		_, _, _ = s.linkRunner.SteerSession(r.Context(), v.SessionID, req.Text)
	}
	v.Question = strings.TrimSpace(v.Question + "\n" + req.Text)
	_ = st.SaveResearchRun(context.WithoutCancel(r.Context()), v)
	WriteJSON(w, http.StatusOK, toResearchRunDTO(v))
}
func (s *Server) handleRetryResearchRun(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	v, err := st.GetResearchRun(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	v.Status = domain.ResearchRunQueued
	v.Phase = domain.ResearchPhaseQueued
	v.Error = ""
	_ = st.SaveResearchRun(r.Context(), v)
	if s.linkRunner != nil {
		if resumed, retryErr := s.linkRunner.RetryRun(r.Context(), v.ID); retryErr == nil {
			v = resumed
		} else {
			WriteError(w, retryErr)
			return
		}
	}
	WriteJSON(w, http.StatusAccepted, apitypes.StartResearchRunResponse{Run: toResearchRunDTO(v)})
}
func (s *Server) handleMarkResearchRun(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.MarkResearchRunRead(r.Context(), r.PathValue("id")); err != nil {
		WriteError(w, err)
		return
	}
	v, err := st.GetResearchRun(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toResearchRunDTO(v))
}
func (s *Server) handleDeleteResearchRun(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeleteResearchRun(r.Context(), r.PathValue("id")); err != nil {
		WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
func (s *Server) handleGetResearchSettings(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	v, err := st.GetResearchSettings(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.ResearchSettingsDTO{Auto: v.Auto, AgentID: v.AgentID, ProviderID: v.ProviderID, Model: v.Model, Limits: apitypes.ResearchLimitsDTO{MaxPages: v.Limits.MaxPages, MaxSearches: v.Limits.MaxSearches, MaxMinutes: v.Limits.MaxMinutes}})
}
func (s *Server) handlePutResearchSettings(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.ResearchSettingsDTO
	if !decodeOrErr(w, r, &req) {
		return
	}
	v, err := st.SaveResearchSettings(r.Context(), domain.ResearchSettings{Auto: req.Auto, AgentID: req.AgentID, ProviderID: req.ProviderID, Model: req.Model, Limits: domain.ResearchLimits{MaxPages: req.Limits.MaxPages, MaxSearches: req.Limits.MaxSearches, MaxMinutes: req.Limits.MaxMinutes}})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.ResearchSettingsDTO{Auto: v.Auto, AgentID: v.AgentID, ProviderID: v.ProviderID, Model: v.Model, Limits: apitypes.ResearchLimitsDTO{MaxPages: v.Limits.MaxPages, MaxSearches: v.Limits.MaxSearches, MaxMinutes: v.Limits.MaxMinutes}})
}

func (s *Server) steerOpenResearch(ctx context.Context, sessionID, text string) (runID string, handled bool, err error) {
	if s.linkRunner == nil {
		return "", false, nil
	}
	run, handled, err := s.linkRunner.SteerSession(ctx, sessionID, text)
	return run.ID, handled, err
}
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

func (s *Server) handleResearchRunAction(w http.ResponseWriter, r *http.Request) {
	id, action, ok := strings.Cut(r.PathValue("id"), ":")
	if !ok {
		writeErrorCode(w, domain.ErrNotFound, "unknown research run action", nil)
		return
	}
	r.SetPathValue("id", id)
	switch action {
	case "cancel":
		s.handleCancelResearchRun(w, r)
	case "steer":
		s.handleSteerResearchRun(w, r)
	case "retry":
		s.handleRetryResearchRun(w, r)
	case "mark-read":
		s.handleMarkResearchRun(w, r)
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown research run action", nil)
	}
}
