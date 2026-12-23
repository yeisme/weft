package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) handleRedoChanges(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.ChangesRedoRequest
	_ = decodeJSONBody(r, &req)
	redoneID, restoredIDs, err := st.RedoChange(r.Context(), req.ChangeID)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, restoredIDs)
	if s.index != nil {
		s.index.SyncCollections(r.Context(), st)
	}
	s.invalidateCacheDomains(vaultWideMutationDomains...)
	s.publishEvent(r.Context(), domain.EventCreatorChange, map[string]any{"redone_change_id": redoneID})
	s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "redo", "change_id": redoneID})
	WriteJSON(w, http.StatusOK, apitypes.ChangesRedoResponse{
		ChangeID:      redoneID,
		RestoredCount: len(restoredIDs),
	})
}

func (s *Server) handleListTrash(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	resp, err := st.ListTrash(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, resp)
}

func (s *Server) handleRestoreTrash(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.RestoreTrashRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	restoredIDs, err := st.RestoreTrash(r.Context(), req.AssetIDs)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, restoredIDs)
	s.publishEvent(r.Context(), domain.EventCreatorChange, map[string]any{"op": "trash_restored", "count": len(restoredIDs)})
	s.invalidateCacheDomains(assetMutationDomains...)
	WriteJSON(w, http.StatusOK, apitypes.RestoreTrashResponse{
		RestoredIDs:   restoredIDs,
		RestoredCount: len(restoredIDs),
	})
}

func (s *Server) handlePurgeTrashItem(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	folderIDs, err := st.PurgeTrashItem(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	if len(folderIDs) > 0 && s.index != nil {
		s.index.SyncCollections(r.Context(), st)
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	for _, folderID := range folderIDs {
		s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "item_removed", "id": folderID})
	}
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleListProjectRevisions(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	items, err := st.ListProjectRevisions(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.ListProjectRevisionsResponse{Items: items})
}

func (s *Server) handleRestoreProjectRevision(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	revID, action, hasColon := strings.Cut(r.PathValue("rev_id"), ":")
	if !hasColon || strings.TrimSpace(revID) == "" || action != "restore" {
		writeErrorCode(w, domain.ErrNotFound, "unknown project revision action", nil)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	proj, err := st.RestoreProjectRevision(r.Context(), r.PathValue("id"), revID)
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncProjects(r.Context(), st)
	}
	s.publishEvent(r.Context(), domain.EventCreatorProject, map[string]string{"op": "revision_restored", "id": proj.ID, "revision_id": revID})
	s.invalidateCacheDomains(cacheDomainBacklinks, cacheDomainInsights, cacheDomainTags)
	WriteJSON(w, http.StatusOK, map[string]any{"restored": true, "revision_id": revID})
}

func (s *Server) handleProjectBacklinks(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	projectID := strings.TrimSpace(r.PathValue("id"))
	// Backlinks are a pure SQLite scan (other projects' docs, tasks, canvas
	// nodes) that is not covered by the index generation counter, so the cache
	// is the only thing standing between a drawer switch and a full re-scan.
	// Domain-scoped per project so one project's entry never masks another's.
	entry, hit := s.readThroughHotCache(cacheDomainKey(cacheDomainBacklinks, projectID), func() []byte {
		resp, err := st.ListProjectBacklinks(r.Context(), projectID)
		if err != nil {
			WriteError(w, err)
			return nil
		}
		raw, mErr := json.Marshal(resp)
		if mErr != nil {
			WriteError(w, mErr)
			return nil
		}
		return raw
	})
	if !hit {
		return
	}
	writeCachedJSON(w, r, entry)
}
