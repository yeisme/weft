package httpapi

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func toAutomationRuleDTO(r domain.AutomationRule) apitypes.AutomationRuleDTO {
	cfg := r.ActionConfig
	if cfg == nil {
		cfg = map[string]any{}
	}
	return apitypes.AutomationRuleDTO{
		ID: r.ID, Slug: r.Slug, Name: r.Name, Description: r.Description,
		TriggerEvent: r.TriggerEvent, FilterQuery: r.FilterQuery,
		ActionKind: string(r.ActionKind), ActionConfig: cfg,
		SourceFile: r.SourceFile, Enabled: r.Enabled, Builtin: r.Builtin,
		RunCount: r.RunCount, LastRunAt: r.LastRunAt,
		CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func toAutomationRunDTO(r domain.AutomationRun) apitypes.AutomationRunDTO {
	return apitypes.AutomationRunDTO{
		ID: r.ID, RuleID: r.RuleID, RuleName: r.RuleName,
		TriggerEvent: r.TriggerEvent, TriggerRef: r.TriggerRef,
		Status: r.Status, Summary: r.Summary, DurationMS: r.DurationMS,
		CreatedAt: r.CreatedAt,
	}
}

func (s *Server) handleListEngineRules(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	list, err := st.ListAutomationRules(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.AutomationRuleDTO, len(list))
	for i, rule := range list {
		items[i] = toAutomationRuleDTO(rule)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListAutomationRulesResponse{Items: items})
}

func (s *Server) handleCreateEngineRule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateAutomationRuleRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	enabled := false
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	saved, err := st.SaveAutomationRule(r.Context(), domain.AutomationRule{
		Slug: req.Slug, Name: req.Name, Description: req.Description,
		TriggerEvent: req.TriggerEvent, FilterQuery: req.FilterQuery,
		ActionKind: domain.AutomationRuleActionKind(req.ActionKind), ActionConfig: req.ActionConfig,
		Enabled: enabled,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toAutomationRuleDTO(saved))
}

func (s *Server) handlePatchEngineRule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	cur, err := st.GetAutomationRule(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	var req apitypes.PatchAutomationRuleRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if req.Name != nil {
		cur.Name = *req.Name
	}
	if req.Description != nil {
		cur.Description = *req.Description
	}
	if req.TriggerEvent != nil {
		cur.TriggerEvent = *req.TriggerEvent
	}
	if req.FilterQuery != nil {
		cur.FilterQuery = *req.FilterQuery
	}
	if req.ActionKind != nil {
		cur.ActionKind = domain.AutomationRuleActionKind(*req.ActionKind)
	}
	if req.ActionConfig != nil {
		cur.ActionConfig = req.ActionConfig
	}
	if req.Enabled != nil {
		cur.Enabled = *req.Enabled
	}
	saved, err := st.SaveAutomationRule(r.Context(), cur)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toAutomationRuleDTO(saved))
}

func (s *Server) handleDeleteEngineRule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteAutomationRule(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleEngineRuleAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || action != "test" || strings.TrimSpace(id) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown rule action", nil)
		return
	}
	if s.autoEng == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "automation engine unavailable", nil)
		return
	}
	res, err := s.autoEng.TestRule(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleListEngineRuns(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	runs, err := st.ListAutomationRuns(r.Context(), r.URL.Query().Get("rule_id"), limit)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.AutomationRunDTO, len(runs))
	for i, run := range runs {
		items[i] = toAutomationRunDTO(run)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListAutomationRunsResponse{Items: items})
}

func (s *Server) handleEngineReload(w http.ResponseWriter, r *http.Request) {
	if s.autoEng == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "automation engine unavailable", nil)
		return
	}
	res, err := s.autoEng.Reload(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}
