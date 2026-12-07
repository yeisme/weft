package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/remotes"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) MCPActivity(ctx context.Context, name, status string, elapsed time.Duration) {
	s.recordTelemetry(ctx, "mcp_call", name, status, elapsed)
}

func (s *Server) handleMCP(w http.ResponseWriter, r *http.Request) {
	b, e := readAllBody(r)
	if e != nil {
		WriteError(w, e)
		return
	}
	authorized := !s.requireAuth || s.auth != nil && s.auth.AuthenticateRequest(r)
	if !authorized && !mcpserver.ReadOnlyRPC(b) {
		if name := mcpserver.CallName(b); name != "" {
			s.MCPActivity(r.Context(), name, "error", 0)
		}
		writeErrorCode(w, domain.ErrForbiddenOrigin, "authentication required for this MCP request", nil)
		return
	}
	if s.svc == nil {
		WriteError(w, domain.NewError(domain.ErrDaemonRequired, "studio unavailable"))
		return
	}
	srv, e := mcpserver.NewServer(mcpserver.Config{Vault: s.svc.Vault(), Evidence: s.svc.Evidence(), AllowWrite: authorized, Studio: s.StudioOperation, Telemetry: s.MCPActivity, DigestResolver: s.digestResolver})
	if e != nil {
		WriteError(w, e)
		return
	}
	data, ok := srv.HandleJSONRPC(r.Context(), b)
	if !ok {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(data)
}

type studioArgs struct {
	translationRequest
	RepoID     string         `json:"repo_id"`
	Package    string         `json:"package"`
	SolutionID string         `json:"solution_id"`
	ProjectID  string         `json:"project_id"`
	ItemIDs    []string       `json:"item_ids"`
	Target     string         `json:"target"`
	SourceID   string         `json:"source_id"`
	Query      string         `json:"query"`
	Category   string         `json:"category"`
	Modality   string         `json:"modality"`
	Limit      int            `json:"limit"`
	Locale     string         `json:"locale"`
	Variables  map[string]any `json:"variables"`
	URI        string         `json:"uri"`
	Name       string         `json:"name"`
	Arguments  map[string]any `json:"arguments"`
}

func validKey(k domain.SolutionKey) bool {
	return domain.ValidRemoteID(k.Repo) && domain.ValidRemoteID(k.Package) && domain.ValidRemoteID(k.ID)
}

func (s *Server) StudioOperation(ctx context.Context, op string, raw json.RawMessage) (any, error) {
	var args studioArgs
	if len(raw) > 0 && json.Unmarshal(raw, &args) != nil {
		return nil, bad("invalid arguments")
	}
	if e := domain.ValidatePublicData(args); e != nil {
		return nil, e
	}
	if s.svc == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "studio unavailable")
	}
	v := s.svc.Vault()
	k := domain.SolutionKey{Repo: args.RepoID, Package: args.Package, ID: args.SolutionID}
	switch op {
	case "weft_template_render", "weft_template_translate":
		if !validKey(k) {
			return nil, bad("valid template identifier required")
		}
	case "weft_drama_get", "weft_drama_list", "weft_drama_compile_export", "weft_remote_catalog":
		if v == nil {
			return nil, domain.NewError(domain.ErrDaemonRequired, "vault unavailable")
		}
	}
	switch op {
	case "weft_drama_list":
		ps, e := v.ListDramaProjects(ctx)
		if e != nil {
			return nil, e
		}
		out := []apitypes.DramaProjectDTO{}
		for _, p := range ps {
			out = append(out, dramaDTO(p))
		}
		return apitypes.ListDramaProjectsResponse{Items: out}, nil
	case "weft_drama_get", "weft_drama_compile_export":
		p, e := v.GetDramaProject(ctx, args.ProjectID)
		if e != nil {
			return nil, e
		}
		if op == "weft_drama_get" {
			return dramaDTO(p), nil
		}
		return s.compileProject(ctx, p, apitypes.CompileExportRequest{Target: args.Target, ItemIDs: args.ItemIDs})
	case "weft_remote_catalog":
		id := args.SourceID
		if id == "" {
			id = remotes.BuiltinID
		}
		c, e := s.readCatalog(ctx, id, v)
		if e != nil {
			return nil, e
		}
		out := apitypes.RemoteCatalogResponse{Source: c.Source, Items: []apitypes.RemoteCatalogItemDTO{}}
		for _, it := range c.Items {
			out.Items = append(out.Items, it.RemoteCatalogItemDTO)
		}
		return out, nil
	case "weft_template_demos":
		ds, e := s.listDemos(ctx, url.Values{"repo_id": {k.Repo}, "package": {k.Package}, "solution_id": {k.ID}})
		return map[string]any{"items": ds, "total": len(ds)}, e
	case "weft_template_search":
		repos, e := s.svc.ListRepos(ctx)
		if e != nil {
			return nil, e
		}
		out := apitypes.ListSolutionsResponse{Items: []apitypes.SolutionSummaryDTO{}}
		for _, r := range repos {
			if k.Repo != "" && r.ID != k.Repo {
				continue
			}
			pg, e := s.svc.ListSolutions(ctx, r.ID, kernel.ListSolutionsQuery{Query: args.Query, Category: args.Category})
			if e != nil {
				return nil, e
			}
			for _, sol := range pg.Items {
				if args.Modality != "" && !solutionMatchesModality(sol, args.Modality) {
					continue
				}
				out.Total++
				if args.Limit <= 0 || len(out.Items) < args.Limit {
					out.Items = append(out.Items, toSolutionSummaryDTO(sol))
				}
			}
		}
		return out, nil
	case "weft_template_render":
		res, e := s.svc.Preview(ctx, kernel.PreviewInput{Key: k, Role: args.Role, Locale: args.Locale, Variables: args.Variables})
		return toPreviewResponse(res), e
	case "weft_template_translate":
		apply := mcpserver.RequiresWrite(op, raw)
		if apply {
			s.agentMu.Lock()
			defer s.agentMu.Unlock()
		}
		return s.translate(ctx, k, args.translationRequest, apply)
	case "resources/list", "prompts/list", "prompts/get", "resources/read":
		return s.discoveryOperation(ctx, op, args)
	default:
		return nil, bad("unsupported studio operation")
	}
}

type mcpResource struct {
	URI      string `json:"uri"`
	Name     string `json:"name"`
	MimeType string `json:"mimeType"`
}
type mcpPromptArg struct {
	Name     string `json:"name"`
	Required bool   `json:"required"`
}
type mcpPrompt struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Arguments   []mcpPromptArg `json:"arguments"`
	key         domain.SolutionKey
	role        string
	locale      string
}

func (s *Server) resources(ctx context.Context) ([]mcpResource, error) {
	out := []mcpResource{{"weft://overview/analytics", "Overview analytics", "application/json"}}
	if v := s.svc.Vault(); v != nil {
		projects, e := v.ListDramaProjects(ctx)
		if e != nil {
			return nil, e
		}
		for _, p := range projects {
			out = append(out, mcpResource{"weft://drama/" + p.ID, p.Title, "application/json"})
		}
	}
	sols, e := s.catalogSolutions(ctx, "")
	if e != nil {
		return nil, e
	}
	for _, sol := range sols {
		k := sol.Key
		out = append(out, mcpResource{"weft://template/" + k.Repo + "/" + k.Package + "/" + k.ID, k.ID, "application/json"})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].URI < out[j].URI })
	return out, nil
}

func (s *Server) prompts(ctx context.Context) ([]mcpPrompt, error) {
	sols, e := s.catalogSolutions(ctx, "")
	if e != nil {
		return nil, e
	}
	sort.SliceStable(sols, func(i, j int) bool {
		if (sols[i].Key.Repo == "official") != (sols[j].Key.Repo == "official") {
			return sols[i].Key.Repo == "official"
		}
		return sols[i].Key.Repo < sols[j].Key.Repo
	})
	seen := map[string]bool{}
	out := []mcpPrompt{}
	for _, sol := range sols {
		k := sol.Key
		name := "drama/" + k.Package + "/" + k.ID
		if seen[name] || (!strings.Contains(k.ID, "drama") && !strings.Contains(k.ID, "ai-film")) {
			continue
		}
		full, e := s.svc.GetSolution(ctx, k)
		if e != nil {
			return nil, e
		}
		if len(full.Roles) == 0 {
			continue
		}
		r := full.Roles[0]
		for _, role := range full.Roles {
			if role.Name == "main" {
				r = role
				break
			}
		}
		p := mcpPrompt{Name: name, Description: full.Locales["en"].Summary, Arguments: []mcpPromptArg{}, key: k, role: r.Name, locale: "en"}
		if len(r.Templates) > 0 {
			p.locale = r.Templates[0].Locale
		}
		if r.Contract != nil {
			p.locale = r.Contract.Locale
			for _, in := range r.Contract.Inputs {
				p.Arguments = append(p.Arguments, mcpPromptArg{in.Name, in.Required})
			}
		}
		seen[name] = true
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (s *Server) discoveryOperation(ctx context.Context, op string, a studioArgs) (any, error) {
	switch op {
	case "resources/list":
		v, e := s.resources(ctx)
		return map[string]any{"resources": v}, e
	case "prompts/list", "prompts/get":
		ps, e := s.prompts(ctx)
		if e != nil {
			return nil, e
		}
		if op == "prompts/list" {
			return map[string]any{"prompts": ps}, nil
		}
		for _, p := range ps {
			if p.Name == a.Name {
				for _, arg := range p.Arguments {
					if _, ok := a.Arguments[arg.Name]; arg.Required && !ok {
						return nil, bad("required prompt argument missing")
					}
				}
				r, e := s.svc.Preview(ctx, kernel.PreviewInput{Key: p.key, Role: p.role, Locale: p.locale, Variables: a.Arguments})
				if e != nil {
					return nil, e
				}
				if len(r.Missing) > 0 {
					return nil, bad("required prompt arguments are missing")
				}
				return map[string]any{"description": p.Description, "messages": []any{map[string]any{"role": "user", "content": map[string]string{"type": "text", "text": r.Rendered}}}}, nil
			}
		}
		return nil, missing("unknown prompt")
	default:
		uri := a.URI
		var out any
		var e error
		switch {
		case uri == "weft://overview/analytics":
			out, e = s.overview(ctx, "")
		case strings.HasPrefix(uri, "weft://drama/"):
			id := strings.TrimPrefix(uri, "weft://drama/")
			if !domain.ValidRemoteID(id) || s.svc.Vault() == nil {
				return nil, missing("unknown drama resource")
			}
			var p domain.DramaProject
			p, e = s.svc.Vault().GetDramaProject(ctx, id)
			out = dramaDTO(p)
		case strings.HasPrefix(uri, "weft://template/"):
			parts := strings.Split(strings.TrimPrefix(uri, "weft://template/"), "/")
			if len(parts) != 3 {
				return nil, bad("invalid template URI")
			}
			k := domain.SolutionKey{Repo: parts[0], Package: parts[1], ID: parts[2]}
			if !validKey(k) {
				return nil, bad("invalid template identifier")
			}
			var sol domain.Solution
			sol, e = s.svc.GetSolution(ctx, k)
			out = toSolutionDetailDTO(sol)
		default:
			return nil, missing("unknown resource")
		}
		if e != nil {
			return nil, e
		}
		b, e := json.Marshal(mcpserver.SanitizeValue(out))
		return map[string]any{"contents": []any{map[string]string{"uri": uri, "mimeType": "application/json", "text": string(b)}}}, e
	}
}
