package httpapi

import (
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// requireFullClient lets the primary token and a companion with the full scope through, as deleting in bulk does.
// Deleting for good and the settings need that right.
func (s *Server) requireFullClient(w http.ResponseWriter, r *http.Request, what string) bool {
	if s.requireAuth && s.auth != nil && !s.auth.AuthenticatePrimaryRequest(r) {
		if client, ok := s.auth.AuthenticateCompanionRequest(r); !ok || !client.HasScope(domain.ScopeFull) {
			writeErrorCode(w, domain.ErrForbiddenOrigin, what+" requires full companion scope", nil)
			return false
		}
	}
	return true
}

// syncTrashIndex brings the index in line with the database after a trash call: the assets named, and the folders.
func (s *Server) syncTrashIndex(r *http.Request, st *store.Store, assetIDs, folderIDs []string) {
	if s.index == nil {
		return
	}
	for _, id := range assetIDs {
		s.index.SyncAssetFromStore(r.Context(), st, id)
	}
	if len(folderIDs) > 0 {
		s.index.SyncCollections(r.Context(), st)
	}
}

func (s *Server) handleTrash(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.TrashRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := st.Trash(r.Context(), store.TrashSpec{
		AssetIDs: req.AssetIDs, FolderIDs: req.FolderIDs, WithAssets: req.WithAssets, KeepSubfolders: req.KeepSubfolders, Actor: "user",
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncTrashIndex(r, st, res.AssetIDs, res.FolderIDs)
	s.afterTrashMoved(r, res.AssetIDs, res.FolderIDs, "trashed")
	WriteJSON(w, http.StatusOK, apitypes.TrashResponse{
		ChangeID: res.ChangeID, AssetIDs: nonNilStrs(res.AssetIDs), FolderIDs: nonNilStrs(res.FolderIDs), KeptAssets: res.KeptAssets,
	})
}

// afterTrashMoved tells the same caches and listeners the batch handler tells.
func (s *Server) afterTrashMoved(r *http.Request, assetIDs, folderIDs []string, op string) {
	s.invalidateCacheDomains(assetMutationDomains...)
	if len(assetIDs) > 0 {
		s.publishEvent(r.Context(), domain.EventCreatorChange, map[string]any{"op": "trash_" + op, "ids": assetIDs, "count": len(assetIDs)})
	}
	for _, id := range folderIDs {
		s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": op, "id": id})
	}
}

// handleListTrash lists the trash. ?in=<folder id> looks inside a folder; limit and cursor page the assets.
func (s *Server) handleListTrash(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	resp, assets, err := st.ListTrash(r.Context(), q.Get("in"), limit, q.Get("cursor"))
	if err != nil {
		WriteError(w, err)
		return
	}
	for i := range resp.Items {
		if i < len(assets) {
			resp.Items[i].Asset = s.trashedAssetDTO(assets[i])
		}
	}
	WriteJSON(w, http.StatusOK, resp)
}

// trashedAssetDTO describes an asset in the trash: the same as in the library, with addresses that carry trashed=1.
func (s *Server) trashedAssetDTO(a domain.Asset) apitypes.AssetDTO {
	dto := s.assetDTO(a)
	dto.ContentURL = withTrashed(dto.ContentURL)
	dto.ThumbURL = withTrashed(dto.ThumbURL)
	dto.PreviewURL = withTrashed(dto.PreviewURL)
	dto.DisplayURL = withTrashed(dto.DisplayURL)
	return dto
}

func withTrashed(raw string) string {
	if raw == "" {
		return ""
	}
	sep := "?"
	if strings.Contains(raw, "?") {
		sep = "&"
	}
	return raw + sep + "trashed=1"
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
	res, err := st.RestoreTrash(r.Context(), store.RestoreSpec{AssetIDs: req.AssetIDs, FolderIDs: req.FolderIDs, All: req.All, Into: req.Into, Actor: "user"})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncTrashIndex(r, st, res.RestoredIDs, res.RestoredFolders)
	if req.Into != "" {
		s.syncTrashIndex(r, st, nil, []string{req.Into})
	}
	s.afterTrashMoved(r, res.RestoredIDs, res.RestoredFolders, "restored")
	WriteJSON(w, http.StatusOK, apitypes.RestoreTrashResponse{
		RestoredIDs: nonNilStrs(res.RestoredIDs), RestoredCount: len(res.RestoredIDs), RestoredFolders: nonNilStrs(res.RestoredFolders), ChangeID: res.ChangeID,
	})
}

// handlePurgeTrashItem deletes one entry of the trash for good: DELETE /vault/trash/{id}, an asset or a folder.
func (s *Server) handlePurgeTrashItem(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) || !s.requireFullClient(w, r, "deleting for good") {
		return
	}
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	spec := store.PurgeSpec{AssetIDs: []string{id}}
	if _, err := s.vaultSvc.GetTrashedAsset(r.Context(), id); err != nil {
		spec = store.PurgeSpec{FolderIDs: []string{id}}
		if col, cerr := s.vaultSvc.Store().GetCollectionInTrash(r.Context(), id); cerr != nil || col.DeletedAt == nil {
			writeErrorCode(w, domain.ErrNotFound, "nothing in the trash with this id", nil)
			return
		}
	}
	s.purgeTrash(w, r, spec, id)
}

func (s *Server) handleEmptyTrash(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) || !s.requireFullClient(w, r, "emptying the trash") {
		return
	}
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	var req apitypes.EmptyTrashRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	s.purgeTrash(w, r, store.PurgeSpec{AssetIDs: req.AssetIDs, FolderIDs: req.FolderIDs, All: req.All, Before: req.Before}, "")
}

// purgeTrash runs a purge through the service, which removes the files, and tells the index and the listeners. one is the
// entry that was asked for by its address, or empty.
func (s *Server) purgeTrash(w http.ResponseWriter, r *http.Request, spec store.PurgeSpec, one string) {
	out, err := s.vaultSvc.PurgeTrash(r.Context(), spec)
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		for _, id := range out.DeletedAssets {
			s.index.DeleteAsset(id)
		}
		if len(out.TouchedFolders)+len(out.DeletedFolders) > 0 {
			s.index.SyncCollections(r.Context(), s.vaultSvc.Store())
		}
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	if len(out.DeletedAssets) > 0 {
		s.publishEvent(r.Context(), domain.EventCreatorChange, map[string]any{"op": "purged", "ids": out.DeletedAssets, "count": len(out.DeletedAssets)})
	}
	for _, id := range out.TouchedFolders {
		s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "item_removed", "id": id})
	}
	for _, id := range out.DeletedFolders {
		s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "purged", "id": id})
	}
	if one != "" {
		if slices.ContainsFunc(out.Response.Kept, func(k apitypes.TrashKeptDTO) bool { return k.ID == one }) {
			writeErrorCode(w, domain.ErrEvidenceImmutable, "this asset is the output of a render evidence record and cannot be deleted for good", nil)
			return
		}
		out.Response.Deleted = one
	}
	WriteJSON(w, http.StatusOK, out.Response)
}

func (s *Server) handleGetTrashSettings(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	dto, err := st.TrashSettings(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, dto)
}

func (s *Server) handlePutTrashSettings(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) || !s.requireFullClient(w, r, "changing the trash settings") {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.TrashSettingsDTO
	if !decodeOrErr(w, r, &req) {
		return
	}
	dto, err := st.SetTrashSettings(r.Context(), req.AutoClearDays)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, dto)
}

// isTrashedAddress says whether an address asks for something in the trash.
func isTrashedAddress(r *http.Request) bool { return r.URL.Query().Get("trashed") == "1" }
