package httpapi

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/pack"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) handleListProjects(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	list, err := st.ListProjects(r.Context(), domain.ProjectStage(r.URL.Query().Get("stage")))
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.CreatorProjectDTO, len(list))
	for i, p := range list {
		items[i] = s.projectDTO(p)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListProjectsResponse{Items: items})
}

func (s *Server) handleCreateProject(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateProjectRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	p, err := st.CreateProject(r.Context(), domain.CreatorProject{
		Title: req.Title, Summary: req.Summary, Stage: domain.ProjectStage(req.Stage),
		MarkdownDoc: req.MarkdownDoc, CoverAssetID: req.CoverAssetID, LicenseTier: domain.LicenseTier(req.LicenseTier),
		PriceCents: req.PriceCents, Currency: req.Currency, Tags: req.Tags,
	}, req.AssetIDs)
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncProjects(r.Context(), st)
	}
	s.publishEvent(r.Context(), domain.EventCreatorProject, map[string]string{"op": "created", "id": p.ID})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusCreated, s.projectDTO(p))
}

func (s *Server) handleGetProject(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	p, err := st.GetProject(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, s.projectDTO(p))
}

func validCheckout(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Hostname() != ""
}

func projectCurrency(raw string) string {
	switch cur := strings.ToUpper(strings.TrimSpace(raw)); cur {
	case "EUR", "CNY":
		return cur
	default:
		return "USD"
	}
}

func (s *Server) handlePatchProject(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchProjectRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if req.ShowcaseURL != nil {
		*req.ShowcaseURL = strings.TrimSpace(*req.ShowcaseURL)
		if *req.ShowcaseURL != "" && !validCheckout(*req.ShowcaseURL) {
			writeErrorCode(w, domain.ErrInvalidArgument, "showcase_url requires an HTTPS URL with a host", nil)
			return
		}
	}
	if req.Currency != nil {
		*req.Currency = projectCurrency(*req.Currency)
	}
	patch := store.ProjectPatch{
		Title: req.Title, Summary: req.Summary, MarkdownDoc: req.MarkdownDoc, CoverAssetID: req.CoverAssetID,
		PriceCents: req.PriceCents, Currency: req.Currency, SalesCount: req.SalesCount, RevenueCents: req.RevenueCents,
		ShowcaseURL: req.ShowcaseURL, HideBranding: req.HideBranding, CustomFooter: req.CustomFooter, Tags: req.Tags,
		AppendMarkdown: req.AppendMarkdown,
	}
	if req.AppendMarkdown != nil && req.MarkdownDoc != nil {
		writeErrorCode(w, domain.ErrInvalidArgument, "send markdown_doc or append_markdown, not both", nil)
		return
	}
	if req.Stage != nil {
		v := domain.ProjectStage(*req.Stage)
		patch.Stage = &v
	}
	if req.LicenseTier != nil {
		v := domain.LicenseTier(*req.LicenseTier)
		patch.LicenseTier = &v
	}
	if req.Title != nil || req.Summary != nil || req.MarkdownDoc != nil || req.AppendMarkdown != nil {
		cur, getErr := st.GetProject(r.Context(), r.PathValue("id"))
		if getErr != nil {
			WriteError(w, getErr)
			return
		}
		changed := (req.Title != nil && *req.Title != cur.Title) ||
			(req.Summary != nil && *req.Summary != cur.Summary) ||
			(req.MarkdownDoc != nil && *req.MarkdownDoc != cur.MarkdownDoc) ||
			(req.AppendMarkdown != nil && strings.TrimSpace(*req.AppendMarkdown) != "")
		if changed {
			if _, saveErr := st.SaveProjectRevision(r.Context(), cur.ID, cur.Title, cur.Summary, cur.MarkdownDoc, "user", "edit"); saveErr != nil {
				WriteError(w, saveErr)
				return
			}
		}
	}
	p, err := st.UpdateProject(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncProjects(r.Context(), st)
	}
	s.publishEvent(r.Context(), domain.EventCreatorProject, map[string]string{"op": "updated", "id": p.ID, "stage": string(p.Stage)})
	// A doc edit can add/remove wikilinks or weft:// mentions in either
	// direction, and a title change alters every wikiBase match, so all
	// backlinks are busted.
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, s.projectDTO(p))
}

func (s *Server) handleDeleteProject(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteProject(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncProjects(r.Context(), st)
	}
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleLinkProjectAsset(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.LinkProjectAssetRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	p, err := st.LinkProjectAsset(r.Context(), r.PathValue("id"), req.AssetID, domain.ProjectAssetRole(req.Role), req.Position)
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncProjects(r.Context(), st)
	}
	s.publishEvent(r.Context(), domain.EventCreatorProject, map[string]string{"op": "updated", "id": p.ID, "stage": string(p.Stage)})
	// Shared assets are a backlink source across projects.
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, s.projectDTO(p))
}

func (s *Server) handleUnlinkProjectAsset(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	assetID := r.PathValue("asset_id")
	if err := st.UnlinkProjectAsset(r.Context(), r.PathValue("id"), assetID); err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncProjects(r.Context(), st)
	}
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, map[string]string{"removed": assetID})
}

func (s *Server) handleProjectAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || strings.TrimSpace(id) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown project action", nil)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	switch action {
	case "promote":
		var req apitypes.PromoteProjectRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		p, cascaded, err := st.PromoteProject(r.Context(), id, domain.ProjectStage(req.Stage), req.CascadeAssets)
		if err != nil {
			WriteError(w, err)
			return
		}
		if s.index != nil {
			s.index.SyncProjects(r.Context(), st)
			s.syncIndexAssets(r.Context(), st, cascaded)
		}
		s.publishEvent(r.Context(), domain.EventCreatorProject, map[string]string{"op": "promoted", "id": p.ID, "stage": string(p.Stage)})
		s.invalidateCacheDomains(projectMutationDomains...)
		WriteJSON(w, http.StatusOK, s.projectDTO(p))
	case "export-pack":
		if s.vaultSvc == nil {
			writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
			return
		}
		started := time.Now()
		var req apitypes.ExportPackRequest
		_ = decodeJSONBody(r, &req)
		proj, err := st.GetProject(r.Context(), id)
		if err != nil {
			WriteError(w, err)
			return
		}
		packer, err := pack.NewPackerFromService(s.vaultSvc)
		if err != nil {
			WriteError(w, err)
			return
		}
		var buf bytes.Buffer
		if _, err := packer.ExportToWriter(r.Context(), &buf, pack.ExportOptions{ProjectID: proj.ID, IncludePrivate: req.IncludePrivate}); err != nil {
			WriteError(w, err)
			return
		}
		_ = st.IncrementProjectExport(r.Context(), proj.ID)
		if s.index != nil {
			s.index.SyncProjects(r.Context(), st)
		}
		s.recordTelemetry(r.Context(), "pack_export", proj.Slug, "ok", time.Since(started))
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.weftpack"`, proj.Slug))
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(buf.Bytes())
	case "sync-tasks":
		s.handleSyncProjectTasks(w, r, id)
	case "to-prototype":
		svc, ok := s.ensureProtoSvc(w)
		if !ok {
			return
		}
		var req apitypes.SynthesizePrototypeFromProjectRequest
		_ = decodeJSONBody(r, &req)
		if strings.TrimSpace(req.Locale) == "" {
			req.Locale = requestLocale(r)
		}
		proto, err := svc.SynthesizeFromProject(r.Context(), id, req)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusCreated, toPrototypeDTO(proto))
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown project action", nil)
	}
}

func (s *Server) handleImportPack(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "multipart file field is required"))
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "multipart file field is required"))
		return
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, MaxUploadBodyBytes))
	if err != nil {
		WriteError(w, err)
		return
	}
	dryRun := r.URL.Query().Get("dry_run") == "true"
	s.publishEvent(r.Context(), domain.EventShareProgress, map[string]any{"phase": "started", "operation": "import", "dry_run": dryRun, "bytes": len(raw)})
	packer, err := pack.NewPackerFromService(s.vaultSvc)
	if err != nil {
		WriteError(w, err)
		return
	}
	res, err := packer.ImportFromReaderAt(r.Context(), bytes.NewReader(raw), int64(len(raw)), dryRun)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventShareProgress, map[string]any{"phase": "completed", "operation": "import", "dry_run": dryRun, "bytes": len(raw), "imported": res.Imported, "blobs_imported": res.BlobsImported})
	if !dryRun && s.index != nil {
		_ = s.index.Hydrate(r.Context(), s.vaultSvc.Store())
	}
	if !dryRun {
		s.invalidateCacheDomains(vaultWideMutationDomains...)
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleListChanges(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := st.ListChanges(r.Context(), limit)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.ChangeLogDTO, len(list))
	for i, c := range list {
		items[i] = apitypes.ChangeLogDTO{ID: c.ID, Actor: c.Actor, Summary: c.Summary, AffectedCount: c.AffectedCount, Undone: c.Undone, CreatedAt: c.CreatedAt}
	}
	WriteJSON(w, http.StatusOK, apitypes.ListChangesResponse{Items: items})
}

func (s *Server) resolveChangeTargets(req apitypes.ChangeSpecRequest) []domain.Asset {
	if s.index == nil {
		return nil
	}
	if len(req.AssetIDs) > 0 {
		out := make([]domain.Asset, 0, len(req.AssetIDs))
		for _, id := range req.AssetIDs {
			if a, ok := s.index.GetAsset(id); ok {
				out = append(out, a)
			}
		}
		return out
	}
	if strings.TrimSpace(req.Query) != "" {
		return s.index.Search(index.SearchRequest{Query: req.Query, Limit: 200, IncludeRestricted: true, IncludeUserPrivate: true}).Items
	}
	return nil
}

func (s *Server) handlePreviewChanges(w http.ResponseWriter, r *http.Request) {
	var req apitypes.ChangeSpecRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	targets := s.resolveChangeTargets(req)
	remSet := map[string]bool{}
	for _, raw := range req.RemoveTags {
		if t, err := domain.ParseTag(raw); err == nil {
			remSet[t.Key()] = true
		}
	}
	var addKeys []string
	for _, raw := range req.AddTags {
		if t, err := domain.ParseTag(raw); err == nil {
			addKeys = append(addKeys, t.Key())
		}
	}
	sample := make([]apitypes.ChangePreviewItemDTO, 0, min(20, len(targets)))
	for i := 0; i < min(20, len(targets)); i++ {
		a := targets[i]
		beforeTags, afterTags, afterSet := make([]string, 0, len(a.Tags)), []string{}, map[string]bool{}
		for _, t := range a.Tags {
			k := t.Key()
			beforeTags = append(beforeTags, k)
			if !remSet[k] {
				afterSet[k] = true
				afterTags = append(afterTags, k)
			}
		}
		for _, k := range addKeys {
			if !afterSet[k] {
				afterSet[k] = true
				afterTags = append(afterTags, k)
			}
		}
		afterStage := string(a.Stage)
		if req.Stage != nil && *req.Stage != "" {
			afterStage = *req.Stage
		}
		sample = append(sample, apitypes.ChangePreviewItemDTO{
			ID: a.ID, Title: a.Title, BeforeTags: beforeTags, AfterTags: afterTags, BeforeStage: string(a.Stage), AfterStage: afterStage,
		})
	}
	WriteJSON(w, http.StatusOK, apitypes.ChangePreviewResponse{MatchedCount: len(targets), SampleItems: sample})
}

func (s *Server) handleApplyChanges(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.ChangeSpecRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	targets := s.resolveChangeTargets(req)
	ids := make([]string, len(targets))
	for i, a := range targets {
		ids[i] = a.ID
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
	spec := store.BatchMutationSpec{Actor: req.Actor, AssetIDs: ids, Rating: req.Rating, AddTags: addTags, RemoveTags: remTags}
	if req.Stage != nil && *req.Stage != "" {
		v := domain.AssetStage(*req.Stage)
		spec.Stage = &v
	}
	res, err := st.BatchMutateAssets(r.Context(), spec)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, res.UpdatedIDs)
	s.publishEvent(r.Context(), domain.EventCreatorChange, map[string]any{"change_id": res.ChangeID})
	s.invalidateCacheDomains(vaultWideMutationDomains...)
	WriteJSON(w, http.StatusOK, apitypes.ChangeApplyResponse{ChangeID: res.ChangeID, AffectedCount: len(res.UpdatedIDs)})
}

func (s *Server) handleUndoChanges(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UndoChangeRequest
	_ = decodeJSONBody(r, &req)
	undoneID, restoredIDs, err := st.UndoChange(r.Context(), req.ChangeID)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, restoredIDs)
	if s.index != nil {
		s.index.SyncCollections(r.Context(), st)
	}
	s.invalidateCacheDomains(vaultWideMutationDomains...)
	s.publishEvent(r.Context(), domain.EventCreatorChange, map[string]any{"undone_change_id": undoneID})
	s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]string{"op": "undo", "change_id": undoneID})
	WriteJSON(w, http.StatusOK, apitypes.UndoChangeResponse{UndoneChangeID: undoneID, RestoredCount: len(restoredIDs)})
}
