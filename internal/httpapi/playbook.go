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
	m.HandleFunc("POST /api/v1/playbook/patterns/{id}", s.handlePatternAction)

	// Parameterized SQLite Prompt Recipes
	m.HandleFunc("GET /api/v1/playbook/prompts", s.handleListPrompts)
	m.HandleFunc("POST /api/v1/playbook/prompts", s.handleCreatePrompt)
	m.HandleFunc("GET /api/v1/playbook/prompts/{id}", s.handleGetPrompt)
	m.HandleFunc("PATCH /api/v1/playbook/prompts/{id}", s.handlePatchPrompt)
	m.HandleFunc("DELETE /api/v1/playbook/prompts/{id}", s.handleDeletePrompt)
	m.HandleFunc("POST /api/v1/playbook/prompts/{id}", s.handlePromptAction)

	// Taste Memory (TASTE.md)
	m.HandleFunc("GET /api/v1/playbook/taste", s.handleListTasteRules)
	m.HandleFunc("GET /api/v1/playbook/taste/{id}", s.handleGetTasteRule)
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
		Tag: st.ResolveTagAlias(r.Context(), q.Get("tag")), IncludePrivate: true,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.PatternCardDTO, 0, len(items))
	for _, it := range items {
		it.SnippetHTML = svc.ReadSnippetHTML(it.SnippetHTMLBlobSHA256)
		dto := toPatternCardDTO(it, q.Get("locale"))
		fields := []string{dto.Title, dto.Summary, dto.LayoutNotesMD, dto.SnippetHTML}
		fields = append(fields, dto.UserFlow...)
		fields = append(fields, dto.Acceptance...)
		for k, v := range dto.StatesMatrix {
			fields = append(fields, k, v)
		}
		fields = append(fields, dto.Tags...)
		if matchesText(q.Get("q"), fields) {
			dtos = append(dtos, dto)
		}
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
	WriteJSON(w, http.StatusCreated, toPatternCardDTO(card, r.URL.Query().Get("locale")))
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
	_ = svc.EnsureDefaults(r.Context())
	card, err := st.GetPatternCard(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	card.SnippetHTML = svc.ReadSnippetHTML(card.SnippetHTMLBlobSHA256)
	dto := toPatternCardDTO(card, r.URL.Query().Get("locale"))
	if card.SourceScreenID != "" {
		if screen, err := st.GetPrototypeScreen(r.Context(), card.SourceScreenID); err == nil {
			dto.SourcePrototypeID = screen.PrototypeID
		}
	}
	WriteJSON(w, http.StatusOK, dto)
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
		SourceAssetIDs: req.SourceAssetIDs,
		Title:          req.Title, Summary: req.Summary, StatesMatrix: req.StatesMatrix,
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
	WriteJSON(w, http.StatusOK, toPatternCardDTO(upd, r.URL.Query().Get("locale")))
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

func (s *Server) handlePatternAction(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensurePlaybookSvc(w)
	if !ok {
		return
	}
	id, action, _ := strings.Cut(r.PathValue("id"), ":")
	if action != "restore" && action != "reset" {
		writeErrorCode(w, domain.ErrInvalidArgument, "expected restore or reset", nil)
		return
	}
	if err := svc.ChangePattern(r.Context(), id, action); err != nil {
		WriteError(w, err)
		return
	}
	r.SetPathValue("id", id)
	s.handleGetPattern(w, r)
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
		Category: q.Get("category"), Tag: st.ResolveTagAlias(r.Context(), q.Get("tag")), IncludePrivate: true,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.PromptRecipeDTO, 0, len(items))
	for _, it := range items {
		dto := toPromptRecipeDTO(it, q.Get("locale"))
		fields := []string{dto.Title, dto.Summary, dto.TemplateBody, dto.NegativeConstraints, dto.ModelHint, dto.Category}
		for _, v := range dto.Variables {
			fields = append(fields, v.Label, v.Default, v.Description)
			fields = append(fields, v.Options...)
		}
		fields = append(fields, dto.Tags...)
		if matchesText(q.Get("q"), fields) {
			dtos = append(dtos, dto)
		}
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
	WriteJSON(w, http.StatusCreated, toPromptRecipeDTO(rec, r.URL.Query().Get("locale")))
}

func (s *Server) handleGetPrompt(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if s.playbookSvc != nil {
		_ = s.playbookSvc.EnsureDefaults(r.Context())
	}
	rec, err := st.GetPromptRecipe(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toPromptRecipeDTO(rec, r.URL.Query().Get("locale")))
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
	if req.TemplateBody != nil && strings.TrimSpace(*req.TemplateBody) == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "prompt body required", nil)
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
	} else if req.TemplateBody != nil {
		old, err := st.GetPromptRecipe(r.Context(), r.PathValue("id"))
		if err != nil {
			WriteError(w, err)
			return
		}
		if *req.TemplateBody != old.TemplateBody {
			vars := playbook.RefreshVariables(*req.TemplateBody, old.Variables)
			patch.Variables = &vars
		}
	}
	upd, err := st.UpdatePromptRecipe(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toPromptRecipeDTO(upd, r.URL.Query().Get("locale")))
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
	if action == "reset" || action == "restore" {
		if err := svc.ChangePrompt(r.Context(), id, action); err != nil {
			WriteError(w, err)
			return
		}
		r.SetPathValue("id", id)
		s.handleGetPrompt(w, r)
		return
	}
	if !hasColon || action != "render" {
		writeErrorCode(w, domain.ErrInvalidArgument, "expected /api/v1/playbook/prompts/{id}:render", nil)
		return
	}
	var req apitypes.RenderPromptRecipeRequest
	_ = decodeJSONBody(r, &req)
	res, err := svc.RenderLocalized(r.Context(), id, req.Values, r.URL.Query().Get("locale"))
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
	q := r.URL.Query()
	items, err := st.ListTasteRules(r.Context(), q.Get("scope"), q.Get("enabled_only") == "1", true)
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.TasteRuleDTO, 0, len(items))
	for _, it := range items {
		dto := toTasteRuleDTO(it, q.Get("locale"))
		fields := []string{dto.Title, dto.RuleText, dto.Rationale}
		if matchesText(q.Get("q"), fields) {
			dtos = append(dtos, dto)
		}
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handleGetTasteRule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	rule, err := st.GetTasteRule(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toTasteRuleDTO(rule, r.URL.Query().Get("locale")))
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
	WriteJSON(w, http.StatusCreated, toTasteRuleDTO(rule, r.URL.Query().Get("locale")))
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
	WriteJSON(w, http.StatusOK, toTasteRuleDTO(upd, r.URL.Query().Get("locale")))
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
	md, err := svc.LocalizedTasteMD(r.Context(), r.URL.Query().Get("scope"), true, r.URL.Query().Get("locale"))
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

func matchesText(query string, fields []string) bool {
	needle := strings.ToLower(strings.TrimSpace(query))
	if needle == "" {
		return true
	}
	for _, field := range fields {
		if strings.Contains(strings.ToLower(field), needle) {
			return true
		}
	}
	return false
}

// --- DTO Mappers ---

func toPatternCardDTO(c domain.PatternCard, locale string) apitypes.PatternCardDTO {
	c, builtin, modified := playbook.PatternView(c, locale)
	return apitypes.PatternCardDTO{
		Builtin: builtin, Modified: modified,
		ID: c.ID, Slug: c.Slug, Title: c.Title, Summary: c.Summary,
		UserFlow: c.UserFlow, StatesMatrix: c.StatesMatrix, LayoutNotesMD: c.LayoutNotesMD,
		Acceptance: c.Acceptance, SnippetHTMLBlobSHA256: c.SnippetHTMLBlobSHA256,
		SnippetHTML: c.SnippetHTML, SourceAssetIDs: c.SourceAssetIDs, SourceScreenID: c.SourceScreenID,
		Tags: c.Tags, Rating: c.Rating, UseCount: c.UseCount, Visibility: string(c.Visibility),
		CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt,
	}
}

func toPromptRecipeDTO(r domain.PromptRecipe, locale string) apitypes.PromptRecipeDTO {
	r, builtin, modified := playbook.PromptView(r, locale)
	vars := make([]apitypes.PromptVariableDTO, 0, len(r.Variables))
	for _, v := range r.Variables {
		vars = append(vars, apitypes.PromptVariableDTO{
			Name: v.Name, Label: v.Label, Default: v.Default, Options: v.Options, Description: v.Description,
		})
	}
	return apitypes.PromptRecipeDTO{
		Builtin: builtin, Modified: modified,
		ID: r.ID, Slug: r.Slug, Title: r.Title, Summary: r.Summary, Category: string(r.Category),
		TemplateBody: r.TemplateBody, Variables: vars, NegativeConstraints: r.NegativeConstraints,
		TargetSurface: r.TargetSurface, ModelHint: r.ModelHint, ProofAssetID: r.ProofAssetID,
		ProofScreenID: r.ProofScreenID, SourceKind: string(r.SourceKind), Tags: r.Tags,
		Rating: r.Rating, UseCount: r.UseCount, Visibility: string(r.Visibility),
		LastUsedAt: r.LastUsedAt, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func toTasteRuleDTO(r domain.TasteRule, locale string) apitypes.TasteRuleDTO {
	r, builtin, modified := playbook.TasteView(r, locale)
	return apitypes.TasteRuleDTO{
		Builtin: builtin, Modified: modified,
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
