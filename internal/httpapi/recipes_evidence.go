package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerRecipeEvidenceRoutes() {
	// Read-only Recipe pipeline & authoritative conformance check routes.
	s.mux.HandleFunc("GET /api/v1/repos/{r}/recipes", s.handleListRecipes)
	s.mux.HandleFunc("GET /api/v1/repos/{r}/recipes/{id}", s.handleGetRecipe)
	// Handles POST /api/v1/repos/{r}/recipes/{id}:check without ServeMux wildcard suffix panics.
	s.mux.HandleFunc("POST /api/v1/repos/{r}/recipes/{id}", s.handleRecipeAction)

	// Append-only, immutable Render Evidence routes.
	s.mux.HandleFunc("GET /api/v1/vault/evidence", s.handleListEvidence)
	s.mux.HandleFunc("POST /api/v1/vault/evidence", s.handleRecordEvidence)
	s.mux.HandleFunc("GET /api/v1/vault/evidence/summary", s.handleEvidenceSummary)
	s.mux.HandleFunc("GET /api/v1/vault/evidence/{id}", s.handleGetEvidence)
	s.mux.HandleFunc("PUT /api/v1/vault/evidence/{id}", s.handleEvidenceImmutable)
	s.mux.HandleFunc("PATCH /api/v1/vault/evidence/{id}", s.handleEvidenceImmutable)
	s.mux.HandleFunc("DELETE /api/v1/vault/evidence/{id}", s.handleEvidenceImmutable)
	s.mux.HandleFunc("PUT /api/v1/vault/evidence", s.handleEvidenceImmutable)
	s.mux.HandleFunc("PATCH /api/v1/vault/evidence", s.handleEvidenceImmutable)
	s.mux.HandleFunc("DELETE /api/v1/vault/evidence", s.handleEvidenceImmutable)
}

func (s *Server) ensureRecipes(w http.ResponseWriter) (kernel.RecipeService, bool) {
	if !s.ensureService(w) {
		return nil, false
	}
	rs := s.svc.Recipes()
	if rs == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "recipe service is unavailable", nil)
		return nil, false
	}
	return rs, true
}

func (s *Server) ensureEvidence(w http.ResponseWriter) (kernel.EvidenceStore, bool) {
	if !s.ensureService(w) {
		return nil, false
	}
	es := s.svc.Evidence()
	if es == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "render evidence store is unavailable", nil)
		return nil, false
	}
	return es, true
}

func (s *Server) handleListRecipes(w http.ResponseWriter, r *http.Request) {
	rs, ok := s.ensureRecipes(w)
	if !ok {
		return
	}
	repoID := strings.TrimSpace(r.PathValue("r"))
	if repoID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "repository id is required", nil)
		return
	}
	recipes, err := rs.ListRecipes(r.Context(), repoID)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.RecipeSummaryDTO, len(recipes))
	for i, rec := range recipes {
		items[i] = toRecipeSummaryDTO(rec)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListRecipesResponse{Items: items})
}

func (s *Server) handleGetRecipe(w http.ResponseWriter, r *http.Request) {
	rs, ok := s.ensureRecipes(w)
	if !ok {
		return
	}
	repoID := strings.TrimSpace(r.PathValue("r"))
	recipeID := strings.TrimSpace(r.PathValue("id"))
	if repoID == "" || recipeID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "repository id and recipe id are required", nil)
		return
	}
	rec, err := rs.GetRecipe(r.Context(), repoID, recipeID)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toRecipeDetailDTO(rec))
}

func (s *Server) handleRecipeAction(w http.ResponseWriter, r *http.Request) {
	rawID := r.PathValue("id")
	if !strings.HasSuffix(rawID, ":check") {
		writeErrorCode(w, domain.ErrNotFound, "API endpoint not found", nil)
		return
	}
	recipeID := strings.TrimSpace(strings.TrimSuffix(rawID, ":check"))
	if recipeID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "recipe id is required", nil)
		return
	}
	// The checker has no body parameters. Consume chunked input through the
	// middleware's MaxBytesReader before doing the computation.
	if r.Body != nil {
		if _, err := io.Copy(io.Discard, r.Body); err != nil {
			WriteError(w, err)
			return
		}
	}
	rs, ok := s.ensureRecipes(w)
	if !ok {
		return
	}
	repoID := strings.TrimSpace(r.PathValue("r"))
	if repoID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "repository id is required", nil)
		return
	}
	conf, err := rs.CheckRecipe(r.Context(), repoID, recipeID)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.CheckRecipeResponse{
		RecipeID:    recipeID,
		Conformance: toRecipeConformanceDTO(conf),
	})
}

func (s *Server) handleEvidenceSummary(w http.ResponseWriter, r *http.Request) {
	es, ok := s.ensureEvidence(w)
	if !ok {
		return
	}
	summaries, err := es.SummarizeEvidence(r.Context(), strings.TrimSpace(r.URL.Query().Get("repo_id")))
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.SolutionEvidenceSummaryDTO, len(summaries))
	for i, summary := range summaries {
		dto := apitypes.SolutionEvidenceSummaryDTO(summary)
		dto.SolutionRef = SanitizeString(dto.SolutionRef)
		dto.LatestOutputAssetID = SanitizeString(dto.LatestOutputAssetID)
		dto.RecentAssetIDs = make([]string, len(summary.RecentAssetIDs))
		for j, id := range summary.RecentAssetIDs {
			dto.RecentAssetIDs[j] = SanitizeString(id)
		}
		items[i] = dto
	}
	WriteJSON(w, http.StatusOK, apitypes.EvidenceSummaryResponse{Items: items})
}

func (s *Server) handleListEvidence(w http.ResponseWriter, r *http.Request) {
	es, ok := s.ensureEvidence(w)
	if !ok {
		return
	}

	q := r.URL.Query()
	assetID := strings.TrimSpace(q.Get("asset_id"))
	if assetID == "" {
		assetID = strings.TrimSpace(q.Get("output_asset_id"))
	}
	solutionRef := strings.TrimSpace(q.Get("solution_ref"))
	role := strings.TrimSpace(q.Get("role"))
	locale := strings.TrimSpace(q.Get("locale"))
	qaFilter := strings.TrimSpace(q.Get("qa"))
	if qaFilter == "" {
		qaFilter = strings.TrimSpace(q.Get("qa_status"))
	}
	if qaFilter != "" && !domain.QAStatus(qaFilter).Valid() {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid qa status filter", nil)
		return
	}

	var canonicalPtr *bool
	if rawCanon := strings.TrimSpace(q.Get("canonical")); rawCanon != "" {
		b, err := strconv.ParseBool(rawCanon)
		if err != nil {
			writeErrorCode(w, domain.ErrInvalidArgument, "canonical must be a boolean", nil)
			return
		}
		canonicalPtr = &b
	}

	limit := 0
	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil || n < 0 {
			writeErrorCode(w, domain.ErrInvalidArgument, "limit must be a non-negative integer", nil)
			return
		}
		limit = n
	}

	storeLimit := limit
	if assetID != "" || qaFilter != "" {
		// Fetch full matching subset before applying HTTP-level asset_id/qa filters
		// so limit applies after filtering rather than truncating prematurely.
		storeLimit = 0
	}

	records, err := es.ListEvidence(r.Context(), kernel.ListEvidenceQuery{
		SolutionRef: solutionRef,
		Role:        role,
		Locale:      locale,
		Canonical:   canonicalPtr,
		Limit:       storeLimit,
	})
	if err != nil {
		WriteError(w, err)
		return
	}

	items := make([]apitypes.RenderEvidenceDTO, 0, len(records))
	for _, ev := range records {
		if assetID != "" && ev.OutputAssetID != assetID {
			continue
		}
		if qaFilter != "" && string(ev.QAStatus) != qaFilter {
			continue
		}
		items = append(items, toRenderEvidenceDTO(ev))
		if limit > 0 && len(items) >= limit {
			break
		}
	}

	WriteJSON(w, http.StatusOK, apitypes.ListEvidenceResponse{Items: items})
}

func (s *Server) handleGetEvidence(w http.ResponseWriter, r *http.Request) {
	es, ok := s.ensureEvidence(w)
	if !ok {
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "evidence id is required", nil)
		return
	}
	ev, err := es.GetEvidence(r.Context(), id)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toRenderEvidenceDTO(ev))
}

type recordEvidenceHTTPRequest struct {
	apitypes.RecordEvidenceRequest
	Force bool `json:"force,omitempty"`
}

func (s *Server) handleRecordEvidence(w http.ResponseWriter, r *http.Request) {
	es, ok := s.ensureEvidence(w)
	if !ok {
		return
	}

	rawBody, err := readAllBody(r)
	if err != nil {
		WriteError(w, err)
		return
	}

	// Defense-in-depth: reject raw Provider payloads or credentials anywhere in the JSON body (AGENTS.md:31).
	var rawObj map[string]any
	if err := decodeJSONBytes(rawBody, &rawObj); err != nil {
		WriteError(w, err)
		return
	}
	if reason, bad := detectForbiddenEvidencePayload(rawObj); bad {
		writeErrorCode(w, domain.ErrInvalidArgument, reason, nil)
		return
	}

	var req recordEvidenceHTTPRequest
	if err := decodeJSONBytes(rawBody, &req); err != nil {
		WriteError(w, err)
		return
	}

	outputAssetID := strings.TrimSpace(req.OutputAssetID)
	solutionRef := strings.TrimSpace(req.SolutionRef)
	role := strings.TrimSpace(req.Role)
	locale := strings.TrimSpace(req.Locale)
	templateDigest := strings.TrimSpace(req.TemplateDigest)

	if outputAssetID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "output_asset_id is required", nil)
		return
	}
	if !strings.HasPrefix(solutionRef, "promptrepo://") {
		writeErrorCode(w, domain.ErrInvalidArgument, "solution_ref must be a promptrepo:// reference", nil)
		return
	}
	if role == "" || locale == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "role and locale are required", nil)
		return
	}
	if !strings.HasPrefix(templateDigest, "sha256:") || len(templateDigest) <= len("sha256:") {
		writeErrorCode(w, domain.ErrInvalidArgument, "template_digest must be a sha256:<hex> digest", nil)
		return
	}

	qaStatus := domain.QAStatus(strings.TrimSpace(req.QAStatus))
	if qaStatus == "" {
		qaStatus = domain.QAPending
	}
	if !qaStatus.Valid() {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid qa_status", nil)
		return
	}

	varsMap := req.Variables
	if varsMap == nil {
		varsMap = map[string]any{}
	}
	varsJSON, err := json.Marshal(varsMap)
	if err != nil {
		writeErrorCode(w, domain.ErrInvalidArgument, "variables must be JSON-serializable", nil)
		return
	}
	varSum := sha256.Sum256(varsJSON)
	varsDigest := "sha256:" + hex.EncodeToString(varSum[:])

	ev := domain.RenderEvidence{
		OutputAssetID:         outputAssetID,
		SolutionRef:           solutionRef,
		Role:                  role,
		Locale:                locale,
		TemplateDigest:        templateDigest,
		ContractDigest:        strings.TrimSpace(req.ContractDigest),
		VariablesRedactedJSON: varsJSON,
		VariablesDigest:       varsDigest,
		InputAssetIDs:         append([]string(nil), req.InputAssetIDs...),
		Provider:              SanitizeString(strings.TrimSpace(req.Provider)),
		Model:                 SanitizeString(strings.TrimSpace(req.Model)),
		Seed:                  strings.TrimSpace(req.Seed),
		RunID:                 strings.TrimSpace(req.RunID),
		ResultID:              strings.TrimSpace(req.ResultID),
		RegistrySessionRef:    strings.TrimSpace(req.RegistrySessionRef),
		Canonical:             req.Canonical,
		QAStatus:              qaStatus,
		FailureTags:           append([]string(nil), req.FailureTags...),
		ParentEvidenceID:      strings.TrimSpace(req.ParentEvidenceID),
	}

	forceStale := req.ForceStale || req.Force
	recorded, err := es.RecordEvidence(r.Context(), ev, forceStale)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toRenderEvidenceDTO(recorded))
}

func (s *Server) handleEvidenceImmutable(w http.ResponseWriter, _ *http.Request) {
	writeErrorCode(w, domain.ErrEvidenceImmutable, "render evidence is append-only and immutable", nil)
}

var forbiddenEvidenceKeys = map[string]struct{}{
	"provider_payload": {},
	"raw_payload":      {},
	"request_payload":  {},
	"response_payload": {},
	"provider_request": {},
	"api_key":          {},
	"apikey":           {},
	"authorization":    {},
	"auth_header":      {},
	"bearer":           {},
	"access_token":     {},
	"refresh_token":    {},
	"client_secret":    {},
	"private_key":      {},
	"credential":       {},
	"credentials":      {},
}

func detectForbiddenEvidencePayload(v any) (string, bool) {
	switch tv := v.(type) {
	case map[string]any:
		for k, val := range tv {
			lower := strings.ToLower(strings.TrimSpace(k))
			if _, forbidden := forbiddenEvidenceKeys[lower]; forbidden {
				return "provider payloads and credentials are forbidden in render evidence", true
			}
			if reason, bad := detectForbiddenEvidencePayload(val); bad {
				return reason, true
			}
		}
	case []any:
		for _, item := range tv {
			if reason, bad := detectForbiddenEvidencePayload(item); bad {
				return reason, true
			}
		}
	case string:
		if hasForbiddenCredentialValue(tv) {
			return "credential or private key material is forbidden in render evidence", true
		}
	}
	return "", false
}

func hasForbiddenCredentialValue(s string) bool {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return false
	}
	lower := strings.ToLower(trimmed)
	if strings.Contains(lower, "bearer ") ||
		strings.Contains(trimmed, "-----BEGIN ") ||
		strings.HasPrefix(trimmed, "sk-") ||
		strings.Contains(trimmed, " sk-") ||
		strings.Contains(trimmed, `"sk-`) {
		return true
	}
	return false
}

func toRecipeSummaryDTO(rec domain.Recipe) apitypes.RecipeSummaryDTO {
	return apitypes.RecipeSummaryDTO{
		ID:            rec.ID,
		SchemaVersion: rec.SchemaVersion,
		RelPath:       rec.RelPath,
		Title:         SanitizeString(rec.Title),
		Summary:       SanitizeString(rec.Summary),
		StepCount:     len(rec.Steps),
		EdgeCount:     len(rec.Edges),
		HasCycle:      rec.HasCycle,
	}
}

func toRecipeDetailDTO(rec domain.Recipe) apitypes.RecipeDetailDTO {
	steps := make([]apitypes.RecipeStepDTO, len(rec.Steps))
	for i, st := range rec.Steps {
		var bindings []apitypes.RecipeBindingDTO
		if len(st.Bindings) > 0 {
			bindings = make([]apitypes.RecipeBindingDTO, len(st.Bindings))
			for j, b := range st.Bindings {
				bindings[j] = apitypes.RecipeBindingDTO{
					Input:      b.Input,
					SourceKind: b.SourceKind,
					FromStep:   b.FromStep,
					FromField:  b.FromField,
					Literal:    sanitizeValue(b.Literal),
				}
			}
		}
		steps[i] = apitypes.RecipeStepDTO{
			ID:        st.ID,
			Ref:       st.Ref,
			Role:      st.Role,
			Locale:    st.Locale,
			DependsOn: append([]string(nil), st.DependsOn...),
			Bindings:  bindings,
			Layer:     st.Layer,
		}
	}

	edges := make([]apitypes.RecipeEdgeDTO, len(rec.Edges))
	for i, e := range rec.Edges {
		edges[i] = apitypes.RecipeEdgeDTO{
			From:  e.From,
			To:    e.To,
			Kind:  string(e.Kind),
			Field: e.Field,
		}
	}

	var layers [][]string
	if len(rec.Layers) > 0 {
		layers = make([][]string, len(rec.Layers))
		for i, layer := range rec.Layers {
			layers[i] = append([]string(nil), layer...)
		}
	}

	var presets map[string]map[string]any
	if len(rec.Presets) > 0 {
		presets = make(map[string]map[string]any, len(rec.Presets))
		for k, v := range rec.Presets {
			presets[k] = SanitizeMap(v)
		}
	}

	var conf *apitypes.RecipeConformanceDTO
	if rec.Conformance != nil {
		dto := toRecipeConformanceDTO(*rec.Conformance)
		conf = &dto
	}

	return apitypes.RecipeDetailDTO{
		ID:            rec.ID,
		SchemaVersion: rec.SchemaVersion,
		RelPath:       rec.RelPath,
		Title:         SanitizeString(rec.Title),
		Summary:       SanitizeString(rec.Summary),
		Steps:         steps,
		Edges:         edges,
		Layers:        layers,
		Presets:       presets,
		HasCycle:      rec.HasCycle,
		Conformance:   conf,
	}
}

func toRecipeConformanceDTO(c domain.RecipeConformance) apitypes.RecipeConformanceDTO {
	var findings []apitypes.RecipeFindingDTO
	if len(c.Findings) > 0 {
		findings = make([]apitypes.RecipeFindingDTO, len(c.Findings))
		for i, f := range c.Findings {
			findings[i] = apitypes.RecipeFindingDTO{
				Code:     f.Code,
				Severity: f.Severity,
				Step:     f.Step,
				Field:    f.Field,
				Ref:      SanitizeString(f.Ref),
				Message:  SanitizeString(f.Message),
			}
		}
	}
	return apitypes.RecipeConformanceDTO{
		SchemaVersion: c.SchemaVersion,
		Conformant:    c.Conformant,
		Valid:         c.Valid,
		Order:         append([]string(nil), c.Order...),
		Findings:      findings,
	}
}

func toRenderEvidenceDTO(ev domain.RenderEvidence) apitypes.RenderEvidenceDTO {
	var failureTags []string
	if len(ev.FailureTags) > 0 {
		failureTags = make([]string, len(ev.FailureTags))
		for i, t := range ev.FailureTags {
			failureTags[i] = SanitizeString(t)
		}
	}
	return apitypes.RenderEvidenceDTO{
		ID:                    ev.ID,
		OutputAssetID:         ev.OutputAssetID,
		SolutionRef:           ev.SolutionRef,
		Role:                  ev.Role,
		Locale:                ev.Locale,
		TemplateDigest:        ev.TemplateDigest,
		ContractDigest:        ev.ContractDigest,
		VariablesRedactedJSON: sanitizeRawJSON(ev.VariablesRedactedJSON),
		VariablesDigest:       ev.VariablesDigest,
		InputAssetIDs:         append([]string(nil), ev.InputAssetIDs...),
		Provider:              SanitizeString(ev.Provider),
		Model:                 SanitizeString(ev.Model),
		Seed:                  SanitizeString(ev.Seed),
		RunID:                 SanitizeString(ev.RunID),
		ResultID:              SanitizeString(ev.ResultID),
		RegistrySessionRef:    SanitizeString(ev.RegistrySessionRef),
		Canonical:             ev.Canonical,
		QAStatus:              string(ev.QAStatus),
		FailureTags:           failureTags,
		ParentEvidenceID:      ev.ParentEvidenceID,
		StaleDigest:           ev.StaleDigest,
		CreatedAt:             ev.CreatedAt,
	}
}
