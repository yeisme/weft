package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// assetFilter turns the parameters of GET /vault/assets into what the index reads. The list and the summary share it,
// so the two always mean the same thing.
func assetFilter(q url.Values) index.SearchRequest {
	limit, _ := strconv.Atoi(q.Get("limit"))
	ratingMin, _ := strconv.Atoi(q.Get("rating_min"))
	return index.SearchRequest{
		Query: q.Get("q"), Stage: q.Get("stage"), MediaKind: q.Get("type"), SourceType: q.Get("source"),
		Tag: q.Get("tag"), CollectionID: q.Get("collection_id"), ProjectID: q.Get("project_id"),
		Color: q.Get("color"), Aspect: q.Get("aspect"), QAStatus: q.Get("qa"), RatingMin: ratingMin,
		Sort: q.Get("sort"), Cursor: q.Get("cursor"), Limit: limit, IncludeRestricted: true, IncludeUserPrivate: true,
		Deep: q.Get("deep") == "1", Reverse: q.Get("reverse") == "1",
	}
}

func (s *Server) handleListAssets(w http.ResponseWriter, r *http.Request) {
	if s.index == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault index unavailable", nil)
		return
	}
	res := s.index.Search(assetFilter(r.URL.Query()))
	items := make([]apitypes.AssetDTO, len(res.Items))
	for i, a := range res.Items {
		items[i] = s.assetDTO(a)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListAssetsResponse{
		Items: items, Total: res.Total, NextCursor: res.NextCursor, QueryMS: res.QueryMS, ParsedTokens: res.ParsedTokens,
	})
}

func (s *Server) handleVaultFacets(w http.ResponseWriter, r *http.Request) {
	if s.index == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault index unavailable", nil)
		return
	}
	// The index memoises the facets snapshot per generation; this cache memoises
	// the HTTP representation so repeated drawer switches collapse to a 304.
	// The trash is not in the index: its count comes from the database here, and every trash call invalidates this cache.
	entry, ok := s.readThroughHotCache(cacheDomainFacets, func() []byte {
		_, raw := s.index.Facets()
		var dto struct {
			apitypes.VaultFacetsResponse
			ByFamily map[string]int `json:"by_family"`
		}
		if json.Unmarshal(raw, &dto) == nil {
			dto.TrashCount = s.trashCount()
			raw, _ = json.Marshal(dto)
		}
		return raw
	})
	if !ok {
		writeErrorCode(w, domain.ErrInternal, "facets unavailable", nil)
		return
	}
	writeCachedJSON(w, r, entry)
}

// trashCount is what lies in the trash on its own: assets that went alone and folders that lead a group.
func (s *Server) trashCount() int {
	st, err := s.metadataStore()
	if err != nil {
		return 0
	}
	var lone, leads int
	_ = st.DB().QueryRow(`SELECT (SELECT COUNT(*) FROM assets WHERE deleted_at IS NOT NULL AND trash_root=''), (SELECT COUNT(*) FROM collections WHERE deleted_at!='' AND trash_root=id)`).Scan(&lone, &leads)
	return lone + leads
}

func (s *Server) handleIngestAsset(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		var large *http.MaxBytesError
		if errors.As(err, &large) {
			writeErrorCode(w, domain.ErrPayloadTooLarge, "file exceeds upload limit", nil)
			return
		}
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "invalid multipart upload"))
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}
	file, hdr, err := r.FormFile("file")
	if err != nil {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "multipart file field is required"))
		return
	}
	defer file.Close()
	var tags []domain.AssetTag
	if rawTags := strings.TrimSpace(r.FormValue("tags")); rawTags != "" {
		if strings.HasPrefix(rawTags, "[") {
			var flex apitypes.FlexTagList
			if err := flex.UnmarshalJSON([]byte(rawTags)); err != nil {
				WriteError(w, domain.NewError(domain.ErrInvalidArgument, "invalid tags json"))
				return
			}
			tags, err = parseTagStrings(flex)
		} else {
			tags, err = parseTagStrings(strings.Split(rawTags, ","))
		}
		if err != nil {
			WriteError(w, err)
			return
		}
	}
	rating, _ := strconv.Atoi(r.FormValue("rating"))
	asset, dedupe, err := s.vaultSvc.IngestAsset(r.Context(), kernel.IngestAssetInput{
		FilenameHint: hdr.Filename, Reader: file, Title: r.FormValue("title"), Note: r.FormValue("note"),
		Summary: r.FormValue("summary"), Language: r.FormValue("language"), Stage: domain.AssetStage(r.FormValue("stage")),
		Rating: rating, SourceType: domain.SourceType(r.FormValue("source_type")), SourceURL: r.FormValue("source_url"),
		SourceLabel: r.FormValue("source_label"), Rights: domain.AssetRights(r.FormValue("rights")),
		Sensitivity: domain.AssetSensitivity(r.FormValue("sensitivity")), Tags: tags, CollectionID: r.FormValue("collection_id"),
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil && r.FormValue("collection_id") != "" {
		s.index.SyncCollections(r.Context(), s.vaultSvc.Store())
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	s.recordTelemetry(r.Context(), "capture", "local_file", "ok", 0)
	WriteJSON(w, http.StatusCreated, apitypes.IngestAssetResponse{Asset: s.assetDTO(asset), Deduplicated: dedupe})
}

func (s *Server) handleGetAsset(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "asset id is required", nil)
		return
	}
	if s.index != nil {
		if a, ok := s.index.GetAsset(id); ok {
			w.Header().Set("ETag", fmt.Sprintf(`W/"%d"`, a.Revision))
			WriteJSON(w, http.StatusOK, s.assetDTO(a))
			return
		}
	}
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	// An asset in the trash answers only to an address that says so; its addresses carry trashed=1.
	if isTrashedAddress(r) {
		a, err := s.vaultSvc.GetTrashedAsset(r.Context(), id)
		if err != nil {
			WriteError(w, err)
			return
		}
		w.Header().Set("ETag", fmt.Sprintf(`W/"%d"`, a.Revision))
		WriteJSON(w, http.StatusOK, s.trashedAssetDTO(a))
		return
	}
	a, err := s.vaultSvc.GetAsset(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	w.Header().Set("ETag", fmt.Sprintf(`W/"%d"`, a.Revision))
	WriteJSON(w, http.StatusOK, s.assetDTO(a))
}

func (s *Server) handlePatchAsset(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	expectedRev, err := parseIfMatchRevision(r.Header.Get("If-Match"))
	if err != nil {
		WriteError(w, err)
		return
	}
	var req apitypes.UpdateAssetRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := kernel.UpdateAssetPatch{
		Title: req.Title, Note: req.Note, Summary: req.Summary,
		SourceURL: req.SourceURL, Language: req.Language, Rating: req.Rating, TouchUsed: req.TouchUsed,
	}
	if req.Stage != nil {
		v := domain.AssetStage(*req.Stage)
		patch.Stage = &v
	}
	if req.QAStatus != nil {
		v := domain.QAStatus(*req.QAStatus)
		patch.QAStatus = &v
	}
	if req.Rights != nil {
		v := domain.AssetRights(*req.Rights)
		patch.Rights = &v
	}
	if req.Sensitivity != nil {
		v := domain.AssetSensitivity(*req.Sensitivity)
		patch.Sensitivity = &v
	}
	if req.Tags != nil {
		tags, err := parseTagStrings(*req.Tags)
		if err != nil {
			WriteError(w, err)
			return
		}
		patch.Tags, patch.ReplaceTags = tags, true
	}
	updated, err := s.vaultSvc.UpdateAsset(r.Context(), strings.TrimSpace(r.PathValue("id")), expectedRev, patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	w.Header().Set("ETag", fmt.Sprintf(`W/"%d"`, updated.Revision))
	WriteJSON(w, http.StatusOK, s.assetDTO(updated))
}

func (s *Server) handleDeleteAsset(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	var expectedRev int64
	if r.URL.Query().Get("force") != "true" {
		rev, err := parseIfMatchRevision(r.Header.Get("If-Match"))
		if err != nil {
			WriteError(w, err)
			return
		}
		expectedRev = rev
	}
	if err := s.vaultSvc.DeleteAsset(r.Context(), id, expectedRev); err != nil {
		WriteError(w, err)
		return
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleBatchAssets(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.BatchAssetsRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if req.Delete && s.requireAuth && s.auth != nil && !s.auth.AuthenticatePrimaryRequest(r) {
		if client, ok := s.auth.AuthenticateCompanionRequest(r); !ok || !client.HasScope(domain.ScopeFull) {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "batch delete requires full companion scope", nil)
			return
		}
	}
	addTags, err := parseTagStrings(req.AddTags)
	if err != nil {
		WriteError(w, err)
		return
	}
	remTags, err := parseTagStrings(req.RemoveTags)
	if err != nil {
		WriteError(w, err)
		return
	}
	spec := store.BatchMutationSpec{
		Actor: "user", AssetIDs: req.AssetIDs, Rating: req.Rating, AddTags: addTags, RemoveTags: remTags,
		AddCollectionID: req.AddCollectionID, RemoveCollectionID: req.RemoveCollectionID, Delete: req.Delete,
	}
	if req.Stage != nil {
		v := domain.AssetStage(*req.Stage)
		spec.Stage = &v
	}
	if req.QAStatus != nil {
		v := domain.QAStatus(*req.QAStatus)
		spec.QAStatus = &v
	}
	res, err := st.BatchMutateAssets(r.Context(), spec)
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.syncIndexAssets(r.Context(), st, res.UpdatedIDs)
		for _, id := range res.DeletedIDs {
			s.index.DeleteAsset(id)
		}
		if req.AddCollectionID != "" || req.RemoveCollectionID != "" {
			s.index.SyncCollections(r.Context(), st)
		}
	}
	s.publishEvent(r.Context(), domain.EventCreatorChange, map[string]any{"change_id": res.ChangeID})
	s.invalidateCacheDomains(assetMutationDomains...)
	WriteJSON(w, http.StatusOK, apitypes.BatchAssetsResponse{Updated: len(res.UpdatedIDs), Deleted: len(res.DeletedIDs), ChangeID: res.ChangeID})
}

func (s *Server) handleAssetAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || strings.TrimSpace(id) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown asset action", nil)
		return
	}
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	asset, err := s.vaultSvc.GetAsset(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	switch action {
	case "open":
		s.openAsset(w, r, asset)
	case "refresh-url":
		resp, err := s.refreshAssetSource(r.Context(), asset)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, resp)
	case "auto-tag":
		s.autoTagAsset(w, r, asset)
	case "summarize":
		s.summarizeAsset(w, r, asset)
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown asset action", nil)
		return
	}
	// auto-tag / summarize only mutate when apply=true, but invalidating on the
	// read-only path is harmless (a cheap miss) and keeps the hook in one place.
	s.invalidateCacheDomains(assetMutationDomains...)
}

func (s *Server) refreshAssetSource(ctx context.Context, asset domain.Asset) (apitypes.AssetRefreshURLResponse, error) {
	if strings.TrimSpace(asset.SourceURL) == "" {
		return apitypes.AssetRefreshURLResponse{}, domain.NewError(domain.ErrInvalidArgument, "asset source URL is required")
	}
	refreshed, fetchErr := s.capture.CaptureRefresh(ctx, asset.SourceURL, asset.Title)
	if fetchErr != nil {
		return apitypes.AssetRefreshURLResponse{}, fetchErr
	}
	if full, filled := s.capture.Fill(ctx, asset, refreshed); filled {
		asset = full
	}
	patch := kernel.UpdateAssetPatch{}
	if refreshed.Fetched {
		title := strings.TrimSpace(asset.Title)
		fallback := title == "" || title == asset.SourceURL || title == strings.TrimPrefix(strings.TrimPrefix(asset.SourceURL, "https://"), "http://")
		if parsed, parseErr := capture.ValidatePublicURL(asset.SourceURL); parseErr == nil {
			hostPath := strings.TrimPrefix(strings.ToLower(parsed.Hostname()), "www.") + strings.TrimSuffix(parsed.Path, "/")
			fallback = fallback || strings.EqualFold(strings.TrimSuffix(title, "/"), hostPath)
		}
		if fallback && refreshed.Title != "" {
			patch.Title = &refreshed.Title
		}
		if refreshed.Summary != "" {
			patch.Summary = &refreshed.Summary
		}
		if refreshed.Excerpt != "" {
			patch.Excerpt = &refreshed.Excerpt
		}
		merged := withSuggestedTags(asset.Tags, refreshed.AutoTags)
		patch.Tags, patch.ReplaceTags = merged, true
	}
	updated, updateErr := s.vaultSvc.UpdateAsset(ctx, asset.ID, 0, patch)
	if updateErr != nil {
		return apitypes.AssetRefreshURLResponse{}, updateErr
	}
	if s.capture.RefreshCover(ctx, updated, refreshed) {
		if fresh, err := s.vaultSvc.GetAsset(ctx, asset.ID); err == nil {
			updated = fresh
		}
	}
	return apitypes.AssetRefreshURLResponse{Asset: s.assetDTO(updated), Fetched: refreshed.Fetched, FetchNote: refreshed.FetchNote}, nil
}

func (s *Server) autoTagAsset(w http.ResponseWriter, r *http.Request, asset domain.Asset) {
	var req apitypes.AssetAutoTagRequest
	_ = decodeJSONBody(r, &req)
	suggested := capture.SuggestTagsLocal(asset.Title, asset.Note+" "+asset.Excerpt, asset.Language, asset.SourceURL, asset.Blob)
	summary := capture.SummarizeLocal(asset.Title, asset.Note+" "+asset.Excerpt)
	mode := "local"
	if req.UseLLM {
		if reply, usedLive, _ := s.completeLLM(r.Context(), req.ProviderID, "", "Suggest 4 concise comma-separated creator tags for this item. Output tags only.", asset.Title+"\n"+asset.Excerpt); usedLive && reply != "" {
			mode = "live_llm"
			var llmTags []string
			for _, part := range strings.Split(reply, ",") {
				if t, err := domain.ParseTag(part); err == nil {
					llmTags = append(llmTags, t.Key())
				}
			}
			if len(llmTags) > 0 {
				suggested = llmTags
			}
		}
	}
	var updatedDTO *apitypes.AssetDTO
	if req.Apply {
		merged := withSuggestedTags(asset.Tags, suggested)
		patch := kernel.UpdateAssetPatch{Tags: merged, ReplaceTags: true}
		if asset.Summary == "" && summary != "" {
			patch.Summary = &summary
		}
		if upd, err := s.vaultSvc.UpdateAsset(r.Context(), asset.ID, 0, patch); err == nil {
			d := s.assetDTO(upd)
			updatedDTO = &d
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.AssetAutoTagResponse{
		AssetID: asset.ID, SuggestedTags: suggested, SuggestedSummary: summary, Mode: mode, Applied: req.Apply && updatedDTO != nil, Asset: updatedDTO,
	})
}

func (s *Server) summarizeAsset(w http.ResponseWriter, r *http.Request, asset domain.Asset) {
	var req apitypes.AssetSummarizeRequest
	_ = decodeJSONBody(r, &req)
	summary, mode := capture.SummarizeLocal(asset.Title, asset.Note+" "+asset.Excerpt), "local"
	if reply, usedLive, _ := s.completeLLM(r.Context(), req.ProviderID, "", "Summarize this creator asset in 1-2 crisp sentences.", asset.Title+"\n"+asset.Note+"\n"+asset.Excerpt); usedLive && reply != "" {
		summary, mode = reply, "live_llm"
	}
	var updatedDTO *apitypes.AssetDTO
	if req.Apply && summary != "" {
		if upd, err := s.vaultSvc.UpdateAsset(r.Context(), asset.ID, 0, kernel.UpdateAssetPatch{Summary: &summary}); err == nil {
			d := s.assetDTO(upd)
			updatedDTO = &d
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.AssetSummarizeResponse{
		AssetID: asset.ID, Summary: summary, Mode: mode, Applied: req.Apply && updatedDTO != nil, Asset: updatedDTO,
	})
}

func withSuggestedTags(tags []domain.AssetTag, suggestions []string) []domain.AssetTag {
	merged := append([]domain.AssetTag(nil), tags...)
	for _, raw := range suggestions {
		if t, err := domain.ParseTag(raw); err == nil {
			merged = append(merged, t)
		}
	}
	return merged
}

func (s *Server) handleAssetContent(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	id, variant := strings.TrimSpace(r.PathValue("id")), r.URL.Query().Get("variant")
	var (
		rsc  io.ReadSeekCloser
		meta ingest.ContentMeta
		err  error
	)
	if isTrashedAddress(r) {
		rsc, meta, err = s.vaultSvc.OpenTrashedContent(r.Context(), id, variant)
	} else {
		rsc, meta, err = s.vaultSvc.OpenContent(r.Context(), id, variant)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	defer rsc.Close()
	if meta.Immutable && r.URL.Query().Get("v") == strconv.Itoa(store.PreviewVersion) {
		// A derived picture whose address names the edition never changes: an upgrade that draws it again uses a new
		// address. Without the edition the browser has to ask again.
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		// Originals carry a strong sha256 ETag; allow a short private cache and
		// let revalidation collapse to a 304.
		w.Header().Set("Cache-Control", "private, max-age=60")
	}
	writeAssetContent(w, r, rsc, meta)
}

// writeAssetContent preserves the cache policy chosen by the vault or share handler.
// http.ServeContent implements Range / If-None-Match / If-Range once
// the ETag and content headers are in place; we additionally advertise
// Accept-Ranges explicitly (ServeContent only sets it on 206 responses) so
// video players discover byte-range support from the first probe request.
func writeAssetContent(w http.ResponseWriter, r *http.Request, rsc io.ReadSeeker, meta ingest.ContentMeta) {
	if meta.MIME == "video/quicktime" {
		meta.MIME = "video/mp4"
	}
	w.Header().Set("Content-Type", meta.MIME)
	if meta.ETag != "" {
		w.Header().Set("ETag", meta.ETag)
	}
	w.Header().Set("Accept-Ranges", "bytes")
	setMediaSecurity(w, meta.MIME)
	contentDisposition(w, r, meta.Variant, meta.Format, meta.OriginalName, meta.MIME)
	http.ServeContent(w, r, "", meta.ModTime, rsc)
}

func (s *Server) handleMediaCap(w http.ResponseWriter, r *http.Request) {
	if s.mediaServer == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "media server unavailable", nil)
		return
	}
	var req struct {
		AssetID string `json:"asset_id"`
		Variant string `json:"variant"`
	}
	if !decodeOrErr(w, r, &req) {
		return
	}
	capInfo, err := s.mediaServer.IssueCapability(req.AssetID, req.Variant)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, capInfo)
}

// collectionDTO describes a folder. Its numbers come from the index, which knows what is in use: item_count is what
// lies directly in it, deep_count the same for it and everything below it, each asset once.
func (s *Server) collectionDTO(c domain.Collection) apitypes.CollectionDTO {
	liveCnt, deep := c.ItemCount, 0
	if s.index != nil {
		if c.Kind == domain.CollectionSmart {
			liveCnt = s.index.EvalCount(c.QueryExpr)
			deep = liveCnt
		} else {
			liveCnt, deep = s.index.FolderCounts(c.ID)
		}
	}
	dto := toCollectionDTO(c, liveCnt)
	dto.DeepCount = deep
	dto.PreviewAssetIDs = s.collectionPreviewAssetIDs(c)
	return dto
}

func (s *Server) collectionPreviewAssetIDs(c domain.Collection) []string {
	if s.index == nil {
		return nil
	}
	const maxPreviewAssets = 3
	var items []domain.Asset
	if c.Kind == domain.CollectionSmart {
		items = s.index.Search(index.SearchRequest{
			Query: c.QueryExpr, Sort: "newest", Limit: 60,
			IncludeRestricted: true, IncludeUserPrivate: true,
		}).Items
	} else {
		return s.index.FolderPreviewIDs(c.ID, maxPreviewAssets)
	}
	if len(items) == 0 {
		return nil
	}
	out := make([]string, 0, len(items))
	for _, a := range items {
		if isVisualPreviewAsset(a) {
			out = append(out, a.ID)
			if len(out) == maxPreviewAssets {
				break
			}
		}
	}
	return out
}

func isVisualPreviewAsset(a domain.Asset) bool {
	if a.Blob == nil {
		return false
	}
	return cas.HasPicture(a.Blob)
}

func (s *Server) handleListCollections(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	cols, err := st.ListCollections(r.Context(), domain.CollectionKind(r.URL.Query().Get("kind")))
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.CollectionDTO, len(cols))
	for i, c := range cols {
		items[i] = s.collectionDTO(c)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListCollectionsResponse{Items: items})
}

func (s *Server) handleCreateCollection(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateCollectionRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	col, err := st.CreateCollection(r.Context(), domain.Collection{
		Kind: domain.CollectionKind(req.Kind), Name: req.Name, ParentID: req.ParentID, QueryExpr: req.QueryExpr, Icon: req.Icon, Color: req.Color,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncCollections(r.Context(), st)
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "created", "id": col.ID})
	WriteJSON(w, http.StatusCreated, s.collectionDTO(col))
}

func (s *Server) handleGetCollection(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	col, err := st.GetCollection(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, s.collectionDTO(col))
}

func (s *Server) handlePatchCollection(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	rev, err := parseIfMatchRevision(r.Header.Get("If-Match"))
	if err != nil {
		WriteError(w, err)
		return
	}
	var req apitypes.UpdateCollectionRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	col, err := st.UpdateCollection(r.Context(), r.PathValue("id"), rev, kernel.UpdateCollectionPatch{
		Name: req.Name, ParentID: req.ParentID, QueryExpr: req.QueryExpr, Icon: req.Icon, Color: req.Color, Note: req.Note,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncCollections(r.Context(), st)
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "updated", "id": col.ID})
	WriteJSON(w, http.StatusOK, s.collectionDTO(col))
}

func (s *Server) handleDeleteCollection(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	changeID, err := st.DeleteCollectionWithUndo(r.Context(), id, 0, "user")
	if err != nil {
		WriteError(w, err)
		return
	}
	// The subfolders that moved up are in use at another place now, so the folder list is read again.
	s.syncTrashIndex(r, st, nil, []string{id})
	s.invalidateCacheDomains(assetMutationDomains...)
	s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "trashed", "id": id})
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id, "change_id": changeID})
}

func (s *Server) handleUpsertCollectionItem(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	colID := r.PathValue("id")
	var req apitypes.UpsertCollectionItemRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if err := st.UpsertCollectionItem(r.Context(), domain.CollectionItem{CollectionID: colID, AssetID: req.AssetID, Position: req.Position}); err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncCollections(r.Context(), st)
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "item_added", "id": colID})
	col, err := st.GetCollection(r.Context(), colID)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, s.collectionDTO(col))
}

func (s *Server) handleRemoveCollectionItem(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	colID := r.PathValue("id")
	assetID := r.PathValue("asset_id")
	if err := st.RemoveCollectionItem(r.Context(), colID, assetID); err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncCollections(r.Context(), st)
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "item_removed", "id": colID})
	WriteJSON(w, http.StatusOK, map[string]string{"removed": assetID})
}
