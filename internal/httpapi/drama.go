package httpapi

import (
	"context"
	"io"
	"net/http"
	"os"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/drama"
	"github.com/yeisme/weft/internal/export"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/pack"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerStudioRoutes() {
	s.mux.HandleFunc("GET /api/v1/drama/projects", s.listDrama)
	s.mux.HandleFunc("POST /api/v1/drama/projects", s.createDrama)
	s.mux.HandleFunc("GET /api/v1/drama/projects/{id}", s.dramaProject)
	s.mux.HandleFunc("PATCH /api/v1/drama/projects/{id}", s.dramaProject)
	s.mux.HandleFunc("DELETE /api/v1/drama/projects/{id}", s.dramaProject)
	s.mux.HandleFunc("POST /api/v1/drama/projects/{id}/items", s.dramaItem)
	s.mux.HandleFunc("PATCH /api/v1/drama/projects/{id}/items/{item_id}", s.dramaItem)
	s.mux.HandleFunc("DELETE /api/v1/drama/projects/{id}/items/{item_id}", s.dramaItem)
	s.mux.HandleFunc("POST /api/v1/drama/projects:seed-demo", s.seedDrama)
	s.mux.HandleFunc("POST /api/v1/drama/projects/{id}", s.dramaAction)
	s.mux.HandleFunc("POST /api/v1/packs:import", s.importPack)
	s.mux.HandleFunc("GET /api/v1/analytics/overview", s.analyticsOverview)
	s.mux.HandleFunc("GET /api/v1/remotes", s.listRemotes)
	s.mux.HandleFunc("POST /api/v1/remotes", s.createRemote)
	s.mux.HandleFunc("DELETE /api/v1/remotes/{id}", s.deleteRemote)
	s.mux.HandleFunc("POST /api/v1/remotes/{id}", s.remoteAction)
	s.mux.HandleFunc("GET /api/v1/remotes/{id}/catalog", s.remoteCatalog)
}

func dramaDTO(p domain.DramaProject) apitypes.DramaProjectDTO {
	dto := apitypes.DramaProjectDTO{ID: p.ID, Title: p.Title, Genre: p.Genre, Icon: p.Icon, AccentColor: p.AccentColor, RecipeID: p.RecipeID, RepoID: p.RepoID, Summary: p.Summary, BibleJSON: p.BibleJSON, Revision: p.Revision, CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt, ETag: formatVaultETag(p.Revision), Items: []apitypes.DramaStageItemDTO{}, StageCounts: map[string]apitypes.DramaStageCountDTO{}}
	for _, stage := range domain.DramaStages {
		dto.StageCounts[stage] = apitypes.DramaStageCountDTO{}
	}
	for _, it := range p.Items {
		dto.Items = append(dto.Items, apitypes.DramaStageItemDTO(it))
		n := dto.StageCounts[it.Stage]
		n.Total++
		if it.Status == "ready" || it.Status == "approved" {
			n.Ready++
		}
		if it.Status == "approved" {
			n.Approved++
		}
		dto.StageCounts[it.Stage] = n
	}
	return dto
}

func writeDrama(w http.ResponseWriter, status int, p domain.DramaProject) {
	dto := dramaDTO(p)
	w.Header().Set("ETag", dto.ETag)
	WriteJSON(w, status, dto)
}

func (s *Server) listDrama(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	ps, e := v.ListDramaProjects(r.Context())
	if e != nil {
		WriteError(w, e)
		return
	}
	out := apitypes.ListDramaProjectsResponse{Items: []apitypes.DramaProjectDTO{}}
	for _, p := range ps {
		out.Items = append(out.Items, dramaDTO(p))
	}
	WriteJSON(w, 200, out)
}

func (s *Server) createDrama(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	var req apitypes.CreateDramaProjectRequest
	if e := decodeJSONBody(r, &req); e != nil {
		WriteError(w, e)
		return
	}
	p := domain.DramaProject{Title: req.Title, Genre: req.Genre, Icon: req.Icon, AccentColor: req.AccentColor, RecipeID: req.RecipeID, RepoID: req.RepoID, Summary: req.Summary, BibleJSON: req.BibleJSON}
	if req.BootstrapFromBlueprint {
		drama.Bootstrap(&p)
	}
	p, e := v.CreateDramaProject(r.Context(), p)
	if e != nil {
		WriteError(w, e)
		return
	}
	writeDrama(w, 201, p)
}

func (s *Server) dramaProject(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	ctx := r.Context()
	id := r.PathValue("id")
	if r.Method == "GET" {
		p, e := v.GetDramaProject(ctx, id)
		if e != nil {
			WriteError(w, e)
			return
		}
		writeDrama(w, 200, p)
		return
	}
	rev, ok := collectionIfMatch(w, r)
	if !ok {
		return
	}
	if r.Method == "DELETE" {
		if e := v.DeleteDramaProject(ctx, id, rev); e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 200, map[string]string{"deleted": id})
		return
	}
	var req apitypes.UpdateDramaProjectRequest
	if e := decodeJSONBody(r, &req); e != nil {
		WriteError(w, e)
		return
	}
	p, e := v.UpdateDramaProject(ctx, id, rev, domain.DramaProjectPatch(req))
	if e != nil {
		WriteError(w, e)
		return
	}
	writeDrama(w, 200, p)
}

func (s *Server) dramaItem(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	ctx := r.Context()
	pid, id := r.PathValue("id"), r.PathValue("item_id")
	switch r.Method {
	case "DELETE":
		if e := v.DeleteDramaStageItem(ctx, pid, id); e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 200, map[string]string{"deleted": id})
	case "PATCH":
		var req apitypes.UpdateDramaStageItemRequest
		if e := decodeJSONBody(r, &req); e != nil {
			WriteError(w, e)
			return
		}
		it, e := v.UpdateDramaStageItem(ctx, pid, id, domain.DramaStageItemPatch(req))
		if e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 200, apitypes.DramaStageItemDTO(it))
	case "POST":
		var req apitypes.CreateDramaStageItemRequest
		if e := decodeJSONBody(r, &req); e != nil {
			WriteError(w, e)
			return
		}
		it, e := v.CreateDramaStageItem(ctx, pid, itemFromRequest(req))
		if e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 201, apitypes.DramaStageItemDTO(it))
	}
}

func itemFromRequest(req apitypes.CreateDramaStageItemRequest) domain.DramaStageItem {
	return domain.DramaStageItem{Stage: req.Stage, Position: req.Position, Title: req.Title, Icon: req.Icon, SolutionRef: req.SolutionRef, Role: req.Role, Locale: req.Locale, VariablesJSON: req.VariablesJSON, CompiledOutput: req.CompiledOutput, KitCollectionID: req.KitCollectionID, LinkedAssetIDs: req.LinkedAssetIDs, Status: req.Status}
}

func demoKit(ctx context.Context, v kernel.VaultStore) (domain.Collection, error) {
	cols, e := v.ListCollections(ctx, domain.CollectionSubjectKit)
	if e != nil {
		return domain.Collection{}, e
	}
	for _, col := range cols {
		if col.Name == "demo-hero-kit-v1" && len(col.Items) > 0 {
			return col, nil
		}
	}
	res, e := seedSamples(ctx, v)
	if e != nil {
		return domain.Collection{}, e
	}
	return v.GetCollection(ctx, res.Collection.ID)
}

func (s *Server) seedDrama(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	s.seedMu.Lock()
	defer s.seedMu.Unlock()
	ctx := r.Context()
	ps, e := v.ListDramaProjects(ctx)
	if e != nil {
		WriteError(w, e)
		return
	}
	for _, p := range ps {
		if p.Title == drama.DemoTitle {
			WriteJSON(w, 200, apitypes.SeedDramaDemoResponse{Project: dramaDTO(p), Reused: true})
			return
		}
	}
	kit, e := demoKit(ctx, v)
	if e != nil {
		WriteError(w, e)
		return
	}
	p, e := v.CreateDramaProject(ctx, drama.Demo(kit))
	if e != nil {
		WriteError(w, e)
		return
	}
	WriteJSON(w, 200, apitypes.SeedDramaDemoResponse{Project: dramaDTO(p)})
}

func (s *Server) dramaAction(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	id, action, _ := strings.Cut(r.PathValue("id"), ":")
	p, e := v.GetDramaProject(r.Context(), id)
	if e != nil {
		WriteError(w, e)
		return
	}
	switch action {
	case "compile-export":
		var req apitypes.CompileExportRequest
		if e := decodeJSONBody(r, &req); e != nil {
			WriteError(w, e)
			return
		}
		items := p.Items
		if len(req.ItemIDs) > 0 {
			selected := map[string]bool{}
			for _, id := range req.ItemIDs {
				selected[id] = true
			}
			items = nil
			for _, it := range p.Items {
				if selected[it.ID] {
					items = append(items, it)
					delete(selected, it.ID)
				}
			}
			if len(selected) > 0 {
				writeErrorCode(w, domain.ErrInvalidArgument, "unknown item selection", nil)
				return
			}
		}
		result, e := export.CompileDramaExport(p, items, req.Target)
		if e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 200, apitypes.CompileExportResponse{ProjectID: p.ID, Target: result.Target, Format: result.Format, Filename: result.Filename, Content: result.Content, ItemCount: result.ItemCount, Warnings: result.Warnings})
	case "export-pack":
		s.exportPack(w, r, v, p)
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown project action", nil)
	}
}

func vaultPacker(v kernel.VaultStore) (*pack.Packer, error) {
	if svc, ok := v.(*ingest.Service); ok {
		return pack.NewPackerFromService(svc)
	}
	return nil, domain.NewError(domain.ErrDaemonRequired, "vault pack service unavailable")
}

func (s *Server) exportPack(w http.ResponseWriter, r *http.Request, v kernel.VaultStore, p domain.DramaProject) {
	var req apitypes.ExportDramaPackRequest
	if r.ContentLength != 0 {
		if e := decodeJSONBody(r, &req); e != nil {
			WriteError(w, e)
			return
		}
	}
	pk, e := vaultPacker(v)
	if e != nil {
		WriteError(w, e)
		return
	}
	f, e := os.CreateTemp("", "weft-export-*.zip")
	if e != nil {
		WriteError(w, e)
		return
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if req.Name == "" {
		req.Name = p.Title
	}
	meta := pack.PackMeta{Name: req.Name, Version: req.Version, Author: req.Author, Tier: req.Tier, License: req.License}
	_, e = pk.ExportToWriter(r.Context(), f, pack.ExportOptions{Project: &p, PackMeta: &meta, IncludePrivate: req.IncludePrivate})
	if e != nil {
		WriteError(w, e)
		return
	}
	if _, e = f.Seek(0, 0); e != nil {
		WriteError(w, e)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="drama-`+safeAttachmentID(p.ID)+`.weftpack"`)
	_, _ = io.Copy(w, f)
}

func safeAttachmentID(id string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' || r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-' {
			return r
		}
		return '_'
	}, id)
}

func (s *Server) importPack(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	pk, e := vaultPacker(v)
	if e != nil {
		WriteError(w, e)
		return
	}
	if e = r.ParseMultipartForm(2 << 20); e != nil {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid multipart pack upload", nil)
		return
	}
	defer r.MultipartForm.RemoveAll()
	dry := r.FormValue("dry_run")
	if dry != "" && dry != "true" && dry != "false" {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid dry_run value", nil)
		return
	}
	f, h, e := r.FormFile("file")
	if e != nil {
		writeErrorCode(w, domain.ErrInvalidArgument, "pack file required", nil)
		return
	}
	defer f.Close()
	res, e := pk.ImportFromReaderAt(r.Context(), f, h.Size, pack.ImportOptions{DryRun: dry == "true"})
	if e != nil {
		WriteError(w, e)
		return
	}
	WriteJSON(w, 200, apitypes.ImportPackResponse{Schema: res.Schema, DryRun: res.DryRun, ImportedAssets: res.Imported, DeduplicatedAssets: res.AssetsDeduplicated, ImportedCollections: res.CollectionsImported, ImportedProjects: res.ProjectsImported, ImportedItems: res.ItemsImported, Issues: append([]string{}, res.Issues...)})
}
