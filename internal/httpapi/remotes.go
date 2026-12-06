package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/remotes"
	"github.com/yeisme/weft/pkg/apitypes"
)

type cachedCatalog struct {
	Source apitypes.RemoteSourceDTO
	Items  []remotes.CatalogItem
}

func (s *Server) sourceCatalog(r domain.RemoteSource) (cachedCatalog, error) {
	var res cachedCatalog
	if e := json.Unmarshal(r.CachedCatalogJSON, &res.Items); e != nil {
		return res, domain.NewError(domain.ErrInternal, "invalid cached catalog")
	}
	if res.Items == nil {
		res.Items = []remotes.CatalogItem{}
	}
	has, e := s.remotes.Credentials.HasToken(r.ID)
	if e != nil {
		return res, e
	}
	res.Source = apitypes.RemoteSourceDTO{ID: r.ID, Name: r.Name, Kind: r.Kind, URL: r.URL, BranchOrTag: r.BranchOrTag, Tier: r.Tier, AuthMode: r.AuthMode, LocalRepoID: r.LocalRepoID, LastSyncAt: r.LastSyncAt, RemoteHead: r.RemoteHead, UpdatesAvailable: r.UpdatesAvailable, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt, ItemCount: len(res.Items), HasToken: has}
	return res, nil
}

func (s *Server) readCatalog(ctx context.Context, id string, v kernel.VaultStore) (cachedCatalog, error) {
	if id == remotes.BuiltinID {
		return cachedCatalog{Source: s.remotes.Builtin(), Items: remotes.Market()}, nil
	}
	r, e := v.GetRemoteSource(ctx, id)
	if e != nil {
		return cachedCatalog{}, e
	}
	return s.sourceCatalog(r)
}

func (s *Server) remoteSources(ctx context.Context, v kernel.VaultStore) ([]apitypes.RemoteSourceDTO, error) {
	out := []apitypes.RemoteSourceDTO{s.remotes.Builtin()}
	rows, e := v.ListRemoteSources(ctx)
	if e != nil {
		return nil, e
	}
	for _, r := range rows {
		catalog, e := s.sourceCatalog(r)
		if e != nil {
			return nil, e
		}
		out = append(out, catalog.Source)
	}
	return out, nil
}

func (s *Server) listRemotes(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	s.remoteMu.RLock()
	defer s.remoteMu.RUnlock()
	out, e := s.remoteSources(r.Context(), v)
	if e != nil {
		WriteError(w, e)
		return
	}
	WriteJSON(w, 200, apitypes.ListRemoteSourcesResponse{Items: out})
}

func (s *Server) remoteCatalog(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	s.remoteMu.RLock()
	defer s.remoteMu.RUnlock()
	res, e := s.readCatalog(r.Context(), r.PathValue("id"), v)
	if e != nil {
		WriteError(w, e)
		return
	}
	projects, e := v.ListDramaProjects(r.Context())
	if e != nil {
		WriteError(w, e)
		return
	}
	installed := map[string]bool{}
	for _, p := range projects {
		var origin struct {
			Source string `json:"remote_source_id"`
			Item   string `json:"remote_item_id"`
		}
		if json.Unmarshal(p.BibleJSON, &origin) == nil && origin.Source == res.Source.ID {
			installed[origin.Item] = true
		}
	}
	items := make([]apitypes.RemoteCatalogItemDTO, len(res.Items))
	for i, it := range res.Items {
		items[i] = it.RemoteCatalogItemDTO
		items[i].Installed = items[i].Installed || installed[it.ID]
	}
	WriteJSON(w, 200, apitypes.RemoteCatalogResponse{Source: res.Source, Items: items})
}

func (s *Server) writableRemoteVault(w http.ResponseWriter) (kernel.VaultStore, bool) {
	v, ok := s.ensureVault(w)
	if !ok {
		return nil, false
	}
	if status, ok := v.(interface{ ReadOnly() bool }); ok && status.ReadOnly() {
		writeErrorCode(w, domain.ErrDaemonRequired, "remote changes require a writable vault", nil)
		return nil, false
	}
	return v, true
}

func (s *Server) createRemote(w http.ResponseWriter, r *http.Request) {
	v, ok := s.writableRemoteVault(w)
	if !ok {
		return
	}
	var req apitypes.CreateRemoteSourceRequest
	if e := decodeJSONBody(r, &req); e != nil {
		WriteError(w, e)
		return
	}
	source := domain.RemoteSource{Name: req.Name, Kind: req.Kind, URL: req.URL, BranchOrTag: req.BranchOrTag, Tier: req.Tier, AuthMode: req.AuthMode}
	if source.BranchOrTag == "" {
		source.BranchOrTag = "main"
	}
	if e := source.Validate(); e != nil {
		WriteError(w, e)
		return
	}
	if req.Token != "" {
		if domain.ValidatePublicData(source, req.Token) != nil || strings.ContainsAny(req.Token, "\r\n\x00") {
			writeErrorCode(w, domain.ErrInvalidArgument, "invalid source credential", nil)
			return
		}
	}
	s.remoteMu.Lock()
	defer s.remoteMu.Unlock()
	ctx := r.Context()
	source, e := v.CreateRemoteSource(ctx, source)
	if e != nil {
		WriteError(w, e)
		return
	}
	if req.Token != "" {
		if e = s.remotes.Credentials.SetToken(source.ID, req.Token); e != nil {
			_ = v.DeleteRemoteSource(context.WithoutCancel(ctx), source.ID)
			WriteError(w, e)
			return
		}
	}
	res, e := s.sourceCatalog(source)
	if e != nil {
		WriteError(w, e)
		return
	}
	WriteJSON(w, 201, res.Source)
}

func (s *Server) deleteRemote(w http.ResponseWriter, r *http.Request) {
	v, ok := s.writableRemoteVault(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if id == remotes.BuiltinID {
		writeErrorCode(w, domain.ErrInvalidArgument, "built-in market cannot be removed", nil)
		return
	}
	s.remoteMu.Lock()
	defer s.remoteMu.Unlock()
	token, e := s.remotes.Credentials.GetToken(id)
	if e != nil {
		WriteError(w, e)
		return
	}
	if e = s.remotes.Credentials.DeleteToken(id); e != nil {
		WriteError(w, e)
		return
	}
	if e = v.DeleteRemoteSource(r.Context(), id); e != nil {
		if token != "" {
			_ = s.remotes.Credentials.SetToken(id, token)
		}
		WriteError(w, e)
		return
	}
	WriteJSON(w, 200, map[string]string{"deleted": id})
}

func (s *Server) remoteAction(w http.ResponseWriter, r *http.Request) {
	v, ok := s.writableRemoteVault(w)
	if !ok {
		return
	}
	id, action, _ := strings.Cut(r.PathValue("id"), ":")
	s.remoteMu.Lock()
	defer s.remoteMu.Unlock()
	ctx := r.Context()
	switch action {
	case "sync":
		var dto apitypes.RemoteSourceDTO
		if id == remotes.BuiltinID {
			if e := s.remotes.SyncBuiltin(); e != nil {
				WriteError(w, e)
				return
			}
			dto = s.remotes.Builtin()
		} else {
			register := s.registerTrustedRepo
			if register == nil {
				if h, ok := s.svc.(TrustedRepoRegistrar); ok {
					register = h.RegisterTrustedLocalRepo
				}
			}
			row, e := s.remotes.Sync(ctx, s.svc, id, register)
			if e != nil {
				WriteError(w, e)
				return
			}
			res, e := s.sourceCatalog(row)
			if e != nil {
				WriteError(w, e)
				return
			}
			dto = res.Source
		}
		WriteJSON(w, 200, apitypes.SyncRemoteSourceResponse{Source: dto, Synced: true, UpdatesAvailable: dto.UpdatesAvailable, Message: "Catalog synchronized"})
	case "install":
		catalog, e := s.readCatalog(ctx, id, v)
		if e != nil {
			WriteError(w, e)
			return
		}
		var req apitypes.InstallRemoteItemRequest
		if e = decodeJSONBody(r, &req); e != nil {
			WriteError(w, e)
			return
		}
		for _, it := range catalog.Items {
			if it.ID == req.ItemID {
				res, e := s.installItem(ctx, catalog.Source, it, req)
				if e != nil {
					WriteError(w, e)
					return
				}
				WriteJSON(w, 200, res)
				return
			}
		}
		writeErrorCode(w, domain.ErrNotFound, "catalog item not found", nil)
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown remote action", nil)
	}
}

func (s *Server) installItem(ctx context.Context, source apitypes.RemoteSourceDTO, it remotes.CatalogItem, req apitypes.InstallRemoteItemRequest) (apitypes.InstallRemoteItemResponse, error) {
	var out apitypes.InstallRemoteItemResponse
	if req.CreateDramaProject || len(it.StageItems) > 0 && req.TargetRepoID == "" {
		p := domain.DramaProject{Title: it.Title, Genre: remotes.MarketGenre(it.ID), Icon: it.Icon, Summary: it.Summary, RepoID: req.TargetRepoID}
		if p.Title == "" {
			p.Title = it.Name
		}
		if p.RepoID == "" && it.SolutionRef != "" {
			key, _, err := remotes.ParseSolutionRef(it.SolutionRef)
			if err != nil {
				return out, err
			}
			p.RepoID = key.Repo
		}
		origin, _ := json.Marshal(map[string]string{"remote_source_id": source.ID, "remote_item_id": it.ID})
		p.BibleJSON = origin
		for _, card := range it.StageItems {
			p.Items = append(p.Items, itemFromRequest(card))
		}
		if len(p.Items) == 0 {
			stage := map[string]string{"writing": "story", "audio": "audio", "video": "shot", "image": "scene"}[it.Category]
			if stage == "" {
				stage = "story"
			}
			p.Items = []domain.DramaStageItem{{Stage: stage, Title: p.Title, SolutionRef: it.SolutionRef, CompiledOutput: it.PreviewPrompt, Status: "ready"}}
		}
		p, e := s.svc.Vault().CreateDramaProject(ctx, p)
		if e != nil {
			return out, e
		}
		return apitypes.InstallRemoteItemResponse{Installed: true, Kind: "drama_project", DramaProjectID: p.ID, Message: "Drama project created"}, nil
	}
	key, _, e := remotes.ParseSolutionRef(it.SolutionRef)
	if e != nil {
		return out, e
	}
	if req.TargetRepoID == "" {
		return out, domain.NewError(domain.ErrInvalidArgument, "target repository required")
	}
	if req.NewID == "" {
		req.NewID = key.ID
		if req.TargetRepoID == key.Repo {
			req.NewID += "-fork"
		}
	}
	res, e := s.fork(ctx, key, apitypes.ForkSolutionRequest{TargetRepoID: req.TargetRepoID, NewID: req.NewID})
	if e != nil {
		return out, e
	}
	return apitypes.InstallRemoteItemResponse{Installed: true, Kind: "solution", RepoID: res.RepoID, SolutionRef: res.SolutionRef, Message: res.Message}, nil
}

type solutionForker interface {
	ForkSolution(context.Context, domain.SolutionKey, apitypes.ForkSolutionRequest) (apitypes.ForkSolutionResponse, error)
}

func (s *Server) fork(ctx context.Context, key domain.SolutionKey, req apitypes.ForkSolutionRequest) (apitypes.ForkSolutionResponse, error) {
	if f, ok := s.svc.(solutionForker); ok {
		return f.ForkSolution(ctx, key, req)
	}
	return apitypes.ForkSolutionResponse{}, domain.NewError(domain.ErrDaemonRequired, "solution fork unavailable")
}

func (s *Server) handleSolutionFork(w http.ResponseWriter, r *http.Request, id string) {
	var req apitypes.ForkSolutionRequest
	if e := decodeJSONBody(r, &req); e != nil {
		WriteError(w, e)
		return
	}
	out, e := s.fork(r.Context(), domain.SolutionKey{Repo: r.PathValue("r"), Package: r.PathValue("pkg"), ID: id}, req)
	if e != nil {
		WriteError(w, e)
		return
	}
	WriteJSON(w, 201, out)
}
