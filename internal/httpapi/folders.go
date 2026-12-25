package httpapi

import (
	"net/http"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// handleMoveCollections moves several folders in one step: POST /vault/collections:move.
func (s *Server) handleMoveCollections(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.MoveCollectionsRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := st.MoveCollections(r.Context(), store.MoveSpec{IDs: req.IDs, ParentID: req.ParentID, BeforeID: req.BeforeID, Actor: "user"})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.afterFolderPlace(w, r, st, res)
}

// handlePinCollections pins or unpins several folders in one step: POST /vault/collections:pin.
func (s *Server) handlePinCollections(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PinCollectionsRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := st.PinCollections(r.Context(), store.PinSpec{IDs: req.IDs, Pinned: req.Pinned, BeforeID: req.BeforeID, Actor: "user"})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.afterFolderPlace(w, r, st, res)
}

func (s *Server) afterFolderPlace(w http.ResponseWriter, r *http.Request, st *store.Store, res store.PlaceResult) {
	if s.index != nil {
		s.index.SyncCollections(r.Context(), st)
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	items := make([]apitypes.CollectionDTO, len(res.Items))
	for i, c := range res.Items {
		items[i] = s.collectionDTO(c)
		if c.PinPosition > 0 {
			s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "pinned", "id": c.ID})
		} else {
			s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "moved", "id": c.ID})
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.CollectionsChangedResponse{Items: items, ChangeID: res.ChangeID})
}
