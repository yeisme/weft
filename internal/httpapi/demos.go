package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"sort"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) metadataStore() (*store.Store, error) {
	if s.svc != nil {
		if v, ok := s.svc.Vault().(interface{ Store() *store.Store }); ok {
			return v.Store(), nil
		}
	}
	return nil, domain.NewError(domain.ErrDaemonRequired, "vault metadata is unavailable")
}

func (s *Server) registerDemoRoutes() {
	s.mux.HandleFunc("GET /api/v1/demos", s.demos)
	s.mux.HandleFunc("POST /api/v1/demos", s.demos)
	s.mux.HandleFunc("PATCH /api/v1/demos/{id}", s.demos)
	s.mux.HandleFunc("DELETE /api/v1/demos/{id}", s.demos)
	s.mux.HandleFunc("POST /api/v1/demos:seed", s.seedDemos)
	s.mux.HandleFunc("GET /api/v1/repos/{r}/solutions/{pkg}/{id}/demos/{name}/content", s.repoDemoContent)
}

type repoDemoReader interface {
	RepoDemos(context.Context, domain.SolutionKey) ([]kernel.RepoDemo, error)
	OpenDemo(domain.SolutionKey, kernel.RepoDemo) (*os.File, error)
}

func assetURL(id string) string {
	if id == "" {
		return ""
	}
	return "/api/v1/vault/assets/" + url.PathEscape(id) + "/content"
}

func demoDTO(d domain.TemplateDemo) apitypes.TemplateDemoDTO {
	return apitypes.TemplateDemoDTO{ID: d.ID, RepoID: d.RepoID, Package: d.Package, SolutionID: d.SolutionID, Role: d.Role, Title: d.Title, Summary: d.Summary, MediaAssetID: d.MediaAssetID, CompareAssetID: d.CompareAssetID, PosterAssetID: d.PosterAssetID, TargetModel: d.TargetModel, VariablesJSON: d.VariablesJSON, CompiledPreview: d.CompiledPreview, IsFeatured: d.IsFeatured, Position: d.Position, CreatedAt: d.CreatedAt, UpdatedAt: d.UpdatedAt, Source: "vault", MediaURL: assetURL(d.MediaAssetID), CompareURL: assetURL(d.CompareAssetID), PosterURL: assetURL(d.PosterAssetID)}
}

func (s *Server) vaultDemoDTO(ctx context.Context, d domain.TemplateDemo) (apitypes.TemplateDemoDTO, error) {
	out := demoDTO(d)
	a, e := s.svc.Vault().GetAsset(ctx, d.MediaAssetID)
	if e != nil {
		return out, e
	}
	if a.Blob != nil {
		out.MediaMIME = a.Blob.MIME
		out.MediaKind = cas.MediaKind(a.Blob.MIME)
	}
	out.ThumbURL = out.PosterURL
	if out.MediaKind == "image" {
		out.ThumbURL = out.MediaURL + "?variant=thumb256"
	}
	return out, nil
}

func (s *Server) catalogSolutions(ctx context.Context, repoID string) ([]domain.Solution, error) {
	repos, e := s.svc.ListRepos(ctx)
	if e != nil {
		return nil, e
	}
	var out []domain.Solution
	for _, repo := range repos {
		if repoID != "" && repo.ID != repoID {
			continue
		}
		q := kernel.ListSolutionsQuery{Limit: 200}
		for {
			page, e := s.svc.ListSolutions(ctx, repo.ID, q)
			if e != nil {
				return nil, e
			}
			out = append(out, page.Items...)
			if page.NextCursor == "" || page.NextCursor == q.Cursor {
				break
			}
			q.Cursor = page.NextCursor
		}
	}
	return out, nil
}

func openDemoMedia(reader repoDemoReader, key domain.SolutionKey, d kernel.RepoDemo) (*os.File, string, error) {
	f, e := reader.OpenDemo(key, d)
	if e != nil {
		return nil, "", e
	}
	var head [512]byte
	n, e := f.ReadAt(head[:], 0)
	if e != nil && e != io.EOF {
		f.Close()
		return nil, "", e
	}
	m, e := cas.DetectMedia(head[:n], d.File)
	if e != nil {
		f.Close()
		return nil, "", e
	}
	return f, m, nil
}

func (s *Server) listDemos(ctx context.Context, q url.Values) ([]apitypes.TemplateDemoDTO, error) {
	return s.listCatalogDemos(ctx, q, nil)
}
func (s *Server) listCatalogDemos(ctx context.Context, q url.Values, solutions []domain.Solution) ([]apitypes.TemplateDemoDTO, error) {
	st, e := s.metadataStore()
	if e != nil {
		return nil, e
	}
	repo, pkg, id := q.Get("repo_id"), q.Get("package"), q.Get("solution_id")
	items, e := st.ListDemos(ctx, repo, pkg, id)
	if e != nil {
		return nil, e
	}
	out := []apitypes.TemplateDemoDTO{}
	add := func(d apitypes.TemplateDemoDTO) {
		if (q.Get("featured_only") != "true" || d.IsFeatured) && (q.Get("media_kind") == "" || d.MediaKind == q.Get("media_kind")) {
			out = append(out, d)
		}
	}
	for _, d := range items {
		dto, e := s.vaultDemoDTO(ctx, d)
		if e != nil {
			return nil, e
		}
		add(dto)
	}
	if reader, ok := s.svc.(repoDemoReader); ok {
		if solutions == nil {
			solutions, e = s.catalogSolutions(ctx, repo)
			if e != nil {
				return nil, e
			}
		}
		for _, sol := range solutions {
			k := sol.Key
			if pkg != "" && k.Package != pkg || id != "" && k.ID != id {
				continue
			}
			ds, e := reader.RepoDemos(ctx, k)
			if e != nil {
				return nil, e
			}
			for _, d := range ds {
				f, m, e := openDemoMedia(reader, k, d)
				if e != nil {
					continue
				}
				f.Close()
				dto := demoDTO(d.TemplateDemo)
				dto.Source = "repo"
				dto.MediaMIME = m
				dto.MediaKind = cas.MediaKind(m)
				dto.MediaURL = "/api/v1/repos/" + url.PathEscape(k.Repo) + "/solutions/" + url.PathEscape(k.Package) + "/" + url.PathEscape(k.ID) + "/demos/" + url.PathEscape(d.Name) + "/content"
				if dto.MediaKind == "image" {
					dto.ThumbURL = dto.MediaURL
				}
				add(dto)
			}
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].IsFeatured != out[j].IsFeatured {
			return out[i].IsFeatured
		}
		if out[i].Position != out[j].Position {
			return out[i].Position < out[j].Position
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

func (s *Server) repoDemoContent(w http.ResponseWriter, r *http.Request) {
	reader, ok := s.svc.(repoDemoReader)
	if !ok {
		writeErrorCode(w, domain.ErrNotFound, "demo not found", nil)
		return
	}
	k := domain.SolutionKey{Repo: r.PathValue("r"), Package: r.PathValue("pkg"), ID: r.PathValue("id")}
	ds, e := reader.RepoDemos(r.Context(), k)
	if e != nil {
		WriteError(w, e)
		return
	}
	for _, d := range ds {
		if d.Name == r.PathValue("name") {
			f, m, e := openDemoMedia(reader, k, d)
			if e != nil {
				WriteError(w, e)
				return
			}
			defer f.Close()
			info, e := f.Stat()
			if e != nil {
				WriteError(w, e)
				return
			}
			setMediaSecurity(w, m)
			w.Header().Set("Content-Type", m)
			http.ServeContent(w, r, "", info.ModTime(), f)
			return
		}
	}
	writeErrorCode(w, domain.ErrNotFound, "demo not found", nil)
}

func (s *Server) demos(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	st, e := s.metadataStore()
	if e != nil {
		WriteError(w, e)
		return
	}
	if r.Method == "GET" {
		items, e := s.listDemos(ctx, r.URL.Query())
		if e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 200, apitypes.ListTemplateDemosResponse{Items: items, Total: len(items)})
		return
	}
	s.demoMu.Lock()
	defer s.demoMu.Unlock()
	id := r.PathValue("id")
	if r.Method == "DELETE" {
		if e := st.DeleteDemo(ctx, id); e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 200, map[string]string{"deleted": id})
		return
	}
	var d domain.TemplateDemo
	update := r.Method == "PATCH"
	if update {
		ds, e := st.ListDemos(ctx, "", "", "")
		if e != nil {
			WriteError(w, e)
			return
		}
		for _, x := range ds {
			if x.ID == id {
				d = x
				break
			}
		}
		if d.ID == "" {
			writeErrorCode(w, domain.ErrNotFound, "demo not found", nil)
			return
		}
	}
	var data map[string]json.RawMessage
	if e := decodeJSONBody(r, &data); e != nil {
		WriteError(w, e)
		return
	}
	for k := range data {
		switch k {
		case "title", "summary", "media_asset_id", "compare_asset_id", "poster_asset_id", "variables_json", "target_model", "compiled_preview", "is_featured", "position":
		case "repo_id", "package", "solution_id", "role":
			if !update {
				continue
			}
			fallthrough
		default:
			WriteError(w, bad("unsupported demo field"))
			return
		}
	}
	if _, present := data["variables_json"]; present {
		d.VariablesJSON = nil
	}
	raw, _ := json.Marshal(data)
	if e := json.Unmarshal(raw, &d); e != nil {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid demo fields", nil)
		return
	}
	if e = s.publicAgentData(ctx, d); e != nil {
		WriteError(w, e)
		return
	}
	d, e = st.SaveDemo(ctx, d, update)
	if e != nil {
		WriteError(w, e)
		return
	}
	out, e := s.vaultDemoDTO(ctx, d)
	if e != nil {
		WriteError(w, e)
		return
	}
	status := 201
	if update {
		status = 200
	}
	WriteJSON(w, status, out)
}
