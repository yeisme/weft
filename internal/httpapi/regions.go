package httpapi

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) handleListAssetRegions(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	assetID := strings.TrimSpace(r.PathValue("id"))
	regions, err := st.ListAssetRegions(r.Context(), assetID)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.AssetRegionDTO, len(regions))
	for i, rg := range regions {
		items[i] = toAssetRegionDTO(rg)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListAssetRegionsResponse{Items: items})
}

func (s *Server) handleCreateAssetRegion(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	assetID := strings.TrimSpace(r.PathValue("id"))
	var req apitypes.CreateAssetRegionRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	created, err := st.CreateAssetRegion(r.Context(), domain.AssetRegion{
		AssetID:   assetID,
		Kind:      domain.AssetRegionKind(strings.TrimSpace(req.Kind)),
		X:         req.X,
		Y:         req.Y,
		W:         req.W,
		H:         req.H,
		Label:     req.Label,
		Note:      req.Note,
		ColorHex:  req.ColorHex,
		Tags:      req.Tags,
		LinkedRef: req.LinkedRef,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventVaultRegion, map[string]any{
		"op":        "created",
		"asset_id":  created.AssetID,
		"region_id": created.ID,
		"revision":  created.Revision,
	})
	w.Header().Set("ETag", fmt.Sprintf(`W/"%d"`, created.Revision))
	WriteJSON(w, http.StatusCreated, toAssetRegionDTO(created))
}

func (s *Server) handlePatchAssetRegion(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	expectedRev, err := parseIfMatchRevision(r.Header.Get("If-Match"))
	if err != nil {
		WriteError(w, err)
		return
	}
	assetID := strings.TrimSpace(r.PathValue("id"))
	regionID := strings.TrimSpace(r.PathValue("rid"))
	var req apitypes.UpdateAssetRegionRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.AssetRegionPatch{
		X:         req.X,
		Y:         req.Y,
		W:         req.W,
		H:         req.H,
		Label:     req.Label,
		Note:      req.Note,
		ColorHex:  req.ColorHex,
		Tags:      req.Tags,
		LinkedRef: req.LinkedRef,
	}
	if req.Kind != nil {
		k := domain.AssetRegionKind(strings.TrimSpace(*req.Kind))
		patch.Kind = &k
	}
	updated, changeID, err := st.UpdateAssetRegion(r.Context(), assetID, regionID, expectedRev, patch, "user")
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventVaultRegion, map[string]any{
		"op":        "updated",
		"asset_id":  updated.AssetID,
		"region_id": updated.ID,
		"revision":  updated.Revision,
	})
	if changeID != "" {
		s.publishEvent(r.Context(), domain.EventCreatorChange, map[string]any{"change_id": changeID, "entity_kind": "region"})
	}
	w.Header().Set("ETag", fmt.Sprintf(`W/"%d"`, updated.Revision))
	WriteJSON(w, http.StatusOK, toAssetRegionDTO(updated))
}

func (s *Server) handleDeleteAssetRegion(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var expectedRev int64
	if r.URL.Query().Get("force") != "true" {
		rev, err := parseIfMatchRevision(r.Header.Get("If-Match"))
		if err != nil {
			WriteError(w, err)
			return
		}
		expectedRev = rev
	}
	assetID := strings.TrimSpace(r.PathValue("id"))
	regionID := strings.TrimSpace(r.PathValue("rid"))
	changeID, err := st.DeleteAssetRegion(r.Context(), assetID, regionID, expectedRev, "user")
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventVaultRegion, map[string]any{
		"op":        "deleted",
		"asset_id":  assetID,
		"region_id": regionID,
	})
	if changeID != "" {
		s.publishEvent(r.Context(), domain.EventCreatorChange, map[string]any{"change_id": changeID, "entity_kind": "region"})
	}
	WriteJSON(w, http.StatusOK, apitypes.DeleteAssetRegionResponse{
		Deleted:  true,
		ID:       regionID,
		ChangeID: changeID,
	})
}
