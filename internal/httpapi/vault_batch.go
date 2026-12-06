package httpapi

import (
	"net/http"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func batchTags(raw []apitypes.AssetTagDTO) ([]domain.AssetTag, error) {
	tags := make([]domain.AssetTag, 0, len(raw))
	for _, t := range raw {
		tag, err := store.ValidateTag(domain.AssetTag(t))
		if err != nil {
			return nil, err
		}
		tags = append(tags, tag)
	}
	return tags, nil
}

func mergeTags(current, add, remove []domain.AssetTag) []domain.AssetTag {
	skip := map[domain.AssetTag]bool{}
	for _, t := range remove {
		skip[t] = true
	}
	tags := make([]domain.AssetTag, 0, len(current)+len(add))
	seen := map[domain.AssetTag]bool{}
	for _, t := range current {
		if !skip[t] && !seen[t] {
			tags = append(tags, t)
			seen[t] = true
		}
	}
	for _, t := range add {
		if !seen[t] {
			tags = append(tags, t)
			seen[t] = true
		}
	}
	return tags
}

func (s *Server) handleVaultBatch(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	var req apitypes.BatchAssetsRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	if len(req.AssetIDs) < 1 || len(req.AssetIDs) > 200 {
		writeErrorCode(w, domain.ErrInvalidArgument, "asset_ids must contain 1 to 200 entries", nil)
		return
	}
	patch := kernel.UpdateAssetPatch{}
	if req.QAStatus != nil {
		status := domain.QAStatus(*req.QAStatus)
		if !status.Valid() {
			writeErrorCode(w, domain.ErrInvalidArgument, "invalid qa_status", nil)
			return
		}
		patch.QAStatus = &status
	}
	add, err := batchTags(req.AddTags)
	if err != nil {
		WriteError(w, err)
		return
	}
	remove, err := batchTags(req.RemoveTags)
	if err != nil {
		WriteError(w, err)
		return
	}
	patch.ReplaceTags = len(add)+len(remove) > 0
	ctx := r.Context()
	var collectionErr error
	members := map[string]bool{}
	var position float64
	if !req.Delete && req.AddToCollectionID != "" {
		var c domain.Collection
		c, collectionErr = v.GetCollection(ctx, req.AddToCollectionID)
		for _, it := range c.Items {
			members[it.AssetID] = true
			position = max(position, it.Position)
		}
	}
	result := apitypes.BatchAssetsResponse{UpdatedIDs: []string{}, DeletedIDs: []string{}, Failed: []apitypes.BatchAssetErrorDTO{}}
	for _, id := range req.AssetIDs {
		a, err := v.GetAsset(ctx, id)
		switch {
		case err != nil:
		case req.Delete:
			err = v.DeleteAsset(ctx, id, a.Revision)
		case collectionErr != nil:
			err = collectionErr
		default:
			if patch.ReplaceTags {
				patch.Tags = mergeTags(a.Tags, add, remove)
			}
			_, err = v.UpdateAsset(ctx, id, a.Revision, patch)
			if err == nil && req.AddToCollectionID != "" && !members[id] {
				err = v.UpsertCollectionItem(ctx, domain.CollectionItem{CollectionID: req.AddToCollectionID, AssetID: id, Position: position + 1})
				if err == nil {
					members[id] = true
					position++
				}
			}
		}
		if err != nil {
			code, msg := domain.ErrInternal, "asset operation failed"
			if ae, ok := domain.AsAPIError(err); ok {
				code, msg = ae.Code, SanitizeString(ae.Message)
			}
			result.Failed = append(result.Failed, apitypes.BatchAssetErrorDTO{AssetID: SanitizeString(id), Code: string(code), Message: msg})
		} else if req.Delete {
			result.DeletedIDs = append(result.DeletedIDs, SanitizeString(id))
		} else {
			result.UpdatedIDs = append(result.UpdatedIDs, SanitizeString(id))
		}
	}
	WriteJSON(w, http.StatusOK, result)
}
