package httpapi

import (
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) handleListTranslations(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	entityType := strings.TrimSpace(r.PathValue("entity_type"))
	entityID := strings.TrimSpace(r.PathValue("id"))
	var liveHash string
	if s.translateSvc != nil {
		if h, err := s.translateSvc.SourceHashForEntity(r.Context(), entityType, entityID); err == nil {
			liveHash = h
		}
	}
	list, err := st.ListTranslations(r.Context(), entityType, entityID)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.ContentTranslationDTO, len(list))
	for i, tr := range list {
		stale := liveHash != "" && tr.SourceHash != "" && tr.SourceHash != liveHash
		items[i] = apitypes.ContentTranslationDTO{
			EntityType: tr.EntityType, EntityID: tr.EntityID, Locale: tr.Locale,
			Title: tr.Title, Summary: tr.Summary, Note: tr.Note, MarkdownDoc: tr.MarkdownDoc,
			SourceHash: tr.SourceHash, ProviderMode: tr.ProviderMode, Stale: stale, UpdatedAt: tr.UpdatedAt,
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.ListTranslationsResponse{
		EntityType: entityType, EntityID: entityID, SourceHash: liveHash, Items: items,
	})
}

func (s *Server) handleUpsertTranslation(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	entityType := strings.TrimSpace(r.PathValue("entity_type"))
	entityID := strings.TrimSpace(r.PathValue("id"))
	locale := translate.NormalizeLocale(r.PathValue("locale"))
	var req apitypes.UpsertTranslationRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	var liveHash string
	if s.translateSvc != nil {
		liveHash, _ = s.translateSvc.SourceHashForEntity(r.Context(), entityType, entityID)
	}
	mode := strings.TrimSpace(req.ProviderMode)
	if mode == "" {
		mode = "manual"
	}
	saved, err := st.UpsertTranslation(r.Context(), domain.ContentTranslation{
		EntityType: entityType, EntityID: entityID, Locale: locale,
		Title: req.Title, Summary: req.Summary, Note: req.Note, MarkdownDoc: req.MarkdownDoc,
		SourceHash: liveHash, ProviderMode: mode,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventTranslation, map[string]any{
		"entity_type": entityType, "entity_id": entityID, "locale": locale, "provider_mode": mode,
	})
	WriteJSON(w, http.StatusOK, apitypes.ContentTranslationDTO{
		EntityType: saved.EntityType, EntityID: saved.EntityID, Locale: saved.Locale,
		Title: saved.Title, Summary: saved.Summary, Note: saved.Note, MarkdownDoc: saved.MarkdownDoc,
		SourceHash: saved.SourceHash, ProviderMode: saved.ProviderMode, Stale: false, UpdatedAt: saved.UpdatedAt,
	})
}

func (s *Server) handleDeleteTranslation(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	entityType := strings.TrimSpace(r.PathValue("entity_type"))
	entityID := strings.TrimSpace(r.PathValue("id"))
	locale := translate.NormalizeLocale(r.PathValue("locale"))
	if err := st.DeleteTranslation(r.Context(), entityType, entityID, locale); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventTranslation, map[string]any{
		"entity_type": entityType, "entity_id": entityID, "locale": locale, "op": "deleted",
	})
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true, "locale": locale})
}

func (s *Server) handleTranslateRun(w http.ResponseWriter, r *http.Request) {
	if s.translateSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "translation service unavailable", nil)
		return
	}
	var req apitypes.TranslateRunRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := s.translateSvc.Run(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleListGlossary(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	targetLoc := strings.TrimSpace(r.URL.Query().Get("target_locale"))
	if targetLoc != "" {
		targetLoc = translate.NormalizeLocale(targetLoc)
	}
	terms, err := st.ListGlossaryTerms(r.Context(), targetLoc)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.GlossaryTermDTO, len(terms))
	for i, g := range terms {
		items[i] = apitypes.GlossaryTermDTO{
			ID: g.ID, SourceTerm: g.SourceTerm, TargetLocale: g.TargetLocale,
			TargetTerm: g.TargetTerm, Locked: g.Locked, UpdatedAt: g.UpdatedAt,
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.ListGlossaryResponse{Items: items})
}

func (s *Server) handleUpsertGlossary(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UpsertGlossaryRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	locked := true
	if req.Locked != nil {
		locked = *req.Locked
	}
	saved, err := st.UpsertGlossaryTerm(r.Context(), domain.GlossaryTerm{
		SourceTerm: req.SourceTerm, TargetLocale: translate.NormalizeLocale(req.TargetLocale),
		TargetTerm: req.TargetTerm, Locked: locked,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, apitypes.GlossaryTermDTO{
		ID: saved.ID, SourceTerm: saved.SourceTerm, TargetLocale: saved.TargetLocale,
		TargetTerm: saved.TargetTerm, Locked: saved.Locked, UpdatedAt: saved.UpdatedAt,
	})
}

func (s *Server) handleDeleteGlossary(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteGlossaryTerm(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}
