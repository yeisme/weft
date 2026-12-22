package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/plugins"
	"github.com/yeisme/weft/internal/prototype"
	"github.com/yeisme/weft/pkg/apitypes"
)

const mcpAppPreviewCSP = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src http://127.0.0.1:* data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"

// registerV3InteropRoutes registers Weft V3 Wave 6 ecosystem interop REST endpoints.
func (s *Server) registerV3InteropRoutes() {
	m := s.mux
	m.HandleFunc("GET /api/v1/discovery", s.handleDiscovery)
	m.HandleFunc("GET /api/v1/events/cursor", s.handleEventsCursor)

	// Design Tokens / DTCG / BrandKit
	m.HandleFunc("GET /api/v1/design-systems/{id}/design-md", s.handleGetDesignSystemMD)
	m.HandleFunc("GET /api/v1/design-systems/{id}/tokens", s.handleGetDesignSystemTokens)
	m.HandleFunc("POST /api/v1/design-systems:import-dtcg", s.handleImportDesignSystemDTCG)
	m.HandleFunc("POST /api/v1/design-systems:extract-brand", s.handleExtractDesignSystemBrand)

	// Plugins & L1 Packs
	m.HandleFunc("GET /api/v1/plugins", s.handleListPlugins)
	m.HandleFunc("POST /api/v1/plugins:reload", s.handleReloadPlugins)
	m.HandleFunc("POST /api/v1/plugins/{id}", s.handlePluginAction)
	m.HandleFunc("GET /api/v1/packs", s.handleListPacks)

	// External MCP Clients host-check
	m.HandleFunc("GET /api/v1/mcp-clients:host-check", s.handleMCPClientsHostCheckAll)
	m.HandleFunc("POST /api/v1/mcp-clients/{id}", s.handleMCPClientActionV3)

	// Multi-Host Connect (14 hosts)
	m.HandleFunc("GET /api/v1/connect/hosts", s.handleListConnectHosts)
	m.HandleFunc("POST /api/v1/connect/{host}", s.handleConnectHostAction)

	// MCP Apps
	m.HandleFunc("GET /api/v1/mcp-apps", s.handleListMCPApps)
	m.HandleFunc("GET /api/v1/mcp-apps/preview", s.handlePreviewMCPApp)
}

// v3ActionMiddleware intercepts colon-suffixed V3 action paths that share a base wildcard
// already registered in prototypes.go (specifically POST /api/v1/prototypes/{id}/screens/{sid}:lint)
// while running strictly inside runtimeSecurity + securityMiddleware so auth/CSRF/body limits apply.
func (s *Server) v3ActionMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && strings.HasPrefix(r.URL.Path, "/api/v1/prototypes/") && strings.HasSuffix(r.URL.Path, ":lint") {
			rest := strings.TrimPrefix(r.URL.Path, "/api/v1/prototypes/")
			if protoID, after, ok := strings.Cut(rest, "/screens/"); ok && protoID != "" && !strings.Contains(protoID, "/") {
				sid := strings.TrimSuffix(after, ":lint")
				if sid != "" && !strings.ContainsAny(sid, "/:") {
					s.handleLintPrototypeScreen(w, r, protoID, sid)
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) handleDiscovery(w http.ResponseWriter, r *http.Request) {
	ver := strings.TrimSpace(s.runtime.Version)
	if ver == "" {
		ver = apitypes.ReleaseVersion
	}
	baseURL := strings.TrimRight(strings.TrimSpace(s.runtime.PublicURL), "/")
	if baseURL == "" && r.Host != "" {
		baseURL = "http://" + r.Host
	}
	started := s.startedAt
	if started.IsZero() {
		started = time.Now().UTC()
	}
	disc := domain.LoopbackDiscovery{
		Schema:      domain.SchemaLoopbackDiscoveryV1,
		App:         "weft-inspiration-vault",
		Version:     mcpserver.SanitizeString(ver),
		BaseURL:     baseURL,
		MCPEndpoint: baseURL + "/api/v1/mcp",
		HealthURL:   baseURL + "/api/v1/health",
		Capabilities: []string{
			domain.SchemaDesignTokenV1,
			domain.SchemaMCPAppV1,
			domain.SchemaDesignLintV1,
			domain.SchemaHandoffV1,
			domain.SchemaApprovalV1,
			domain.SchemaPluginInteropV1,
		},
		AuthRequired: s.requireAuth,
		StartedAt:    started.UTC().Format(time.RFC3339),
	}
	// Strictly redacted payload: zero token, zero token_path, zero host filesystem paths.
	WriteJSON(w, http.StatusOK, map[string]any{
		"schema":             disc.Schema,
		"product_id":         disc.App,
		"app":                disc.App,
		"handoff_protocol":   domain.SchemaHandoffV1,
		"supported_kinds":    []string{"prototype", "design_system", "asset_collection", "playbook_spec", "mcp_app"},
		"mcp_apps_supported": true,
		"version":            disc.Version,
		"base_url":           disc.BaseURL,
		"mcp_endpoint":       disc.MCPEndpoint,
		"health_url":         disc.HealthURL,
		"capabilities":       disc.Capabilities,
		"auth_required":      disc.AuthRequired,
		"started_at":         disc.StartedAt,
	})
}

func (s *Server) handleEventsCursor(w http.ResponseWriter, r *http.Request) {
	since, _ := strconv.ParseUint(strings.TrimSpace(r.URL.Query().Get("since")), 10, 64)
	limit, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("limit")))
	if limit <= 0 {
		limit = 50
	}
	if limit > 500 {
		limit = 500
	}
	if s.autoEng == nil {
		WriteJSON(w, http.StatusOK, map[string]any{
			"cursor": uint64(0),
			"events": []any{},
		})
		return
	}
	evs, latest := s.autoEng.EventsSince(since, limit)
	if evs == nil {
		WriteJSON(w, http.StatusOK, map[string]any{
			"cursor": latest,
			"events": []any{},
		})
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{
		"cursor": latest,
		"events": mcpserver.SanitizeValue(evs),
	})
}

func (s *Server) handleGetDesignSystemMD(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	ds, err := st.GetDesignSystem(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	snap := prototype.ExportDTCG(ds)
	WriteJSON(w, http.StatusOK, map[string]any{
		"design_system_id": ds.ID,
		"slug":             ds.Slug,
		"name":             ds.Name,
		"version":          snap.Version,
		"sha256":           snap.SHA256,
		"design_md":        ds.DesignMD,
	})
}

func (s *Server) handleGetDesignSystemTokens(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	ds, err := st.GetDesignSystem(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	snap := prototype.ExportDTCG(ds)
	WriteJSON(w, http.StatusOK, snap)
}

func (s *Server) handleImportDesignSystemDTCG(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req struct {
		Name       string          `json:"name"`
		TokensJSON json.RawMessage `json:"tokens_json"`
	}
	if !decodeOrErr(w, r, &req) {
		return
	}
	raw := []byte(strings.TrimSpace(string(req.TokensJSON)))
	if len(raw) == 0 {
		writeErrorCode(w, domain.ErrInvalidArgument, "tokens_json is required", nil)
		return
	}
	// Accept either a JSON object or a JSON-encoded string containing DTCG JSON.
	if raw[0] == '"' {
		var unquoted string
		if err := json.Unmarshal(raw, &unquoted); err != nil {
			writeErrorCode(w, domain.ErrInvalidArgument, "invalid tokens_json string", nil)
			return
		}
		raw = []byte(strings.TrimSpace(unquoted))
	}
	ds, snap, err := prototype.ImportDTCG(raw, strings.TrimSpace(req.Name))
	if err != nil {
		WriteError(w, err)
		return
	}
	created, err := st.CreateDesignSystem(r.Context(), ds)
	if err != nil {
		WriteError(w, err)
		return
	}
	snap = prototype.ExportDTCG(created)
	s.publishEvent(r.Context(), domain.EventTokensUpdated, map[string]any{
		"design_system_id": created.ID,
		"slug":             created.Slug,
		"sha256":           snap.SHA256,
	})
	WriteJSON(w, http.StatusCreated, map[string]any{
		"design_system": toDesignSystemDTO(created),
		"snapshot":      snap,
	})
}

func (s *Server) handleExtractDesignSystemBrand(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req struct {
		Name string `json:"name"`
		URL  string `json:"url"`
		HTML string `json:"html"`
	}
	if !decodeOrErr(w, r, &req) {
		return
	}
	var (
		ds   domain.DesignSystem
		snap domain.DesignTokenSnapshot
		err  error
	)
	if strings.TrimSpace(req.HTML) != "" {
		ds, snap = prototype.ExtractBrandKitFromHTML([]byte(req.HTML), strings.TrimSpace(req.URL), strings.TrimSpace(req.Name))
	} else if strings.TrimSpace(req.URL) != "" {
		ds, snap, err = prototype.ExtractBrandKitFromURL(r.Context(), strings.TrimSpace(req.URL), strings.TrimSpace(req.Name))
		if err != nil {
			WriteError(w, err)
			return
		}
	} else {
		writeErrorCode(w, domain.ErrInvalidArgument, "either html or url is required", nil)
		return
	}
	created, err := st.CreateDesignSystem(r.Context(), ds)
	if err != nil {
		WriteError(w, err)
		return
	}
	snap = prototype.ExportDTCG(created)
	s.publishEvent(r.Context(), domain.EventDesignUpdated, map[string]any{
		"design_system_id": created.ID,
		"slug":             created.Slug,
		"sha256":           snap.SHA256,
	})
	WriteJSON(w, http.StatusCreated, map[string]any{
		"design_system": toDesignSystemDTO(created),
		"snapshot":      snap,
	})
}

func (s *Server) handleLintPrototypeScreen(w http.ResponseWriter, r *http.Request, protoID, sid string) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	p, err := st.GetPrototype(r.Context(), protoID)
	if err != nil {
		WriteError(w, err)
		return
	}
	sc, err := st.GetPrototypeScreen(r.Context(), sid)
	if err != nil {
		WriteError(w, err)
		return
	}
	if sc.PrototypeID != p.ID {
		writeErrorCode(w, domain.ErrNotFound, "prototype screen not found", nil)
		return
	}
	rawHTML := sc.HTML
	if s.protoSvc != nil && sc.HTMLBlobSHA256 != "" {
		if blobHTML := s.protoSvc.ReadHTMLBlob(sc.HTMLBlobSHA256); blobHTML != "" {
			rawHTML = blobHTML
		}
	}
	var liveObs *domain.ScreenObservation
	if s.protoSvc != nil {
		if obsRep, oErr := s.protoSvc.ObserveScreen(r.Context(), p.ID, sc.ID); oErr == nil {
			liveObs = obsRep.LiveObservation
		}
	}
	var dsPtr *domain.DesignSystem
	if strings.TrimSpace(p.DesignSystemID) != "" {
		if ds, dErr := st.GetDesignSystem(r.Context(), p.DesignSystemID); dErr == nil {
			dsPtr = &ds
		}
	}
	report := prototype.LintPrototypeScreen(p, sc, rawHTML, liveObs, dsPtr)
	WriteJSON(w, http.StatusOK, mcpserver.SanitizeValue(report))
}

func (s *Server) ensurePluginMgr() *plugins.Manager {
	if s.pluginMgr != nil {
		return s.pluginMgr
	}
	return plugins.NewManager("")
}

func (s *Server) handleListPlugins(w http.ResponseWriter, _ *http.Request) {
	mgr := s.ensurePluginMgr()
	plugs, err := mgr.ListPlugins()
	if err != nil {
		WriteError(w, err)
		return
	}
	packs, _ := mgr.Packs().ListPacks()
	guides, _ := mgr.Packs().LoadStyleGuides()
	WriteJSON(w, http.StatusOK, map[string]any{
		"plugins":      sanitizedSlice(plugs),
		"packs":        sanitizedSlice(packs),
		"style_guides": sanitizedSlice(guides),
	})
}

func (s *Server) handleReloadPlugins(w http.ResponseWriter, r *http.Request) {
	mgr := s.ensurePluginMgr()
	if s.autoEng != nil {
		_, _ = s.autoEng.Reload(r.Context())
	}
	plugs, err := mgr.ListPlugins()
	if err != nil {
		WriteError(w, err)
		return
	}
	packs, _ := mgr.Packs().ListPacks()
	guides, _ := mgr.Packs().LoadStyleGuides()
	WriteJSON(w, http.StatusOK, map[string]any{
		"reloaded":     true,
		"plugins":      sanitizedSlice(plugs),
		"packs":        sanitizedSlice(packs),
		"style_guides": sanitizedSlice(guides),
	})
}

func (s *Server) handlePluginAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || action != "toggle" || strings.TrimSpace(id) == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "expected /api/v1/plugins/{id}:toggle", nil)
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if !decodeOrErr(w, r, &req) {
		return
	}
	mgr := s.ensurePluginMgr()
	updated, err := mgr.SetEnabled(id, req.Enabled)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{
		"plugin": mcpserver.SanitizeValue(updated),
	})
}

func (s *Server) handleListPacks(w http.ResponseWriter, r *http.Request) {
	loader := s.ensurePluginMgr().Packs()
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	tagParam := strings.TrimSpace(r.URL.Query().Get("tag"))
	var tags []string
	if tagParam != "" {
		for _, part := range strings.Split(tagParam, ",") {
			if t := strings.TrimSpace(part); t != "" {
				tags = append(tags, t)
			}
		}
	}
	packs, _ := loader.ListPacks()
	var guides []plugins.StyleGuide
	if q != "" || len(tags) > 0 {
		guides, _ = loader.SearchStyleGuides(q, tags)
	} else {
		guides, _ = loader.LoadStyleGuides()
	}
	templates, _ := loader.LoadTemplates()
	tokenSets, _ := loader.LoadTokenSets()
	WriteJSON(w, http.StatusOK, map[string]any{
		"packs":        sanitizedSlice(packs),
		"style_guides": sanitizedSlice(guides),
		"templates":    sanitizedSlice(templates),
		"token_sets":   sanitizedSlice(tokenSets),
	})
}

func hostCheckWithConnected(res domain.HostCheckResult) map[string]any {
	return map[string]any{
		"connected":  res.Status == "online",
		"server_id":  mcpserver.SanitizeString(res.ServerID),
		"name":       mcpserver.SanitizeString(res.Name),
		"transport":  mcpserver.SanitizeString(res.Transport),
		"status":     mcpserver.SanitizeString(res.Status),
		"tool_count": res.ToolCount,
		"latency_ms": res.LatencyMS,
		"checked_at": res.CheckedAt,
		"message":    mcpserver.SanitizeString(res.Message),
	}
}

func (s *Server) handleMCPClientsHostCheckAll(w http.ResponseWriter, r *http.Request) {
	if s.mcpClients == nil {
		WriteJSON(w, http.StatusOK, map[string]any{"items": []any{}, "total": 0})
		return
	}
	results := s.mcpClients.HostCheckAll(r.Context())
	items := make([]map[string]any, 0, len(results))
	for _, res := range results {
		items = append(items, hostCheckWithConnected(res))
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": items, "total": len(items)})
}

func (s *Server) handleMCPClientActionV3(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || action != "host-check" || strings.TrimSpace(id) == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "expected /api/v1/mcp-clients/{id}:host-check", nil)
		return
	}
	if s.mcpClients == nil {
		WriteJSON(w, http.StatusOK, map[string]any{
			"connected":  false,
			"server_id":  mcpserver.SanitizeString(id),
			"status":     "offline",
			"tool_count": 0,
			"latency_ms": int64(0),
			"checked_at": time.Now().UTC().Format(time.RFC3339),
			"message":    "mcp client manager unavailable",
		})
		return
	}
	res := s.mcpClients.HostCheck(r.Context(), id)
	WriteJSON(w, http.StatusOK, hostCheckWithConnected(res))
}

func (s *Server) handleListConnectHosts(w http.ResponseWriter, _ *http.Request) {
	hosts := mcpserver.SupportedConnectHosts()
	WriteJSON(w, http.StatusOK, map[string]any{
		"hosts": hosts,
		"total": len(hosts),
	})
}

func (s *Server) handleConnectHostAction(w http.ResponseWriter, r *http.Request) {
	host, action, hasColon := strings.Cut(r.PathValue("host"), ":")
	if !hasColon || strings.TrimSpace(host) == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "expected /api/v1/connect/{host}:preview or :check", nil)
		return
	}
	var req struct {
		HTTPMode   bool   `json:"http_mode"`
		AllowWrite bool   `json:"allow_write"`
		Toolset    string `json:"toolset"`
		Endpoint   string `json:"endpoint"`
	}
	if r.Body != nil && r.ContentLength != 0 {
		if !decodeOrErr(w, r, &req) {
			return
		}
	}
	endpoint := strings.TrimSpace(req.Endpoint)
	if endpoint == "" && r.Host != "" {
		endpoint = "http://" + r.Host + "/api/v1/mcp"
	}
	switch action {
	case "preview":
		plan, err := mcpserver.PlanConnect(mcpserver.ConnectOptions{
			Host:       host,
			HTTPMode:   req.HTTPMode,
			AllowWrite: req.AllowWrite,
			Toolset:    req.Toolset,
			Endpoint:   endpoint,
		})
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, mcpserver.SanitizeValue(plan))
	case "check":
		chk := mcpserver.CheckHostConnect(host, endpoint)
		WriteJSON(w, http.StatusOK, chk)
	default:
		writeErrorCode(w, domain.ErrInvalidArgument, "unsupported connect action: "+action, nil)
	}
}

func (s *Server) handleListMCPApps(w http.ResponseWriter, _ *http.Request) {
	apps := mcpserver.ListMCPApps()
	WriteJSON(w, http.StatusOK, map[string]any{
		"apps":  apps,
		"total": len(apps),
	})
}

func (s *Server) handlePreviewMCPApp(w http.ResponseWriter, r *http.Request) {
	uri := strings.TrimSpace(r.URL.Query().Get("uri"))
	if uri == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "uri query parameter is required", nil)
		return
	}
	var (
		htmlDoc string
		err     error
	)
	if s.vaultSvc != nil {
		if mcpSrv, mErr := s.newMCPServer(false); mErr == nil {
			htmlDoc, err = mcpSrv.RenderMCPAppHTML(r.Context(), uri)
		} else {
			htmlDoc, err = mcpserver.RenderMCPAppHTML(r.Context(), uri)
		}
	} else {
		htmlDoc, err = mcpserver.RenderMCPAppHTML(r.Context(), uri)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Security-Policy", mcpAppPreviewCSP)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(htmlDoc))
}

func sanitizedSlice[T any](in []T) any {
	if len(in) == 0 {
		return []any{}
	}
	return mcpserver.SanitizeValue(in)
}
