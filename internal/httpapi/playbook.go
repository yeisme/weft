package httpapi

import (
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/playbook"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerPlaybookRoutes() {
	m := s.mux
	// Pattern / Feature Cards
	m.HandleFunc("GET /api/v1/playbook/patterns", s.handleListPatterns)
	m.HandleFunc("POST /api/v1/playbook/patterns", s.handleCreatePattern)
	m.HandleFunc("GET /api/v1/playbook/patterns/{id}", s.handleGetPattern)
	m.HandleFunc("PATCH /api/v1/playbook/patterns/{id}", s.handlePatchPattern)
	m.HandleFunc("DELETE /api/v1/playbook/patterns/{id}", s.handleDeletePattern)

	// Parameterized SQLite Prompt Recipes
	m.HandleFunc("GET /api/v1/playbook/prompts", s.handleListPrompts)
	m.HandleFunc("POST /api/v1/playbook/prompts", s.handleCreatePrompt)
	m.HandleFunc("GET /api/v1/playbook/prompts/{id}", s.handleGetPrompt)
	m.HandleFunc("PATCH /api/v1/playbook/prompts/{id}", s.handlePatchPrompt)
	m.HandleFunc("DELETE /api/v1/playbook/prompts/{id}", s.handleDeletePrompt)
	m.HandleFunc("POST /api/v1/playbook/prompts/{id}", s.handlePromptAction)

	// Taste Memory (TASTE.md)
	m.HandleFunc("GET /api/v1/playbook/taste", s.handleListTasteRules)
	m.HandleFunc("POST /api/v1/playbook/taste", s.handleCreateTasteRule)
	m.HandleFunc("PATCH /api/v1/playbook/taste/{id}", s.handlePatchTasteRule)
	m.HandleFunc("DELETE /api/v1/playbook/taste/{id}", s.handleDeleteTasteRule)
	m.HandleFunc("GET /api/v1/playbook/taste.md", s.handleGetTasteMD)

	// Distill Inbox, Reverse Prompting & Domain Synthesis
	m.HandleFunc("GET /api/v1/playbook/inbox", s.handleListDistillInbox)
	m.HandleFunc("POST /api/v1/playbook/inbox/{id}", s.handleDistillInboxAction)
	m.HandleFunc("POST /api/v1/playbook:distill", s.handlePlaybookDistill)
	m.HandleFunc("POST /api/v1/playbook:reverse-prompt", s.handlePlaybookReversePrompt)
	m.HandleFunc("POST /api/v1/playbook:synthesize", s.handlePlaybookSynthesize)

	// Six-Dimensional Taxonomy & Aliases
	m.HandleFunc("GET /api/v1/playbook/taxonomy", s.handleGetTaxonomy)
	m.HandleFunc("POST /api/v1/playbook/taxonomy/aliases", s.handleUpsertTagAlias)
	m.HandleFunc("DELETE /api/v1/playbook/taxonomy/aliases/{alias}", s.handleDeleteTagAlias)
}

func (s *Server) ensurePlaybookSvc(w http.ResponseWriter) (*playbook.Service, bool) {
	if s.playbookSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "playbook service unavailable", nil)
		return nil, false
	}
	return s.playbookSvc, true
}

func (s *Server) handleListPatterns(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	_ = svc.EnsureDefaults(r.Context())
	q := r.URL.Query()
	items, err := st.ListPatternCards(r.Context(), store.PlaybookFilter{
		Tag: q.Get("tag"), Query: q.Get("q"), IncludePrivate: true,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.PatternCardDTO, 0, len(items))
	for _, it := range items {
		it.SnippetHTML = svc.ReadSnippetHTML(it.SnippetHTMLBlobSHA256)
		dtos = append(dtos, toPatternCardDTO(it))
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handleCreatePattern(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	var req apitypes.CreatePatternCardRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	card, err := svc.CreatePatternCard(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toPatternCardDTO(card))
}

func (s *Server) handleGetPattern(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	card, err := st.GetPatternCard(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	card.SnippetHTML = svc.ReadSnippetHTML(card.SnippetHTMLBlobSHA256)
	WriteJSON(w, http.StatusOK, toPatternCardDTO(card))
}

func (s *Server) handlePatchPattern(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UpdatePatternCardRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.PatternCardPatch{
		Title: req.Title, Summary: req.Summary, StatesMatrix: req.StatesMatrix,
		LayoutNotesMD: req.LayoutNotesMD, Rating: req.Rating,
	}
	if req.UserFlow != nil {
		patch.UserFlow = &req.UserFlow
	}
	if req.Acceptance != nil {
		patch.Acceptance = &req.Acceptance
	}
	if req.Tags != nil {
		norm := playbook.NormalizeTags(r.Context(), st, req.Tags)
		patch.Tags = &norm
	}
	if req.Visibility != nil {
		v := domain.PlaybookVisibility(*req.Visibility)
		patch.Visibility = &v
	}
	if req.SnippetHTML != nil {
		sha, err := svc.SaveSnippetHTML(*req.SnippetHTML)
		if err != nil {
			WriteError(w, err)
			return
		}
		patch.SnippetHTMLBlobSHA256 = &sha
	}
	upd, err := st.UpdatePatternCard(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	upd.SnippetHTML = svc.ReadSnippetHTML(upd.SnippetHTMLBlobSHA256)
	WriteJSON(w, http.StatusOK, toPatternCardDTO(upd))
}

func (s *Server) handleDeletePattern(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeletePatternCard(r.Context(), r.PathValue("id")); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleListPrompts(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	_ = svc.EnsureDefaults(r.Context())
	q := r.URL.Query()
	items, err := st.ListPromptRecipes(r.Context(), store.PlaybookFilter{
		Category: q.Get("category"), Tag: q.Get("tag"), Query: q.Get("q"), IncludePrivate: true,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.PromptRecipeDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toPromptRecipeDTO(it))
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handleCreatePrompt(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	var req apitypes.CreatePromptRecipeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	rec, err := svc.CreatePromptRecipe(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toPromptRecipeDTO(rec))
}

func (s *Server) handleGetPrompt(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	rec, err := st.GetPromptRecipe(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toPromptRecipeDTO(rec))
}

func (s *Server) handlePatchPrompt(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UpdatePromptRecipeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.PromptRecipePatch{
		Title: req.Title, Summary: req.Summary, TemplateBody: req.TemplateBody,
		NegativeConstraints: req.NegativeConstraints, TargetSurface: req.TargetSurface,
		ModelHint: req.ModelHint, ProofAssetID: req.ProofAssetID, ProofScreenID: req.ProofScreenID,
		Rating: req.Rating,
	}
	if req.Category != nil {
		c := domain.PromptCategory(*req.Category)
		patch.Category = &c
	}
	if req.Visibility != nil {
		v := domain.PlaybookVisibility(*req.Visibility)
		patch.Visibility = &v
	}
	if req.Tags != nil {
		norm := playbook.NormalizeTags(r.Context(), st, req.Tags)
		patch.Tags = &norm
	}
	if req.Variables != nil {
		vars := make([]domain.PromptVariable, 0, len(req.Variables))
		for _, v := range req.Variables {
			vars = append(vars, domain.PromptVariable{
				Name: v.Name, Label: v.Label, Default: v.Default, Options: v.Options, Description: v.Description,
			})
		}
		patch.Variables = &vars
	}
	upd, err := st.UpdatePromptRecipe(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toPromptRecipeDTO(upd))
}

func (s *Server) handleDeletePrompt(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeletePromptRecipe(r.Context(), r.PathValue("id")); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handlePromptAction(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || action != "render" {
		writeErrorCode(w, domain.ErrInvalidArgument, "expected /api/v1/playbook/prompts/{id}:render", nil)
		return
	}
	var req apitypes.RenderPromptRecipeRequest
	_ = decodeJSONBody(r, &req)
	res, err := svc.RenderPromptRecipe(r.Context(), id, req.Values)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleListTasteRules(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	_ = svc.EnsureDefaults(r.Context())
	items, err := st.ListTasteRules(r.Context(), r.URL.Query().Get("scope"), r.URL.Query().Get("enabled_only") == "1", true)
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.TasteRuleDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toTasteRuleDTO(it))
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handleCreateTasteRule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateTasteRuleRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	en := true
	if req.Enabled != nil {
		en = *req.Enabled
	}
	priv := true
	if req.PrivateOnly != nil {
		priv = *req.PrivateOnly
	}
	rule, err := st.CreateTasteRule(r.Context(), domain.TasteRule{
		Kind: domain.TasteRuleKind(req.Kind), Scope: req.Scope, Title: req.Title,
		RuleText: req.RuleText, Rationale: req.Rationale, EvidenceRefs: req.EvidenceRefs,
		Confidence: req.Confidence, Enabled: en, PrivateOnly: priv,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toTasteRuleDTO(rule))
}

func (s *Server) handlePatchTasteRule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UpdateTasteRuleRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.TasteRulePatch{
		Scope: req.Scope, Title: req.Title, RuleText: req.RuleText,
		Rationale: req.Rationale, Enabled: req.Enabled, PrivateOnly: req.PrivateOnly,
	}
	if req.Kind != nil {
		k := domain.TasteRuleKind(*req.Kind)
		patch.Kind = &k
	}
	upd, err := st.UpdateTasteRule(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toTasteRuleDTO(upd))
}

func (s *Server) handleDeleteTasteRule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeleteTasteRule(r.Context(), r.PathValue("id")); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleGetTasteMD(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	md, err := svc.CompileTasteMD(r.Context(), r.URL.Query().Get("scope"), true)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"markdown": md})
}

func (s *Server) handleListDistillInbox(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	q := r.URL.Query()
	items, err := st.ListDistillInbox(r.Context(), q.Get("status"), q.Get("kind"))
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.DistillInboxItemDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toDistillInboxDTO(it))
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handleDistillInboxAction(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon {
		writeErrorCode(w, domain.ErrInvalidArgument, "expected /inbox/{id}:approve or :dismiss", nil)
		return
	}
	switch action {
	case "approve":
		res, err := svc.ApproveInboxItem(r.Context(), id)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, res)
	case "dismiss":
		upd, err := st.UpdateDistillInboxStatus(r.Context(), id, domain.DistillDismissed, "")
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, toDistillInboxDTO(upd))
	default:
		writeErrorCode(w, domain.ErrInvalidArgument, "unsupported inbox action", nil)
	}
}

func (s *Server) handlePlaybookDistill(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	var req apitypes.DistillRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	items, err := svc.Distill(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.DistillInboxItemDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toDistillInboxDTO(it))
	}
	WriteJSON(w, http.StatusCreated, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handlePlaybookReversePrompt(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	var req apitypes.ReversePromptRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := svc.ReversePrompt(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, res)
}

func (s *Server) handlePlaybookSynthesize(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	var req apitypes.SynthesizePlaybookRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := svc.SynthesizePlaybook(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleGetTaxonomy(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	_ = svc.EnsureDefaults(r.Context())
	aliases, err := st.ListTagAliases(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.TagAliasDTO, 0, len(aliases))
	for _, a := range aliases {
		dtos = append(dtos, apitypes.TagAliasDTO{
			AliasKey: a.AliasKey, CanonicalKey: a.CanonicalKey, Locale: a.Locale, CreatedAt: a.CreatedAt,
		})
	}
	WriteJSON(w, http.StatusOK, apitypes.TaxonomyOverviewResponse{
		Namespaces: domain.DesignerTaxonomyNamespaces,
		Aliases:    dtos,
	})
}

func (s *Server) handleUpsertTagAlias(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UpsertTagAliasRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	a, err := st.UpsertTagAlias(r.Context(), domain.TagAlias{
		AliasKey: req.AliasKey, CanonicalKey: req.CanonicalKey, Locale: req.Locale,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, apitypes.TagAliasDTO{
		AliasKey: a.AliasKey, CanonicalKey: a.CanonicalKey, Locale: a.Locale, CreatedAt: a.CreatedAt,
	})
}

func (s *Server) handleDeleteTagAlias(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeleteTagAlias(r.Context(), r.PathValue("alias")); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// --- DTO Mappers ---

func toPatternCardDTO(c domain.PatternCard) apitypes.PatternCardDTO {
	return apitypes.PatternCardDTO{
		ID: c.ID, Slug: c.Slug, Title: c.Title, Summary: c.Summary,
		UserFlow: c.UserFlow, StatesMatrix: c.StatesMatrix, LayoutNotesMD: c.LayoutNotesMD,
		Acceptance: c.Acceptance, SnippetHTMLBlobSHA256: c.SnippetHTMLBlobSHA256,
		SnippetHTML: c.SnippetHTML, SourceAssetIDs: c.SourceAssetIDs, SourceScreenID: c.SourceScreenID,
		Tags: c.Tags, Rating: c.Rating, UseCount: c.UseCount, Visibility: string(c.Visibility),
		CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt,
	}
}

func toPromptRecipeDTO(r domain.PromptRecipe) apitypes.PromptRecipeDTO {
	vars := make([]apitypes.PromptVariableDTO, 0, len(r.Variables))
	for _, v := range r.Variables {
		vars = append(vars, apitypes.PromptVariableDTO{
			Name: v.Name, Label: v.Label, Default: v.Default, Options: v.Options, Description: v.Description,
		})
	}
	return apitypes.PromptRecipeDTO{
		ID: r.ID, Slug: r.Slug, Title: r.Title, Summary: r.Summary, Category: string(r.Category),
		TemplateBody: r.TemplateBody, Variables: vars, NegativeConstraints: r.NegativeConstraints,
		TargetSurface: r.TargetSurface, ModelHint: r.ModelHint, ProofAssetID: r.ProofAssetID,
		ProofScreenID: r.ProofScreenID, SourceKind: string(r.SourceKind), Tags: r.Tags,
		Rating: r.Rating, UseCount: r.UseCount, Visibility: string(r.Visibility),
		LastUsedAt: r.LastUsedAt, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func toTasteRuleDTO(r domain.TasteRule) apitypes.TasteRuleDTO {
	return apitypes.TasteRuleDTO{
		ID: r.ID, Kind: string(r.Kind), Scope: r.Scope, Title: r.Title, RuleText: r.RuleText,
		Rationale: r.Rationale, EvidenceRefs: r.EvidenceRefs, Confidence: r.Confidence,
		Enabled: r.Enabled, PrivateOnly: r.PrivateOnly, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func toDistillInboxDTO(it domain.DistillInboxItem) apitypes.DistillInboxItemDTO {
	return apitypes.DistillInboxItemDTO{
		ID: it.ID, ProposalKind: string(it.ProposalKind), TriggerSource: it.TriggerSource,
		Title: it.Title, Summary: it.Summary, Payload: it.Payload, SourceRefs: it.SourceRefs,
		Status: string(it.Status), CommittedRefID: it.CommittedRefID,
		CreatedAt: it.CreatedAt, UpdatedAt: it.UpdatedAt,
	}
}
