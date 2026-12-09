package httpapi

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func toResearchWatchDTO(w domain.ResearchWatch) apitypes.ResearchWatchDTO {
	return apitypes.ResearchWatchDTO{
		ID:          w.ID,
		TargetKind:  string(w.TargetKind),
		TargetID:    w.TargetID,
		Name:        SanitizeString(w.Name),
		URLs:        nonNilStrs(w.URLs),
		Keywords:    nonNilStrs(w.Keywords),
		Prompt:      w.Prompt,
		Schedule:    string(w.Schedule),
		AgentID:     w.AgentID,
		Enabled:     w.Enabled,
		LastRunAt:   w.LastRunAt,
		NextRunAt:   w.NextRunAt,
		LastStatus:  string(w.LastStatus),
		LastError:   SanitizeString(w.LastError),
		UnreadCount: w.UnreadCount,
		CreatedAt:   w.CreatedAt,
		UpdatedAt:   w.UpdatedAt,
	}
}

func toResearchDigestDTO(d domain.ResearchDigest) apitypes.ResearchDigestDTO {
	srcs := make([]apitypes.ResearchSourceDTO, len(d.Sources))
	for i, s := range d.Sources {
		srcs[i] = apitypes.ResearchSourceDTO{
			URL:     s.URL,
			Title:   SanitizeString(s.Title),
			Excerpt: SanitizeString(s.Excerpt),
			Status:  s.Status,
			Error:   SanitizeString(s.Error),
		}
	}
	return apitypes.ResearchDigestDTO{
		ID:               d.ID,
		WatchID:          d.WatchID,
		TargetKind:       d.TargetKind,
		TargetID:         d.TargetID,
		Title:            SanitizeString(d.Title),
		SummaryMD:        d.SummaryMD,
		DiffHighlights:   nonNilStrs(d.DiffHighlights),
		Sources:          srcs,
		AttachedAssetIDs: nonNilStrs(d.AttachedAssetIDs),
		ProviderMode:     d.ProviderMode,
		DurationMS:       d.DurationMS,
		ReadAt:           d.ReadAt,
		CreatedAt:        d.CreatedAt,
	}
}

func (s *Server) handleListResearchWatches(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	q := r.URL.Query()
	filter := store.ResearchWatchFilter{
		TargetKind: domain.ResearchTargetKind(strings.TrimSpace(q.Get("target_kind"))),
		TargetID:   strings.TrimSpace(q.Get("target_id")),
	}
	if enRaw := strings.TrimSpace(q.Get("enabled")); enRaw != "" {
		b := enRaw == "true" || enRaw == "1"
		filter.Enabled = &b
	}
	list, err := st.ListResearchWatches(r.Context(), filter)
	if err != nil {
		WriteError(w, err)
		return
	}
	out := make([]apitypes.ResearchWatchDTO, len(list))
	for i, item := range list {
		out[i] = toResearchWatchDTO(item)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListResearchWatchesResponse{Watches: out, Items: out})
}

func (s *Server) handleCreateResearchWatch(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	list, listErr := st.ListResearchWatches(r.Context(), store.ResearchWatchFilter{})
	if listErr != nil {
		WriteError(w, listErr)
		return
	}
	e, eErr := s.entitlement(r.Context())
	if eErr != nil {
		WriteError(w, eErr)
		return
	}
	if err := s.requireEntitlement(r.Context(), "max_research_watches", len(list), e.Limits.MaxResearchWatches < 0 || len(list) < e.Limits.MaxResearchWatches); err != nil {
		WriteError(w, err)
		return
	}
	var req apitypes.CreateResearchWatchRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	created, err := st.CreateResearchWatch(r.Context(), domain.ResearchWatch{
		TargetKind: domain.ResearchTargetKind(strings.TrimSpace(req.TargetKind)),
		TargetID:   strings.TrimSpace(req.TargetID),
		Name:       req.Name,
		URLs:       req.URLs,
		Keywords:   req.Keywords,
		Prompt:     req.Prompt,
		Schedule:   domain.ResearchSchedule(strings.TrimSpace(req.Schedule)),
		AgentID:    strings.TrimSpace(req.AgentID),
		Enabled:    enabled,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toResearchWatchDTO(created))
}

func (s *Server) handlePatchResearchWatch(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchResearchWatchRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.ResearchWatchPatch{
		Name:     req.Name,
		URLs:     req.URLs,
		Keywords: req.Keywords,
		Prompt:   req.Prompt,
		AgentID:  req.AgentID,
		Enabled:  req.Enabled,
	}
	if req.Schedule != nil {
		sc := domain.ResearchSchedule(strings.TrimSpace(*req.Schedule))
		patch.Schedule = &sc
	}
	updated, err := st.UpdateResearchWatch(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toResearchWatchDTO(updated))
}

func (s *Server) handleDeleteResearchWatch(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteResearchWatch(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleResearchWatchAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || strings.TrimSpace(id) == "" || action != "run" {
		writeErrorCode(w, domain.ErrNotFound, "unknown research watch action", nil)
		return
	}
	if s.researchRunner == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "research runner unavailable", nil)
		return
	}
	var req apitypes.RunResearchWatchRequest
	_ = decodeJSONBody(r, &req)
	locale := strings.TrimSpace(req.Locale)
	if locale == "" {
		locale = strings.TrimSpace(r.Header.Get("Accept-Language"))
	}
	res, err := s.researchRunner.RunWatchWithLocale(r.Context(), id, req.Force, locale)
	if err != nil {
		WriteError(w, err)
		return
	}
	attDTOs := make([]apitypes.AssetDTO, len(res.AttachedAssets))
	for i, a := range res.AttachedAssets {
		attDTOs[i] = toAssetDTO(a)
	}
	WriteJSON(w, http.StatusOK, apitypes.RunResearchWatchResponse{
		Watch:          toResearchWatchDTO(res.Watch),
		Digest:         toResearchDigestDTO(res.Digest),
		AttachedAssets: attDTOs,
	})
}

func (s *Server) handleListResearchDigests(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	q := r.URL.Query()
	limit, _ := strconv.Atoi(strings.TrimSpace(q.Get("limit")))
	unreadOnly := q.Get("unread_only") == "true" || q.Get("unread_only") == "1"
	list, unreadTotal, err := st.ListResearchDigests(r.Context(), store.ResearchDigestFilter{
		WatchID:    strings.TrimSpace(q.Get("watch_id")),
		TargetKind: strings.TrimSpace(q.Get("target_kind")),
		TargetID:   strings.TrimSpace(q.Get("target_id")),
		UnreadOnly: unreadOnly,
		Limit:      limit,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	out := make([]apitypes.ResearchDigestDTO, len(list))
	for i, d := range list {
		out[i] = toResearchDigestDTO(d)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListResearchDigestsResponse{
		Digests:     out,
		Items:       out,
		UnreadTotal: unreadTotal,
	})
}

func (s *Server) handleResearchDigestAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || strings.TrimSpace(id) == "" || action != "mark-read" {
		writeErrorCode(w, domain.ErrNotFound, "unknown research digest action", nil)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	d, watch, err := st.MarkResearchDigestRead(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	resp := apitypes.MarkResearchDigestReadResponse{
		Digest: toResearchDigestDTO(d),
	}
	if watch.ID != "" {
		wDTO := toResearchWatchDTO(watch)
		resp.Watch = &wDTO
	}
	WriteJSON(w, http.StatusOK, resp)
}
