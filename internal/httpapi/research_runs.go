package httpapi

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/research"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// registerResearchRunRoutes serves the routes listed in pkg/apitypes/research_runs.go.
func (s *Server) registerResearchRunRoutes(m *http.ServeMux) {
	m.HandleFunc("POST /api/v1/research/runs", s.handleStartResearchRun)
	m.HandleFunc("GET /api/v1/research/runs", s.handleListResearchRuns)
	m.HandleFunc("GET /api/v1/research/runs/{id}", s.handleGetResearchRun)
	m.HandleFunc("POST /api/v1/research/runs/{id}", s.handleResearchRunAction) // {id}:cancel and the other actions
	m.HandleFunc("DELETE /api/v1/research/runs/{id}", s.handleDeleteResearchRun)
	m.HandleFunc("GET /api/v1/research/settings", s.handleGetResearchSettings)
	m.HandleFunc("PUT /api/v1/research/settings", s.handlePutResearchSettings)
}

// researchForWriting is researchOrErr for the routes that change something.
func (s *Server) researchForWriting(w http.ResponseWriter) (*research.LinkRunner, bool) {
	if !s.requireWritable(w) {
		return nil, false
	}
	return s.researchOrErr(w)
}

// researchOrErr gives the runner, or answers that research cannot run here.
func (s *Server) researchOrErr(w http.ResponseWriter) (*research.LinkRunner, bool) {
	if s.linkRunner == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "research from links is not available", nil)
		return nil, false
	}
	return s.linkRunner, true
}

// researchRunDTO adds the name of the Agent that did the work.
func (s *Server) researchRunDTO(ctx context.Context, st *store.Store, run domain.ResearchRun, names map[string]string) apitypes.ResearchRunDTO {
	out := research.RunDTO(run)
	if run.AgentID == "" {
		return out
	}
	name, ok := names[run.AgentID]
	if !ok {
		if ag, err := st.GetACPAgent(ctx, run.AgentID); err == nil {
			name = ag.Name
		}
		if names != nil {
			names[run.AgentID] = name
		}
	}
	out.AgentName = name
	return out
}

func (s *Server) writeResearchRun(w http.ResponseWriter, r *http.Request, run domain.ResearchRun, err error) {
	if err != nil {
		WriteError(w, err)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	WriteJSON(w, http.StatusOK, s.researchRunDTO(r.Context(), st, run, nil))
}

func (s *Server) handleStartResearchRun(w http.ResponseWriter, r *http.Request) {
	runner, ok := s.researchForWriting(w)
	if !ok {
		return
	}
	var req apitypes.StartResearchRunRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Locale) == "" {
		req.Locale = requestLocale(r)
	}
	run, merged, err := runner.Start(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	WriteJSON(w, http.StatusAccepted, apitypes.StartResearchRunResponse{Run: s.researchRunDTO(r.Context(), st, run, nil), Merged: merged})
}

func (s *Server) handleListResearchRuns(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	items, err := st.ListResearchRuns(r.Context(), store.ResearchRunFilter{
		Status: q.Get("status"), AssetID: q.Get("asset_id"), SessionID: q.Get("session_id"),
		Unread: q.Get("unread") != "" && q.Get("unread") != "0", Limit: limit,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	unread, active, err := st.CountResearchRuns(r.Context()) // of all runs, not only the ones listed
	if err != nil {
		WriteError(w, err)
		return
	}
	names := map[string]string{}
	out := apitypes.ListResearchRunsResponse{Items: []apitypes.ResearchRunDTO{}, Unread: unread, Active: active}
	for _, run := range items {
		out.Items = append(out.Items, s.researchRunDTO(r.Context(), st, run, names))
	}
	WriteJSON(w, http.StatusOK, out)
}

func (s *Server) handleGetResearchRun(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	run, err := st.GetResearchRun(r.Context(), r.PathValue("id"))
	s.writeResearchRun(w, r, run, err)
}

func (s *Server) handleResearchRunAction(w http.ResponseWriter, r *http.Request) {
	id, action, ok := strings.Cut(r.PathValue("id"), ":")
	if !ok || id == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown research run action", nil)
		return
	}
	runner, available := s.researchForWriting(w)
	if !available {
		return
	}
	switch action {
	case "cancel":
		run, err := runner.Cancel(r.Context(), id)
		s.writeResearchRun(w, r, run, err)
	case "steer":
		var req apitypes.SteerResearchRunRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		run, err := runner.Steer(r.Context(), id, req.Text)
		s.writeResearchRun(w, r, run, err)
	case "retry":
		run, err := runner.Retry(r.Context(), id)
		if err != nil {
			WriteError(w, err)
			return
		}
		st, ok := s.storeOrErr(w)
		if !ok {
			return
		}
		WriteJSON(w, http.StatusAccepted, apitypes.StartResearchRunResponse{Run: s.researchRunDTO(r.Context(), st, run, nil)})
	case "mark-read":
		st, ok := s.storeOrErr(w)
		if !ok {
			return
		}
		if err := st.MarkResearchRunRead(r.Context(), id); err != nil {
			WriteError(w, err)
			return
		}
		run, err := st.GetResearchRun(r.Context(), id)
		s.writeResearchRun(w, r, run, err)
	case "apply", "dismiss":
		var req apitypes.DecideResearchRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		decide := runner.Dismiss
		if action == "apply" {
			decide = runner.Apply
		}
		run, err := decide(r.Context(), id, req.SuggestionIDs)
		if action == "apply" { // tags, folders and cards may have changed, also when only some suggestions could be applied
			s.invalidateCacheDomains(vaultWideMutationDomains...)
		}
		s.writeResearchRun(w, r, run, err)
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown research run action", nil)
	}
}

func (s *Server) handleDeleteResearchRun(w http.ResponseWriter, r *http.Request) {
	runner, ok := s.researchForWriting(w)
	if !ok {
		return
	}
	if err := runner.Delete(r.Context(), r.PathValue("id")); err != nil {
		WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleGetResearchSettings(w http.ResponseWriter, r *http.Request) {
	runner, ok := s.researchOrErr(w)
	if !ok {
		return
	}
	v, err := runner.Settings(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, v)
}

func (s *Server) handlePutResearchSettings(w http.ResponseWriter, r *http.Request) {
	runner, ok := s.researchForWriting(w)
	if !ok {
		return
	}
	var req apitypes.ResearchSettingsDTO
	if !decodeOrErr(w, r, &req) {
		return
	}
	v, err := runner.SaveSettings(r.Context(), req, requestLocale(r))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, v)
}

// researchReportHits are the reports of research from links that hold every term, newest first. Search shows them beside
// the digests of watches.
func researchReportHits(ctx context.Context, st *store.Store, terms []string) ([]apitypes.SearchHitDTO, error) {
	runs, err := st.ListResearchRuns(ctx, store.ResearchRunFilter{Limit: 200})
	if err != nil {
		return nil, err
	}
	var hits []apitypes.SearchHitDTO
	for _, run := range runs {
		report := run.Report
		if report.Headline == "" {
			continue
		}
		var haystack strings.Builder
		haystack.WriteString(report.Headline + " " + report.Markdown + " " + run.Title + " " + run.Question)
		for _, source := range run.Sources {
			haystack.WriteString(" " + source.Title + " " + source.URL)
		}
		matched, ok := matchTermsAll(terms, haystack.String())
		if !ok {
			continue
		}
		points := make([]string, 0, len(report.Points))
		for _, p := range report.Points {
			points = append(points, p.Text)
		}
		route, assetID := "/library", ""
		for _, link := range run.Links {
			if link.AssetID != "" {
				assetID = link.AssetID
				route += "?asset=" + url.QueryEscape(assetID) + "&research=" + url.QueryEscape(run.ID)
				break
			}
		}
		mode := "acp_agent" // the two names Studio already has words for
		if report.By == "weft" {
			mode = "offline_digest"
		}
		hits = append(hits, apitypes.SearchHitDTO{
			EntityKind: "digest", ID: run.ID, Title: SanitizeString(report.Headline),
			Snippet: makeSearchSnippet(strings.Join(points, " · "), terms, 160), MatchedTerms: matched, Route: route,
			Meta: map[string]any{
				"research_run_id": run.ID, "session_id": run.SessionID, "target_kind": "asset", "target_id": assetID,
				"provider_mode": mode, "unread": run.ReadAt.IsZero(),
			},
		})
	}
	return hits, nil
}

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
