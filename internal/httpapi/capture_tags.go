package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) syncColAfterCapture(r *http.Request, colID string) {
	if s.index != nil && colID != "" {
		if st, err := s.metadataStore(); err == nil {
			s.index.SyncCollections(r.Context(), st)
		}
	}
}

func (s *Server) handleCaptureSnippet(w http.ResponseWriter, r *http.Request) {
	if s.capture == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "capture service unavailable", nil)
		return
	}
	started := time.Now()
	var req apitypes.CaptureSnippetRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := s.capture.CaptureSnippet(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncColAfterCapture(r, req.CollectionID)
	s.recordTelemetry(r.Context(), "capture", "snippet", "ok", time.Since(started))
	WriteJSON(w, http.StatusCreated, apitypes.CaptureSnippetResponse{Asset: toAssetDTO(res.Asset), Deduplicated: res.Deduplicated, AutoTags: res.AutoTags})
}

func (s *Server) handleCaptureURL(w http.ResponseWriter, r *http.Request) {
	if s.capture == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "capture service unavailable", nil)
		return
	}
	started := time.Now()
	var req apitypes.CaptureURLRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := s.capture.CaptureURL(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncColAfterCapture(r, req.CollectionID)
	s.recordTelemetry(r.Context(), "capture", "web_url", "ok", time.Since(started))
	WriteJSON(w, http.StatusCreated, apitypes.CaptureURLResponse{
		Asset: toAssetDTO(res.Asset), Deduplicated: res.Deduplicated, Fetched: res.Fetched, FetchNote: res.FetchNote, AutoTags: res.AutoTags,
	})
}

func (s *Server) handleCaptureThought(w http.ResponseWriter, r *http.Request) {
	if s.capture == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "capture service unavailable", nil)
		return
	}
	started := time.Now()
	var req apitypes.CaptureThoughtRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := s.capture.CaptureThought(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncColAfterCapture(r, req.CollectionID)
	s.recordTelemetry(r.Context(), "capture", "ai_thought", "ok", time.Since(started))
	WriteJSON(w, http.StatusCreated, apitypes.CaptureThoughtResponse{
		Asset: toAssetDTO(res.Asset), Deduplicated: res.Deduplicated, AutoTags: res.AutoTags, Summary: res.Summary,
	})
}

func (s *Server) handleListTags(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	groups, err := st.ListTagGroups(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	metaMap, err := st.TagMetaMap(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	previewMap, _ := st.TagPreviews(r.Context())
	var counts map[string]int
	var untagged int
	if s.index != nil {
		counts, untagged = s.index.TagCounts()
	}
	items := make([]apitypes.TagItemDTO, 0, len(counts))
	for key, cnt := range counts {
		ns, val := "tag", key
		if p, rest, ok := strings.Cut(key, ":"); ok {
			ns, val = p, rest
		}
		m := metaMap[key]
		item := apitypes.TagItemDTO{Key: key, NS: ns, Value: val, Count: cnt, GroupID: m.GroupID, Color: m.Color, Pinned: m.Pinned}
		if prev, ok := previewMap[strings.ToLower(key)]; ok {
			item.Palette = prev.Palette
			paDTOs := make([]apitypes.TagPreviewAssetDTO, 0, len(prev.Assets))
			for _, a := range prev.Assets {
				thumbURL := ""
				if a.MediaKind == "image" {
					thumbURL = fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=thumb256", url.PathEscape(a.ID))
				}
				paDTOs = append(paDTOs, apitypes.TagPreviewAssetDTO{
					ID: a.ID, Title: SanitizeString(a.Title), MediaKind: a.MediaKind, MIMEType: a.MIMEType,
					ThumbURL: thumbURL, Palette: a.Palette,
				})
			}
			item.PreviewAssets = paDTOs
		}
		items = append(items, item)
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Pinned != items[j].Pinned {
			return items[i].Pinned
		}
		if items[i].Count != items[j].Count {
			return items[i].Count > items[j].Count
		}
		return items[i].Key < items[j].Key
	})
	groupDTOs := make([]apitypes.TagGroupDTO, len(groups))
	for i, g := range groups {
		groupDTOs[i] = apitypes.TagGroupDTO{ID: g.ID, Name: g.Name, Color: g.Color, Position: g.Position, CreatedAt: g.CreatedAt}
	}
	WriteJSON(w, http.StatusOK, apitypes.ListTagsResponse{Items: items, Groups: groupDTOs, UntaggedCount: untagged})
}

func (s *Server) handleRenameTag(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.RenameTagRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	aff, chgID, ids, err := st.RenameTag(r.Context(), req.From, req.To, "user")
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, ids)
	s.publishEvent(r.Context(), domain.EventCreatorTags, map[string]any{"op": "rename", "from": req.From, "to": req.To})
	WriteJSON(w, http.StatusOK, apitypes.TagMutateResponse{Affected: aff, ChangeID: chgID})
}

func (s *Server) handleMergeTags(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.MergeTagsRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	aff, chgID, ids, err := st.MergeTags(r.Context(), req.Sources, req.Target, "user")
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, ids)
	s.publishEvent(r.Context(), domain.EventCreatorTags, map[string]any{"op": "merge", "target": req.Target})
	WriteJSON(w, http.StatusOK, apitypes.TagMutateResponse{Affected: aff, ChangeID: chgID})
}

func (s *Server) handlePatchTagMeta(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchTagMetaRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	m, err := st.UpsertTagMeta(r.Context(), r.PathValue("key"), req.GroupID, req.Color, req.Pinned)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.TagMetaDTO{TagKey: m.TagKey, GroupID: m.GroupID, Color: m.Color, Pinned: m.Pinned, UpdatedAt: m.UpdatedAt})
}

func (s *Server) handleDeleteTag(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	key := r.PathValue("key")
	aff, chgID, ids, err := st.DeleteTag(r.Context(), key, "user")
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, ids)
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": key, "affected": aff, "change_id": chgID})
}

func (s *Server) handleCreateTagGroup(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateTagGroupRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	g, err := st.CreateTagGroup(r.Context(), req.Name, req.Color)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, apitypes.TagGroupDTO{ID: g.ID, Name: g.Name, Color: g.Color, Position: g.Position, CreatedAt: g.CreatedAt})
}

func (s *Server) handleDeleteTagGroup(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteTagGroup(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}
