package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	// VaultMaxIngestBytes caps POST /api/v1/vault/assets:ingest requests
	// (512 MiB media payload + 4 MiB multipart form header allowance).
	VaultMaxIngestBytes int64 = (512 << 20) + (4 << 20)

	maxMultipartFieldBytes = 64 << 10
)

// MediaCapRequest is the request body for POST /api/v1/vault/media-cap.
type MediaCapRequest struct {
	AssetID string `json:"asset_id"`
	Variant string `json:"variant,omitempty"`
}

// MediaCapResponse is the response body for POST /api/v1/vault/media-cap.
type MediaCapResponse struct {
	URL       string    `json:"url"`
	Cap       string    `json:"cap"`
	AssetID   string    `json:"asset_id"`
	Variant   string    `json:"variant"`
	ExpiresAt time.Time `json:"expires_at"`
}

// SetMediaServer attaches (or replaces) the loopback MediaServer used by
// POST /api/v1/vault/media-cap.
func (s *Server) SetMediaServer(m *MediaServer) {
	s.mediaServer = m
}

// MediaServer returns the configured loopback MediaServer (may be nil).
func (s *Server) MediaServer() *MediaServer {
	return s.mediaServer
}

func (s *Server) bodyLimitForRequest(r *http.Request) int64 {
	if r.Method == http.MethodPost && (r.URL.Path == "/api/v1/vault/assets:ingest" || r.URL.Path == "/api/v1/packs:import") {
		return VaultMaxIngestBytes
	}
	return s.maxBodyBytes
}

func (s *Server) registerVaultRoutes() {
	// Assets ingest, search, CRUD, and Range content streaming.
	s.mux.HandleFunc("POST /api/v1/vault/assets:ingest", s.handleVaultIngestAsset)
	s.mux.HandleFunc("POST /api/v1/vault/assets:batch", s.handleVaultBatch)
	s.mux.HandleFunc("POST /api/v1/vault/samples:seed", s.handleSeedSamples)
	s.mux.HandleFunc("GET /api/v1/vault/facets", s.handleVaultFacets)
	s.mux.HandleFunc("GET /api/v1/vault/assets", s.handleVaultListAssets)
	s.mux.HandleFunc("GET /api/v1/vault/assets/{id}", s.handleVaultGetAsset)
	s.mux.HandleFunc("PATCH /api/v1/vault/assets/{id}", s.handleVaultPatchAsset)
	s.mux.HandleFunc("DELETE /api/v1/vault/assets/{id}", s.handleVaultDeleteAsset)
	s.mux.HandleFunc("GET /api/v1/vault/assets/{id}/content", s.handleVaultAssetContent)

	// Collections (boards & 9-slot subject kits).
	s.mux.HandleFunc("GET /api/v1/vault/collections", s.handleVaultListCollections)
	s.mux.HandleFunc("POST /api/v1/vault/collections", s.handleVaultCreateCollection)
	s.mux.HandleFunc("PATCH /api/v1/vault/collections/{id}", s.handleVaultPatchCollection)
	s.mux.HandleFunc("DELETE /api/v1/vault/collections/{id}", s.handleVaultDeleteCollection)
	s.mux.HandleFunc("GET /api/v1/vault/collections/{id}", s.handleVaultGetCollection)
	s.mux.HandleFunc("PUT /api/v1/vault/collections/{id}/items", s.handleVaultUpsertCollectionItem)
	s.mux.HandleFunc("POST /api/v1/vault/collections/{id}/items", s.handleVaultUpsertCollectionItem)
	s.mux.HandleFunc("DELETE /api/v1/vault/collections/{id}/items/{asset_id}", s.handleVaultRemoveCollectionItem)

	// Vault-local template_asset_links overlays (never stored in Git repos).
	s.mux.HandleFunc("GET /api/v1/vault/links", s.handleVaultListLinks)
	s.mux.HandleFunc("POST /api/v1/vault/links", s.handleVaultCreateLink)
	s.mux.HandleFunc("DELETE /api/v1/vault/links/{id}", s.handleVaultDeleteLink)

	// Short-lived scoped HMAC capability minting for loopback MediaServer.
	s.mux.HandleFunc("POST /api/v1/vault/media-cap", s.handleVaultMediaCap)
}

func (s *Server) ensureVault(w http.ResponseWriter) (kernel.VaultStore, bool) {
	if !s.ensureService(w) {
		return nil, false
	}
	v := s.svc.Vault()
	if v == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "asset vault is unavailable", nil)
		return nil, false
	}
	return v, true
}

type ingestMetaFields struct {
	title       string
	note        string
	kind        string
	slot        string
	viewID      string
	rights      string
	sensitivity string
	sourceLabel string
	tagsRaw     string
}

func (f *ingestMetaFields) applyField(name, val string) {
	val = strings.TrimSpace(val)
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "title":
		f.title = val
	case "note":
		f.note = val
	case "kind":
		f.kind = val
	case "slot":
		f.slot = val
	case "view_id":
		f.viewID = val
	case "rights":
		f.rights = val
	case "sensitivity":
		f.sensitivity = val
	case "source_label":
		f.sourceLabel = val
	case "tags":
		f.tagsRaw = val
	}
}

func (f ingestMetaFields) toIngestInput(r io.Reader, fallbackTitle string) (kernel.IngestAssetInput, error) {
	tags, err := parseVaultTagsParam(f.tagsRaw)
	if err != nil {
		return kernel.IngestAssetInput{}, err
	}
	title := f.title
	if title == "" {
		title = fallbackTitle
	}
	srcLabel := sanitizeIngestSourceLabel(f.sourceLabel)
	if srcLabel == "" {
		srcLabel = "upload"
	}
	return kernel.IngestAssetInput{
		Reader: r, FilenameHint: fallbackTitle,
		Kind:        domain.AssetKind(f.kind),
		Slot:        domain.AssetSlot(f.slot),
		ViewID:      domain.AssetViewID(f.viewID),
		Title:       SanitizeString(title),
		Note:        SanitizeString(f.note),
		Rights:      domain.AssetRights(f.rights),
		Sensitivity: domain.AssetSensitivity(f.sensitivity),
		SourceLabel: srcLabel,
		Tags:        tags,
	}, nil
}

func (s *Server) handleVaultIngestAsset(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}

	mediaType := ""
	if ct := strings.TrimSpace(r.Header.Get("Content-Type")); ct != "" {
		mt, _, err := mime.ParseMediaType(ct)
		if err != nil {
			writeErrorCode(w, domain.ErrUnsupportedMedia, "invalid Content-Type header", nil)
			return
		}
		mediaType = strings.ToLower(mt)
	}

	var (
		asset     domain.Asset
		dedupeHit bool
		err       error
	)

	if mediaType == "multipart/form-data" {
		asset, dedupeHit, err = s.ingestMultipart(r, vault)
	} else {
		asset, dedupeHit, err = s.ingestRawBody(r, vault)
	}
	if err != nil {
		WriteError(w, err)
		return
	}

	dto := toAssetDTO(asset)
	w.Header().Set("ETag", dto.ETag)
	status := http.StatusCreated
	if dedupeHit {
		status = http.StatusOK
	}
	WriteJSON(w, status, apitypes.IngestAssetResponse{
		Asset:     dto,
		DedupeHit: dedupeHit,
	})
}

func (s *Server) ingestRawBody(r *http.Request, vault kernel.VaultStore) (domain.Asset, bool, error) {
	q := r.URL.Query()
	meta := ingestMetaFields{
		title:       q.Get("title"),
		note:        q.Get("note"),
		kind:        q.Get("kind"),
		slot:        q.Get("slot"),
		viewID:      q.Get("view_id"),
		rights:      q.Get("rights"),
		sensitivity: q.Get("sensitivity"),
		sourceLabel: q.Get("source_label"),
		tagsRaw:     q.Get("tags"),
	}
	in, err := meta.toIngestInput(r.Body, "")
	if err != nil {
		return domain.Asset{}, false, err
	}
	return vault.IngestAsset(r.Context(), in)
}

// ingestMultipart streams the uploaded file directly into vault.IngestAsset
// without buffering up to 512 MiB in memory. Text fields arriving before or
// after the file part are both honored.
func (s *Server) ingestMultipart(r *http.Request, vault kernel.VaultStore) (domain.Asset, bool, error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return domain.Asset{}, false, domain.WrapError(domain.ErrInvalidArgument, "invalid multipart/form-data payload", err)
	}

	var (
		meta        ingestMetaFields
		trailing    ingestMetaFields
		hasTrailing bool
		ingested    bool
		asset       domain.Asset
		dedupeHit   bool
	)

	for {
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			var maxBytesErr *http.MaxBytesError
			if errors.As(err, &maxBytesErr) {
				return domain.Asset{}, false, maxBytesErr
			}
			return domain.Asset{}, false, domain.WrapError(domain.ErrInvalidArgument, "failed reading multipart stream", err)
		}

		name := part.FormName()
		isFilePart := part.FileName() != "" || name == "file" || name == "asset" || name == "media"
		if isFilePart && !ingested {
			fallbackTitle := sanitizeUploadedFilename(part.FileName())
			in, inErr := meta.toIngestInput(part, fallbackTitle)
			if inErr != nil {
				_ = part.Close()
				return domain.Asset{}, false, inErr
			}
			in.FilenameHint = part.FileName()
			// ISO BMFF and WebM share signatures across audio and video tracks.
			declared, _, _ := mime.ParseMediaType(part.Header.Get("Content-Type"))
			switch declared {
			case "audio/mp4":
				in.FilenameHint += ".m4a"
			case "audio/webm":
				in.FilenameHint += ".weba"
			case "text/plain":
				if path.Ext(in.FilenameHint) == "" {
					in.FilenameHint += ".txt"
				}
			}
			asset, dedupeHit, err = vault.IngestAsset(r.Context(), in)
			_ = part.Close()
			if err != nil {
				return domain.Asset{}, false, err
			}
			ingested = true
			continue
		}

		valBytes, readErr := io.ReadAll(io.LimitReader(part, maxMultipartFieldBytes+1))
		_ = part.Close()
		if readErr != nil {
			var maxBytesErr *http.MaxBytesError
			if errors.As(readErr, &maxBytesErr) {
				return domain.Asset{}, false, maxBytesErr
			}
			return domain.Asset{}, false, domain.WrapError(domain.ErrInvalidArgument, "failed reading multipart field", readErr)
		}
		if len(valBytes) > maxMultipartFieldBytes {
			return domain.Asset{}, false, domain.NewError(domain.ErrInvalidArgument, "multipart metadata field exceeds size limit")
		}
		if !ingested {
			meta.applyField(name, string(valBytes))
		} else {
			trailing.applyField(name, string(valBytes))
			hasTrailing = true
		}
	}

	if !ingested {
		return domain.Asset{}, false, domain.NewError(domain.ErrInvalidArgument, "multipart payload must include a file part")
	}

	// If metadata form fields followed the file part on a newly created asset, apply them cleanly.
	if hasTrailing && !dedupeHit {
		patch, okPatch, err := buildTrailingPatch(trailing)
		if err != nil {
			return domain.Asset{}, false, err
		}
		if okPatch {
			updated, upErr := vault.UpdateAsset(r.Context(), asset.ID, asset.Revision, patch)
			if upErr != nil {
				return domain.Asset{}, false, upErr
			}
			asset = updated
		}
	}

	return asset, dedupeHit, nil
}

func buildTrailingPatch(f ingestMetaFields) (kernel.UpdateAssetPatch, bool, error) {
	var (
		p       kernel.UpdateAssetPatch
		changed bool
	)
	if f.title != "" {
		v := SanitizeString(f.title)
		p.Title = &v
		changed = true
	}
	if f.note != "" {
		v := SanitizeString(f.note)
		p.Note = &v
		changed = true
	}
	if f.kind != "" {
		v := domain.AssetKind(f.kind)
		p.Kind = &v
		changed = true
	}
	if f.slot != "" {
		v := domain.AssetSlot(f.slot)
		p.Slot = &v
		changed = true
	}
	if f.viewID != "" {
		v := domain.AssetViewID(f.viewID)
		p.ViewID = &v
		changed = true
	}
	if f.rights != "" {
		v := domain.AssetRights(f.rights)
		p.Rights = &v
		changed = true
	}
	if f.sensitivity != "" {
		v := domain.AssetSensitivity(f.sensitivity)
		p.Sensitivity = &v
		changed = true
	}
	if f.tagsRaw != "" {
		tags, err := parseVaultTagsParam(f.tagsRaw)
		if err != nil {
			return kernel.UpdateAssetPatch{}, false, err
		}
		p.Tags = tags
		p.ReplaceTags = true
		changed = true
	}
	return p, changed, nil
}

func (s *Server) handleVaultListAssets(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}

	q := r.URL.Query()
	limit := 0
	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil || n < 0 {
			writeErrorCode(w, domain.ErrInvalidArgument, "limit must be a non-negative integer", nil)
			return
		}
		limit = n
	}

	tagNS := strings.TrimSpace(q.Get("tag_ns"))
	tagValue := strings.TrimSpace(q.Get("tag_value"))
	if rawTag := strings.TrimSpace(q.Get("tag")); rawTag != "" {
		if ns, val, hasColon := strings.Cut(rawTag, ":"); hasColon {
			tagNS = strings.TrimSpace(ns)
			tagValue = strings.TrimSpace(val)
		} else {
			tagValue = rawTag
		}
	}

	qaParam := strings.TrimSpace(q.Get("qa"))
	if qaParam == "" {
		qaParam = strings.TrimSpace(q.Get("qa_status"))
	}

	viewID := domain.AssetViewID(strings.TrimSpace(q.Get("view_id")))
	if viewID != "" && !viewID.Valid() {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid view_id filter", nil)
		return
	}
	rights := domain.AssetRights(strings.TrimSpace(q.Get("rights")))
	if rights != "" && !rights.Valid() {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid rights filter", nil)
		return
	}
	sensitivity := domain.AssetSensitivity(strings.TrimSpace(q.Get("sensitivity")))
	if sensitivity != "" && !sensitivity.Valid() {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid sensitivity filter", nil)
		return
	}

	visual, err := parseVisualFilters(q)
	if err != nil {
		WriteError(w, err)
		return
	}
	if id := q.Get("collection_id"); id != "" {
		col, err := vault.GetCollection(r.Context(), id)
		if apiErr, ok := domain.AsAPIError(err); ok && apiErr.Code == domain.ErrNotFound {
			WriteJSON(w, http.StatusOK, apitypes.ListAssetsResponse{Items: []apitypes.AssetDTO{}})
			return
		}
		if err != nil {
			WriteError(w, err)
			return
		}
		visual.members = make(map[string]bool, len(col.Items))
		for _, it := range col.Items {
			visual.members[it.AssetID] = true
		}
	}
	includeRestricted := parseBoolDefault(q.Get("include_restricted"), true)
	includeUserPrivate := parseBoolDefault(q.Get("include_user_private"), true)
	cursor := strings.TrimSpace(q.Get("cursor"))

	query := kernel.ListAssetsQuery{
		Query:              strings.TrimSpace(q.Get("q")),
		Kind:               domain.AssetKind(strings.TrimSpace(q.Get("kind"))),
		Slot:               domain.AssetSlot(strings.TrimSpace(q.Get("slot"))),
		QAStatus:           domain.QAStatus(qaParam),
		TagNS:              tagNS,
		TagValue:           tagValue,
		IncludeRestricted:  includeRestricted,
		IncludeUserPrivate: includeUserPrivate,
		Cursor:             cursor,
		Limit:              limit,
	}

	var (
		filtered   []domain.Asset
		total      int
		nextCursor string
	)

	if viewID != "" || rights != "" || sensitivity != "" || visual.active() {
		// Validate cursor before paginating so invalid cursors fail fast.
		start := 0
		if cursor != "" {
			offset, err := strconv.Atoi(cursor)
			if err != nil || offset < 0 {
				writeErrorCode(w, domain.ErrInvalidArgument, "invalid pagination cursor", nil)
				return
			}
			start = offset
		}

		// Collect full store-filtered set across pages before applying HTTP-level filters
		// (matching handleListSolutions in server.go:414-461 without truncating pages).
		scanQuery := query
		scanQuery.Cursor = ""
		scanQuery.Limit = 200
		matched := make([]domain.Asset, 0)
		for {
			page, err := vault.ListAssets(r.Context(), scanQuery)
			if err != nil {
				WriteError(w, err)
				return
			}
			for _, a := range page.Items {
				if viewID != "" && a.ViewID != viewID {
					continue
				}
				if rights != "" && a.Rights != rights {
					continue
				}
				if sensitivity != "" && a.Sensitivity != sensitivity {
					continue
				}
				if visual.matches(a) {
					matched = append(matched, a)
				}
			}
			if page.NextCursor == "" || page.NextCursor == scanQuery.Cursor {
				break
			}
			scanQuery.Cursor = page.NextCursor
		}

		total = len(matched)
		if start > total {
			start = total
		}
		pageSize := limit
		if pageSize <= 0 {
			pageSize = 50
		}
		if pageSize > 200 {
			pageSize = 200
		}
		end := total
		if start+pageSize < end {
			end = start + pageSize
			nextCursor = strconv.Itoa(end)
		}
		filtered = matched[start:end]
	} else {
		page, err := vault.ListAssets(r.Context(), query)
		if err != nil {
			WriteError(w, err)
			return
		}
		filtered = page.Items
		total = page.Total
		nextCursor = page.NextCursor
	}

	items := make([]apitypes.AssetDTO, len(filtered))
	for i, a := range filtered {
		items[i] = toAssetDTO(a)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListAssetsResponse{
		Items:      items,
		Total:      total,
		NextCursor: nextCursor,
	})
}

func (s *Server) handleVaultGetAsset(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	asset, err := vault.GetAsset(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	dto := toAssetDTO(asset)
	w.Header().Set("ETag", dto.ETag)
	WriteJSON(w, http.StatusOK, dto)
}

func (s *Server) handleVaultPatchAsset(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	expectedRev, okRev := s.requireVaultIfMatch(w, r, vault, id)
	if !okRev {
		return
	}

	var req apitypes.UpdateAssetRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}

	patch := kernel.UpdateAssetPatch{}
	if req.Title != nil {
		v := SanitizeString(*req.Title)
		patch.Title = &v
	}
	if req.Note != nil {
		v := SanitizeString(*req.Note)
		patch.Note = &v
	}
	if req.Kind != nil {
		v := domain.AssetKind(*req.Kind)
		patch.Kind = &v
	}
	if req.Slot != nil {
		v := domain.AssetSlot(*req.Slot)
		patch.Slot = &v
	}
	if req.ViewID != nil {
		v := domain.AssetViewID(*req.ViewID)
		patch.ViewID = &v
	}
	if req.Rights != nil {
		v := domain.AssetRights(*req.Rights)
		patch.Rights = &v
	}
	if req.Sensitivity != nil {
		v := domain.AssetSensitivity(*req.Sensitivity)
		patch.Sensitivity = &v
	}
	if req.QAStatus != nil {
		v := domain.QAStatus(*req.QAStatus)
		patch.QAStatus = &v
	}
	if req.Tags != nil {
		patch.ReplaceTags = true
		patch.Tags = make([]domain.AssetTag, len(req.Tags))
		for i, t := range req.Tags {
			patch.Tags[i] = domain.AssetTag{NS: t.NS, Value: t.Value}
		}
	}

	updated, err := vault.UpdateAsset(r.Context(), id, expectedRev, patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	dto := toAssetDTO(updated)
	w.Header().Set("ETag", dto.ETag)
	WriteJSON(w, http.StatusOK, dto)
}

func (s *Server) handleVaultDeleteAsset(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	expectedRev, okRev := s.requireVaultIfMatch(w, r, vault, id)
	if !okRev {
		return
	}

	if err := vault.DeleteAsset(r.Context(), id, expectedRev); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": id})
}

func (s *Server) handleVaultAssetContent(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	variant, err := normalizeMediaVariant(r.URL.Query().Get("variant"))
	if err != nil {
		WriteError(w, err)
		return
	}

	rsc, mimeType, _, err := vault.OpenAssetContent(r.Context(), id, variant)
	if err != nil {
		WriteError(w, err)
		return
	}
	defer rsc.Close()

	var modTime time.Time
	if asset, aErr := vault.GetAsset(r.Context(), id); aErr == nil {
		if asset.Blob != nil && !asset.Blob.CreatedAt.IsZero() {
			modTime = asset.Blob.CreatedAt
		} else {
			modTime = asset.CreatedAt
		}
		if asset.BlobSHA256 != "" {
			w.Header().Set("ETag", fmt.Sprintf(`"sha256:%s:%s"`, asset.BlobSHA256, variant))
		}
	}

	if mimeType != "" {
		w.Header().Set("Content-Type", mimeType)
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if variant == "thumb256" || variant == "preview1024" {
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "private, no-cache")
	}

	setMediaSecurity(w, mimeType)
	http.ServeContent(w, r, "", modTime, rsc)
}

func (s *Server) handleVaultListCollections(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	kind := domain.CollectionKind(strings.TrimSpace(r.URL.Query().Get("kind")))
	cols, err := vault.ListCollections(r.Context(), kind)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.CollectionDTO, len(cols))
	for i, c := range cols {
		items[i] = toCollectionDTO(c)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListCollectionsResponse{Items: items})
}

func (s *Server) handleVaultCreateCollection(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	var req apitypes.CreateCollectionRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	created, err := vault.CreateCollection(r.Context(), domain.Collection{
		Kind:         domain.CollectionKind(req.Kind),
		Name:         SanitizeString(req.Name),
		DefaultsJSON: sanitizeRawJSON(req.DefaultsJSON),
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	dto := toCollectionDTO(created)
	w.Header().Set("ETag", dto.ETag)
	WriteJSON(w, http.StatusCreated, dto)
}

func (s *Server) handleVaultGetCollection(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	col, err := vault.GetCollection(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	dto := toCollectionDTO(col)
	w.Header().Set("ETag", dto.ETag)
	WriteJSON(w, http.StatusOK, dto)
}

// A malformed ETag cannot match a stored revision (which starts at one).
// Let the store distinguish a missing collection from a revision conflict.
func collectionIfMatch(w http.ResponseWriter, r *http.Request) (int64, bool) {
	raw := strings.TrimSpace(r.Header.Get("If-Match"))
	if raw == "" {
		writeErrorCode(w, domain.ErrPreconditionRequired, "If-Match header is required", nil)
		return 0, false
	}
	rev, _ := parseVaultETagRevision(raw)
	return rev, true
}

func (s *Server) handleVaultPatchCollection(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	rev, ok := collectionIfMatch(w, r)
	if !ok {
		return
	}
	var req *apitypes.UpdateCollectionRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	if req == nil {
		writeErrorCode(w, domain.ErrInvalidArgument, "collection patch must be an object", nil)
		return
	}
	patch := kernel.UpdateCollectionPatch{Kind: (*domain.CollectionKind)(req.Kind), DefaultsJSON: sanitizeRawJSON(req.DefaultsJSON)}
	if req.Name != nil {
		name := SanitizeString(*req.Name)
		patch.Name = &name
	}
	col, err := vault.UpdateCollection(r.Context(), r.PathValue("id"), rev, patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	dto := toCollectionDTO(col)
	w.Header().Set("ETag", dto.ETag)
	WriteJSON(w, http.StatusOK, dto)
}

func (s *Server) handleVaultDeleteCollection(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	rev, ok := collectionIfMatch(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := vault.DeleteCollection(r.Context(), id, rev); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": SanitizeString(id)})
}

func (s *Server) handleVaultUpsertCollectionItem(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	colID := r.PathValue("id")
	var req apitypes.UpsertCollectionItemRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	if err := vault.UpsertCollectionItem(r.Context(), domain.CollectionItem{
		CollectionID: colID,
		AssetID:      req.AssetID,
		Position:     req.Position,
		BindingRole:  SanitizeString(req.BindingRole),
		InheritJSON:  sanitizeRawJSON(req.InheritJSON),
		ForbidJSON:   sanitizeRawJSON(req.ForbidJSON),
	}); err != nil {
		WriteError(w, err)
		return
	}
	col, err := vault.GetCollection(r.Context(), colID)
	if err != nil {
		WriteError(w, err)
		return
	}
	dto := toCollectionDTO(col)
	w.Header().Set("ETag", dto.ETag)
	WriteJSON(w, http.StatusOK, dto)
}

func (s *Server) handleVaultRemoveCollectionItem(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	colID := r.PathValue("id")
	assetID := r.PathValue("asset_id")
	if err := vault.RemoveCollectionItem(r.Context(), colID, assetID); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{
		"collection_id": colID,
		"removed":       assetID,
	})
}

func (s *Server) handleVaultListLinks(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	q := r.URL.Query()
	links, err := vault.ListLinks(
		r.Context(),
		strings.TrimSpace(q.Get("solution_ref")),
		strings.TrimSpace(q.Get("role")),
		strings.TrimSpace(q.Get("locale")),
	)
	if err != nil {
		WriteError(w, err)
		return
	}
	currentDigest := strings.TrimSpace(q.Get("current_digest"))
	repoIDFilter := strings.TrimSpace(q.Get("repo_id"))
	assetIDFilter := strings.TrimSpace(q.Get("asset_id"))
	purposeFilter := parsePurposeSet(q.Get("purpose"))

	items := make([]apitypes.TemplateAssetLinkDTO, 0, len(links))
	for _, l := range links {
		if repoIDFilter != "" && l.RepoID != repoIDFilter {
			continue
		}
		if assetIDFilter != "" && l.AssetID != assetIDFilter {
			continue
		}
		if len(purposeFilter) > 0 {
			if _, match := purposeFilter[string(l.Purpose)]; !match {
				continue
			}
		}
		if currentDigest != "" && l.PinnedTemplateDigest != "" && l.PinnedTemplateDigest != currentDigest {
			l.TemplateDrifted = true
		}
		items = append(items, toTemplateAssetLinkDTO(l))
	}
	WriteJSON(w, http.StatusOK, apitypes.ListTemplateAssetLinksResponse{Items: items})
}

func parsePurposeSet(raw string) map[string]struct{} {
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil
	}
	out := make(map[string]struct{})
	for _, part := range strings.Split(s, ",") {
		p := strings.TrimSpace(part)
		if p != "" {
			out[p] = struct{}{}
		}
	}
	return out
}

func (s *Server) handleVaultCreateLink(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	var req apitypes.CreateTemplateAssetLinkRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	link, err := vault.CreateLink(r.Context(), domain.TemplateAssetLink{
		AssetID:              req.AssetID,
		RepoID:               req.RepoID,
		SolutionRef:          req.SolutionRef,
		Role:                 req.Role,
		Locale:               req.Locale,
		Purpose:              domain.LinkPurpose(req.Purpose),
		PinnedTemplateDigest: req.PinnedTemplateDigest,
		BindingJSON:          sanitizeRawJSON(req.BindingJSON),
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toTemplateAssetLinkDTO(link))
}

func (s *Server) handleVaultDeleteLink(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := vault.DeleteLink(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": id})
}

func (s *Server) handleVaultMediaCap(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	if s.mediaServer == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "media capability server is not enabled", nil)
		return
	}

	var req MediaCapRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	assetID := strings.TrimSpace(req.AssetID)
	if assetID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "asset_id is required", nil)
		return
	}
	variant, err := normalizeMediaVariant(req.Variant)
	if err != nil {
		WriteError(w, err)
		return
	}

	// Ensure asset exists and is active before minting capability.
	if _, err := vault.GetAsset(r.Context(), assetID); err != nil {
		WriteError(w, err)
		return
	}

	capInfo, err := s.mediaServer.IssueCapability(assetID, variant)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, MediaCapResponse{
		URL:       capInfo.URL,
		Cap:       capInfo.Cap,
		AssetID:   capInfo.AssetID,
		Variant:   capInfo.Variant,
		ExpiresAt: capInfo.ExpiresAt,
	})
}

func (s *Server) requireVaultIfMatch(w http.ResponseWriter, r *http.Request, vault kernel.VaultStore, id string) (int64, bool) {
	raw := strings.TrimSpace(r.Header.Get("If-Match"))
	if raw == "" {
		writeErrorCode(w, domain.ErrPreconditionRequired, "If-Match header is required", nil)
		return 0, false
	}
	rev, ok := parseVaultETagRevision(raw)
	if ok {
		return rev, true
	}
	// Non-numeric / mismatched ETag: verify whether asset exists so we return 404 or 412 with current ETag.
	cur, err := vault.GetAsset(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return 0, false
	}
	writeErrorCode(w, domain.ErrRevisionConflict, "asset revision mismatch", map[string]any{
		"current":          formatVaultETag(cur.Revision),
		"current_revision": cur.Revision,
	})
	return 0, false
}

func formatVaultETag(revision int64) string {
	return fmt.Sprintf(`W/"%d"`, revision)
}

func parseVaultETagRevision(raw string) (int64, bool) {
	s := strings.TrimSpace(raw)
	s = strings.TrimPrefix(s, "W/")
	s = strings.TrimPrefix(s, "w/")
	s = strings.Trim(s, `"`)
	rev, err := strconv.ParseInt(s, 10, 64)
	if err != nil || rev <= 0 {
		return 0, false
	}
	return rev, true
}

func parseBoolDefault(raw string, def bool) bool {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "1", "true", "yes":
		return true
	case "0", "false", "no":
		return false
	default:
		return def
	}
}

func parseVaultTagsParam(raw string) ([]domain.AssetTag, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil, nil
	}
	if strings.HasPrefix(s, "[") {
		var dtoTags []apitypes.AssetTagDTO
		if err := json.Unmarshal([]byte(s), &dtoTags); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "tags JSON must be an array of {ns, value}")
		}
		out := make([]domain.AssetTag, len(dtoTags))
		for i, t := range dtoTags {
			out[i] = domain.AssetTag{NS: t.NS, Value: t.Value}
		}
		return out, nil
	}
	parts := strings.Split(s, ",")
	out := make([]domain.AssetTag, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		ns, val, ok := strings.Cut(part, ":")
		if !ok {
			return nil, domain.NewError(domain.ErrInvalidArgument, "tags must use ns:value format")
		}
		out = append(out, domain.AssetTag{NS: strings.TrimSpace(ns), Value: strings.TrimSpace(val)})
	}
	return out, nil
}

func sanitizeUploadedFilename(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	s = strings.ReplaceAll(s, `\`, "/")
	base := path.Base(s)
	if base == "." || base == "/" || base == ".." {
		return ""
	}
	if ext := path.Ext(base); ext != "" && len(ext) < len(base) {
		base = strings.TrimSuffix(base, ext)
	}
	return SanitizeString(base)
}

func sanitizeIngestSourceLabel(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.ContainsAny(s, `/\`) || ContainsHostAbsolutePath(s) {
		return "upload"
	}
	return s
}

func toBlobMetaDTO(b *domain.BlobMeta) *apitypes.BlobMetaDTO {
	if b == nil {
		return nil
	}
	return &apitypes.BlobMetaDTO{
		SHA256: b.SHA256,
		Size:   b.Size,
		MIME:   b.MIME, MediaKind: b.MediaKind, DurationMS: b.DurationMS,
		Width:            b.Width,
		Height:           b.Height,
		HasAlpha:         b.HasAlpha,
		AlphaCoverage:    b.AlphaCoverage,
		EdgeFringeRatio:  b.EdgeFringeRatio,
		FakeAlphaSuspect: b.FakeAlphaSuspect,
		Palette:          b.Palette,
		AnalysisVersion:  b.AnalysisVersion,
		CreatedAt:        b.CreatedAt,
	}
}

func toAssetDTO(a domain.Asset) apitypes.AssetDTO {
	var tags []apitypes.AssetTagDTO
	if len(a.Tags) > 0 {
		tags = make([]apitypes.AssetTagDTO, len(a.Tags))
		for i, t := range a.Tags {
			tags[i] = apitypes.AssetTagDTO{NS: t.NS, Value: t.Value}
		}
	}
	return apitypes.AssetDTO{
		ID:          a.ID,
		BlobSHA256:  a.BlobSHA256,
		Blob:        toBlobMetaDTO(a.Blob),
		Kind:        string(a.Kind),
		Slot:        string(a.Slot),
		ViewID:      string(a.ViewID),
		Title:       SanitizeString(a.Title),
		Note:        SanitizeString(a.Note),
		Rights:      string(a.Rights),
		Sensitivity: string(a.Sensitivity),
		QAStatus:    string(a.QAStatus),
		SourceLabel: sanitizeIngestSourceLabel(a.SourceLabel),
		Tags:        tags,
		ThumbURL:    fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=thumb256", a.ID),
		PreviewURL:  fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=preview1024", a.ID),
		MediaURL:    fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=original", a.ID),
		Revision:    a.Revision,
		ETag:        formatVaultETag(a.Revision),
		CreatedAt:   a.CreatedAt,
		UpdatedAt:   a.UpdatedAt,
	}
}

func toCollectionDTO(c domain.Collection) apitypes.CollectionDTO {
	items := make([]apitypes.CollectionItemDTO, len(c.Items))
	for i, it := range c.Items {
		items[i] = apitypes.CollectionItemDTO{
			CollectionID: SanitizeString(it.CollectionID),
			AssetID:      SanitizeString(it.AssetID),
			Position:     it.Position,
			BindingRole:  SanitizeString(it.BindingRole),
			InheritJSON:  sanitizeRawJSON(it.InheritJSON),
			ForbidJSON:   sanitizeRawJSON(it.ForbidJSON),
		}
	}
	return apitypes.CollectionDTO{
		ID:           SanitizeString(c.ID),
		Kind:         string(c.Kind),
		Name:         SanitizeString(c.Name),
		DefaultsJSON: sanitizeRawJSON(c.DefaultsJSON),
		Items:        items,
		Revision:     c.Revision,
		ETag:         formatVaultETag(c.Revision),
		CreatedAt:    c.CreatedAt,
		UpdatedAt:    c.UpdatedAt,
	}
}

func toTemplateAssetLinkDTO(l domain.TemplateAssetLink) apitypes.TemplateAssetLinkDTO {
	return apitypes.TemplateAssetLinkDTO{
		ID:                   l.ID,
		AssetID:              l.AssetID,
		RepoID:               l.RepoID,
		SolutionRef:          l.SolutionRef,
		Role:                 l.Role,
		Locale:               l.Locale,
		Purpose:              string(l.Purpose),
		PinnedTemplateDigest: l.PinnedTemplateDigest,
		TemplateDrifted:      l.TemplateDrifted,
		BindingJSON:          sanitizeRawJSON(l.BindingJSON),
		CreatedAt:            l.CreatedAt,
	}
}
