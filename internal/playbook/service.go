package playbook

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"sort"
	"strings"
	"sync"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

type Config struct {
	Store      *store.Store
	CAS        *cas.Store
	Index      *index.Engine
	Creds      *agent.Credentials
	Hub        kernel.EventHub
	HTTPClient *http.Client
}

type Service struct {
	store      *store.Store
	cas        *cas.Store
	index      *index.Engine
	creds      *agent.Credentials
	hub        kernel.EventHub
	httpClient *http.Client
	seedMu     sync.Mutex
	seeded     bool
}

func NewService(cfg Config) *Service {
	return &Service{
		store: cfg.Store, cas: cfg.CAS, index: cfg.Index,
		creds: cfg.Creds, hub: cfg.Hub, httpClient: cfg.HTTPClient,
	}
}

// EnsureDefaults idempotently seeds canonical bilingual tag aliases and starter playbook primitives.
func (s *Service) EnsureDefaults(ctx context.Context) error {
	if s == nil || s.store == nil || s.store.ReadOnly() {
		return nil
	}
	s.seedMu.Lock()
	defer s.seedMu.Unlock()
	if s.seeded {
		return nil
	}
	if aliases, err := s.store.ListTagAliases(ctx); err == nil && len(aliases) == 0 {
		for _, a := range BuiltinTagAliases() {
			_, _ = s.store.UpsertTagAlias(ctx, a)
		}
	}
	if prms, err := s.store.ListPromptRecipes(ctx, store.PlaybookFilter{IncludePrivate: true}); err == nil && len(prms) == 0 {
		for _, r := range BuiltinPromptRecipes() {
			_, _ = s.store.CreatePromptRecipe(ctx, r)
		}
	}
	if pats, err := s.store.ListPatternCards(ctx, store.PlaybookFilter{IncludePrivate: true}); err == nil && len(pats) == 0 {
		for _, c := range BuiltinPatternCards() {
			_, _ = s.store.CreatePatternCard(ctx, c)
		}
	}
	if rules, err := s.store.ListTasteRules(ctx, "", false, true); err == nil && len(rules) == 0 {
		for _, tr := range BuiltinTasteRules() {
			_, _ = s.store.CreateTasteRule(ctx, tr)
		}
	}
	s.seeded = true
	return nil
}

func (s *Service) SaveSnippetHTML(html string) (string, error) {
	if strings.TrimSpace(html) == "" || s.cas == nil {
		return "", nil
	}
	info, err := s.cas.PutMedia(strings.NewReader(html), "snippet.html")
	if err != nil {
		return "", err
	}
	return info.SHA256, nil
}

func (s *Service) ReadSnippetHTML(sha string) string {
	if s.cas == nil || strings.TrimSpace(sha) == "" {
		return ""
	}
	p, err := s.cas.ObjectPath(sha)
	if err != nil {
		return ""
	}
	raw, err := os.ReadFile(p)
	if err != nil {
		return ""
	}
	return string(raw)
}

func (s *Service) CreatePatternCard(ctx context.Context, req apitypes.CreatePatternCardRequest) (domain.PatternCard, error) {
	_ = s.EnsureDefaults(ctx)
	sha, err := s.SaveSnippetHTML(req.SnippetHTML)
	if err != nil {
		return domain.PatternCard{}, err
	}
	tags := NormalizeTags(ctx, s.store, req.Tags)
	card, err := s.store.CreatePatternCard(ctx, domain.PatternCard{
		Slug:                  req.Slug,
		Title:                 req.Title,
		Summary:               req.Summary,
		UserFlow:              req.UserFlow,
		StatesMatrix:          req.StatesMatrix,
		LayoutNotesMD:         req.LayoutNotesMD,
		Acceptance:            req.Acceptance,
		SnippetHTMLBlobSHA256: sha,
		SourceAssetIDs:        req.SourceAssetIDs,
		SourceScreenID:        req.SourceScreenID,
		Tags:                  tags,
		Rating:                req.Rating,
		Visibility:            domain.PlaybookVisibility(req.Visibility),
	})
	if err == nil {
		card.SnippetHTML = req.SnippetHTML
		s.publish(ctx, map[string]any{"op": "pattern_created", "id": card.ID})
	}
	return card, err
}

func (s *Service) CreatePromptRecipe(ctx context.Context, req apitypes.CreatePromptRecipeRequest) (domain.PromptRecipe, error) {
	_ = s.EnsureDefaults(ctx)
	vars := make([]domain.PromptVariable, 0, len(req.Variables))
	for _, v := range req.Variables {
		vars = append(vars, domain.PromptVariable{
			Name: v.Name, Label: v.Label, Default: v.Default, Options: v.Options, Description: v.Description,
		})
	}
	if len(vars) == 0 {
		vars = ExtractTemplateVariables(req.TemplateBody)
	}
	tags := NormalizeTags(ctx, s.store, req.Tags)
	rec, err := s.store.CreatePromptRecipe(ctx, domain.PromptRecipe{
		Slug:                req.Slug,
		Title:               req.Title,
		Summary:             req.Summary,
		Category:            domain.PromptCategory(req.Category),
		TemplateBody:        req.TemplateBody,
		Variables:           vars,
		NegativeConstraints: req.NegativeConstraints,
		TargetSurface:       req.TargetSurface,
		ModelHint:           req.ModelHint,
		ProofAssetID:        req.ProofAssetID,
		ProofScreenID:       req.ProofScreenID,
		SourceKind:          domain.PromptSourceKind(req.SourceKind),
		Tags:                tags,
		Rating:              req.Rating,
		Visibility:          domain.PlaybookVisibility(req.Visibility),
	})
	if err == nil {
		s.publish(ctx, map[string]any{"op": "prompt_created", "id": rec.ID})
	}
	return rec, err
}

func (s *Service) RenderPromptRecipe(ctx context.Context, id string, values map[string]string) (apitypes.RenderPromptRecipeResponse, error) {
	return s.RenderLocalized(ctx, id, values, "")
}

func (s *Service) RenderLocalized(ctx context.Context, id string, values map[string]string, locale string) (apitypes.RenderPromptRecipeResponse, error) {
	rec, err := s.store.GetPromptRecipe(ctx, id)
	if err != nil {
		return apitypes.RenderPromptRecipeResponse{}, err
	}
	rec, _, _ = PromptView(rec, locale)
	rendered, used := RenderPromptTemplate(rec, values)
	cnt, err := s.store.IncrementPromptRecipeUse(ctx, rec.ID)
	if err != nil {
		return apitypes.RenderPromptRecipeResponse{}, err
	}
	return apitypes.RenderPromptRecipeResponse{
		RecipeID: rec.ID,
		Rendered: rendered,
		UsedVars: used,
		UseCount: cnt,
	}, nil
}

// CompileTasteMD exports enabled Taste Memory rules as a readable TASTE.md document.
func (s *Service) CompileTasteMD(ctx context.Context, scope string, includePrivate bool) (string, error) {
	return s.LocalizedTasteMD(ctx, scope, includePrivate, "")
}

func (s *Service) LocalizedTasteMD(ctx context.Context, scope string, includePrivate bool, locale string) (string, error) {
	_ = s.EnsureDefaults(ctx)
	rules, err := s.store.ListTasteRules(ctx, scope, true, includePrivate)
	if err != nil {
		return "", err
	}
	text := func(en, zh string) string {
		if isChinese(locale) {
			return zh
		}
		return en
	}
	var b strings.Builder
	b.WriteString(text("# TASTE.md — Designer Craft & Aesthetic Memory\n\n", "# TASTE.md — 设计偏好与规范\n\n"))
	if len(rules) == 0 {
		b.WriteString(text("_No active taste rules matching this scope._\n", "_这个范围内没有启用的守则。_\n"))
		return b.String(), nil
	}
	for _, section := range []struct {
		kind  domain.TasteRuleKind
		title string
	}{
		{domain.TastePrefer, text("## Preferences (Prefer)", "## 偏好")},
		{domain.TasteAvoid, text("## Anti-Patterns (Avoid)", "## 避免")},
		{domain.TasteCraft, text("## Craft Standards (Craft)", "## 制作规范")},
	} {
		var group []domain.TasteRule
		for _, r := range rules {
			r, _, _ = TasteView(r, locale)
			if r.Kind == section.kind {
				group = append(group, r)
			}
		}
		if len(group) == 0 {
			continue
		}
		b.WriteString(section.title + "\n\n")
		for _, r := range group {
			b.WriteString(fmt.Sprintf("- **%s** (`%s`): %s", r.Title, r.Scope, r.RuleText))
			if r.Rationale != "" {
				b.WriteString(" — _" + r.Rationale + "_")
			}
			b.WriteByte('\n')
		}
		b.WriteByte('\n')
	}
	return b.String(), nil
}

// Distill inspects Vault assets or a Prototype/Screen (plus resolved annotations) and creates Approve-Before-Apply DistillInbox proposals.
func (s *Service) Distill(ctx context.Context, req apitypes.DistillRequest) ([]domain.DistillInboxItem, error) {
	_ = s.EnsureDefaults(ctx)
	isZH := strings.HasPrefix(strings.ToLower(req.Locale), "zh")
	trigger := strings.TrimSpace(req.TriggerSource)
	if trigger == "" {
		trigger = "manual"
	}

	assets := s.gatherAssets(ctx, req.AssetIDs, req.Query)
	var proto *domain.Prototype
	var anns []domain.PrototypeAnnotation
	if strings.TrimSpace(req.PrototypeID) != "" {
		if p, err := s.store.GetPrototype(ctx, req.PrototypeID); err == nil {
			proto = &p
			anns, _ = s.store.ListPrototypeAnnotations(ctx, p.ID, req.ScreenID)
		}
	}

	wantKind := map[string]bool{}
	for _, k := range req.Kinds {
		wantKind[strings.TrimSpace(k)] = true
	}
	allKinds := len(wantKind) == 0

	var created []domain.DistillInboxItem

	// 1. Pattern/Feature Card proposal
	if allKinds || wantKind["pattern_card"] {
		title := "Extracted UX Feature Pattern"
		summary := "Structured user flow, edge states, and acceptance criteria distilled from selected context."
		if isZH {
			title = "提炼的交互功能模式卡"
			summary = "从所选参考素材与原型中提炼的用户路径、五态规范与验收清单。"
		}
		var refs []string
		var rawTags []string
		if proto != nil {
			title = proto.Title + " · Pattern"
			summary = firstNonEmpty(proto.Summary, summary)
			refs = append(refs, "weft://prototype/"+proto.ID)
			rawTags = append(rawTags, proto.Tags...)
		}
		for _, a := range assets {
			refs = append(refs, "weft://asset/"+a.ID)
			for _, tg := range a.Tags {
				rawTags = append(rawTags, tg.Key())
			}
			if proto == nil && len(assets) == 1 {
				title = a.Title + " · Pattern"
				summary = firstNonEmpty(a.Summary, a.Excerpt, summary)
			}
		}
		normTags := NormalizeTags(ctx, s.store, rawTags)
		if len(normTags) == 0 {
			normTags = []string{"feature:workflow", "pattern:curated"}
		}
		item, err := s.store.CreateDistillInboxItem(ctx, domain.DistillInboxItem{
			ProposalKind:  domain.DistillPatternCard,
			TriggerSource: trigger,
			Title:         title,
			Summary:       summary,
			SourceRefs:    refs,
			Payload: map[string]any{
				"title":   title,
				"summary": summary,
				"user_flow": []string{
					"Entry & context framing",
					"Primary interaction with immediate visual feedback",
					"Completion state with clear next step",
				},
				"states_matrix": map[string]string{
					"default": "Balanced hierarchy bound to DESIGN.md tokens",
					"loading": "Non-shifting skeleton matching final card geometry",
					"empty":   "Actionable starter prompt with single primary CTA",
					"error":   "Inline recoverable explanation preserving draft input",
				},
				"acceptance":       []string{"WCAG AA contrast >= 4.5:1", "Responsive across desktop & 390px mobile"},
				"source_asset_ids": req.AssetIDs,
				"source_screen_id": req.ScreenID,
				"tags":             normTags,
			},
		})
		if err == nil {
			created = append(created, item)
		}
	}

	// 2. Taste Rule proposal distilled from prototype review annotations
	if (allKinds || wantKind["taste_rule"]) && len(anns) > 0 {
		bodies := make([]string, 0, len(anns))
		for _, a := range anns {
			bodies = append(bodies, a.Body)
		}
		title := "Review Critique Craft Rule"
		if isZH {
			title = "从评审批注提炼的品味守则"
		}
		item, err := s.store.CreateDistillInboxItem(ctx, domain.DistillInboxItem{
			ProposalKind:  domain.DistillTasteRule,
			TriggerSource: "annotation_cluster",
			Title:         title,
			Summary:       fmt.Sprintf("Distilled from %d pinned prototype review annotations.", len(anns)),
			SourceRefs:    []string{"weft://prototype/" + req.PrototypeID},
			Payload: map[string]any{
				"kind":         string(domain.TasteCraft),
				"scope":        "global",
				"title":        title,
				"rule_text":    strings.Join(bodies, "; "),
				"rationale":    "Captured directly from hands-on prototype critique iterations.",
				"private_only": true,
			},
		})
		if err == nil {
			created = append(created, item)
		}
	}

	// 3. Prompt Recipe proposal
	if allKinds || wantKind["prompt_recipe"] {
		var proofAsset, proofScreen string
		if len(assets) > 0 {
			proofAsset = assets[0].ID
		}
		if req.ScreenID != "" {
			proofScreen = req.ScreenID
		}
		revItem, err := s.buildReversePromptProposal(ctx, assets, proto, proofAsset, proofScreen, isZH)
		if err == nil {
			if saved, sErr := s.store.CreateDistillInboxItem(ctx, revItem); sErr == nil {
				created = append(created, saved)
			}
		}
	}

	if len(created) > 0 {
		s.publish(ctx, map[string]any{"op": "distill_proposed", "count": len(created)})
	}
	return created, nil
}

// ReversePrompt inspects a Vault asset or Prototype screen and produces a parameterized PromptRecipe (inbox or direct).
func (s *Service) ReversePrompt(ctx context.Context, req apitypes.ReversePromptRequest) (any, error) {
	_ = s.EnsureDefaults(ctx)
	isZH := strings.HasPrefix(strings.ToLower(req.Locale), "zh")
	var assets []domain.Asset
	if strings.TrimSpace(req.AssetID) != "" {
		assets = s.gatherAssets(ctx, []string{req.AssetID}, "")
	}
	var proto *domain.Prototype
	if strings.TrimSpace(req.PrototypeID) != "" {
		if p, err := s.store.GetPrototype(ctx, req.PrototypeID); err == nil {
			proto = &p
		}
	}
	proposal, err := s.buildReversePromptProposal(ctx, assets, proto, req.AssetID, req.ScreenID, isZH)
	if err != nil {
		return nil, err
	}
	if req.CommitDirect {
		savedInbox, err := s.store.CreateDistillInboxItem(ctx, proposal)
		if err != nil {
			return nil, err
		}
		return s.ApproveInboxItem(ctx, savedInbox.ID)
	}
	item, err := s.store.CreateDistillInboxItem(ctx, proposal)
	if err == nil {
		s.publish(ctx, map[string]any{"op": "reverse_prompt_proposed", "id": item.ID})
	}
	return item, err
}

func (s *Service) buildReversePromptProposal(ctx context.Context, assets []domain.Asset, proto *domain.Prototype, proofAsset, proofScreen string, isZH bool) (domain.DistillInboxItem, error) {
	var palettes []string
	var rawTags []string
	subject := "Product Interface"
	if proto != nil {
		subject = proto.Title
		rawTags = append(rawTags, proto.Tags...)
	}
	for _, a := range assets {
		if proto == nil {
			subject = a.Title
		}
		for _, tg := range a.Tags {
			rawTags = append(rawTags, tg.Key())
		}
		if a.Blob != nil {
			palettes = append(palettes, a.Blob.Palette...)
		}
	}
	paletteHint := "warm neutral paper palette with crisp hairline borders"
	if len(palettes) > 0 {
		capLen := len(palettes)
		if capLen > 4 {
			capLen = 4
		}
		paletteHint = "palette anchored around " + strings.Join(palettes[:capLen], ", ")
	}
	tags := NormalizeTags(ctx, s.store, rawTags)
	if len(tags) == 0 {
		tags = []string{"style:editorial", "platform:desktop"}
	}

	tmpl := fmt.Sprintf("Design a {{artifact_type:interactive prototype|landing page|pitch deck}} for {{product_name:%s}} targeting {{persona:designers & builders}}. Preserve a %s, clear typographic hierarchy, generous whitespace, and realistic business data.", subject, paletteHint)
	title := subject + " · Reverse Prompt"
	if isZH {
		tmpl = fmt.Sprintf("为 {{product_name:%s}} 设计面向 {{persona:产品经理与设计师}} 的 {{artifact_type:交互原型|落地页|演示文稿}}。视觉遵循 %s，保持清晰排版层级、克制留白与真实业务文案。", subject, paletteHint)
		title = subject + " · 反推提示词配方"
	}

	return domain.DistillInboxItem{
		ProposalKind:  domain.DistillPromptRecipe,
		TriggerSource: "reverse_prompt",
		Title:         title,
		Summary:       fmt.Sprintf("Parameterized prompt recipe with visual proof (%s).", paletteHint),
		SourceRefs:    compactNonEmpty("weft://asset/"+proofAsset, "weft://screen/"+proofScreen),
		Payload: map[string]any{
			"title":                title,
			"summary":              "Reverse-engineered visual & structural prompt recipe.",
			"category":             string(domain.PromptCatReverse),
			"template_body":        tmpl,
			"negative_constraints": "Avoid generic AI purple glow, Lorem Ipsum placeholders, and crowded borders.",
			"target_surface":       "prototype",
			"proof_asset_id":       proofAsset,
			"proof_screen_id":      proofScreen,
			"source_kind":          string(domain.PromptSourceReversePrompt),
			"tags":                 tags,
		},
	}, nil
}

// ApproveInboxItem commits a pending DistillInbox proposal into the durable Playbook store.
func (s *Service) ApproveInboxItem(ctx context.Context, id string) (map[string]any, error) {
	item, err := s.store.GetDistillInboxItem(ctx, id)
	if err != nil {
		return nil, err
	}
	if item.Status == domain.DistillApproved {
		return map[string]any{"inbox": item, "committed_id": item.CommittedRefID}, nil
	}
	raw, _ := json.Marshal(item.Payload)
	var committedID string
	var createdEntity any

	switch item.ProposalKind {
	case domain.DistillPatternCard:
		var req apitypes.CreatePatternCardRequest
		_ = json.Unmarshal(raw, &req)
		if req.Title == "" {
			req.Title = item.Title
		}
		card, err := s.CreatePatternCard(ctx, req)
		if err != nil {
			return nil, err
		}
		committedID, createdEntity = card.ID, card
	case domain.DistillPromptRecipe:
		var req apitypes.CreatePromptRecipeRequest
		_ = json.Unmarshal(raw, &req)
		if req.Title == "" {
			req.Title = item.Title
		}
		rec, err := s.CreatePromptRecipe(ctx, req)
		if err != nil {
			return nil, err
		}
		committedID, createdEntity = rec.ID, rec
	case domain.DistillTasteRule:
		var req apitypes.CreateTasteRuleRequest
		_ = json.Unmarshal(raw, &req)
		if req.Title == "" {
			req.Title = item.Title
		}
		priv := true
		if req.PrivateOnly != nil {
			priv = *req.PrivateOnly
		}
		en := true
		if req.Enabled != nil {
			en = *req.Enabled
		}
		rule, err := s.store.CreateTasteRule(ctx, domain.TasteRule{
			Kind: domain.TasteRuleKind(req.Kind), Scope: firstNonEmpty(req.Scope, "global"),
			Title: req.Title, RuleText: firstNonEmpty(req.RuleText, item.Summary),
			Rationale: req.Rationale, EvidenceRefs: item.SourceRefs,
			Enabled: en, PrivateOnly: priv,
		})
		if err != nil {
			return nil, err
		}
		committedID, createdEntity = rule.ID, rule
	case domain.DistillTagNormalize:
		var req apitypes.UpsertTagAliasRequest
		_ = json.Unmarshal(raw, &req)
		alias, err := s.store.UpsertTagAlias(ctx, domain.TagAlias{
			AliasKey: req.AliasKey, CanonicalKey: req.CanonicalKey, Locale: req.Locale,
		})
		if err != nil {
			return nil, err
		}
		committedID, createdEntity = alias.AliasKey, alias
	default:
		return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported proposal kind")
	}

	upd, err := s.store.UpdateDistillInboxStatus(ctx, item.ID, domain.DistillApproved, committedID)
	if err != nil {
		return nil, err
	}
	s.publish(ctx, map[string]any{"op": "inbox_approved", "id": upd.ID, "committed_id": committedID})
	return map[string]any{"inbox": upd, "committed_id": committedID, "entity": createdEntity}, nil
}

// SynthesizePlaybook summarizes accumulated Vault assets & pattern cards for a tag/topic/query into a structured Playbook brief.
func (s *Service) SynthesizePlaybook(ctx context.Context, req apitypes.SynthesizePlaybookRequest) (apitypes.SynthesizePlaybookResponse, error) {
	_ = s.EnsureDefaults(ctx)
	isZH := strings.HasPrefix(strings.ToLower(req.Locale), "zh")
	q := strings.TrimSpace(req.Query)
	if q == "" && strings.TrimSpace(req.Tag) != "" {
		q = "tag:" + s.store.ResolveTagAlias(ctx, req.Tag)
	}
	assets := s.gatherAssets(ctx, req.AssetIDs, q)
	patterns, _ := s.store.ListPatternCards(ctx, store.PlaybookFilter{Tag: req.Tag, Query: req.Query, IncludePrivate: true})

	title := strings.TrimSpace(req.Title)
	if title == "" {
		scopeLabel := firstNonEmpty(req.Tag, req.Query, "Workspace")
		if isZH {
			title = fmt.Sprintf("%s · 设计知识沉淀综述", scopeLabel)
		} else {
			title = fmt.Sprintf("%s · Design Playbook Synthesis", scopeLabel)
		}
	}

	// Tally top tags & dominant swatches across gathered assets.
	tagFreq := map[string]int{}
	swatchFreq := map[string]int{}
	var assetIDs []string
	for _, a := range assets {
		assetIDs = append(assetIDs, a.ID)
		for _, tg := range a.Tags {
			tagFreq[s.store.ResolveTagAlias(ctx, tg.Key())]++
		}
		if a.Blob != nil {
			for _, sw := range a.Blob.Palette {
				swatchFreq[strings.ToUpper(sw)]++
			}
		}
	}

	var md strings.Builder
	md.WriteString("# " + title + "\n\n")
	if isZH {
		md.WriteString(fmt.Sprintf("> 聚合分析 **%d 项素材** 与 **%d 张功能/模式卡**，用于沉淀长期设计决策与复用规范。\n\n", len(assets), len(patterns)))
	} else {
		md.WriteString(fmt.Sprintf("> Synthesized from **%d Vault assets** and **%d distilled Pattern Cards**.\n\n", len(assets), len(patterns)))
	}
	md.WriteString("```weft-ui\n")
	metricsJSON, _ := json.Marshal(map[string]any{
		"kind": "metrics", "title": title,
		"items": []map[string]string{
			{"label": "Assets Analyzed", "value": fmt.Sprintf("%d", len(assets))},
			{"label": "Pattern Cards", "value": fmt.Sprintf("%d", len(patterns))},
			{"label": "Unique Tags", "value": fmt.Sprintf("%d", len(tagFreq))},
			{"label": "Color Swatches", "value": fmt.Sprintf("%d", len(swatchFreq))},
		},
	})
	md.Write(metricsJSON)
	md.WriteString("\n```\n\n")

	if len(patterns) > 0 {
		md.WriteString("## Distilled Feature & Interaction Patterns\n\n")
		for _, p := range patterns {
			md.WriteString(fmt.Sprintf("### %s\n%s\n", p.Title, p.Summary))
			for _, step := range p.UserFlow {
				md.WriteString("- " + step + "\n")
			}
			md.WriteByte('\n')
		}
	}
	if len(assets) > 0 {
		md.WriteString("## Grounded Reference Evidence\n\n")
		for _, a := range assets {
			md.WriteString(fmt.Sprintf("- %s — %s\n", domain.FormatAssetRef(a.Title, a.ID), firstNonEmpty(a.Summary, a.Excerpt, string(a.Stage))))
		}
		md.WriteByte('\n')
	}
	if len(tagFreq) > 0 {
		type kv struct {
			k string
			v int
		}
		var list []kv
		for k, v := range tagFreq {
			list = append(list, kv{k, v})
		}
		sort.Slice(list, func(i, j int) bool { return list[i].v > list[j].v })
		md.WriteString("## Dominant Taxonomy Signals\n\n")
		for i := 0; i < len(list) && i < 8; i++ {
			md.WriteString(fmt.Sprintf("- `%s` (%d)\n", list[i].k, list[i].v))
		}
		md.WriteByte('\n')
	}

	var projID string
	if req.SaveAsBuild && !s.store.ReadOnly() {
		proj, err := s.store.CreateProject(ctx, domain.CreatorProject{
			Title:       title,
			Summary:     fmt.Sprintf("Synthesized design playbook (%d assets, %d patterns).", len(assets), len(patterns)),
			Stage:       domain.ProjectBuilding,
			MarkdownDoc: md.String(),
		}, assetIDs)
		if err == nil {
			projID = proj.ID
			if s.index != nil {
				s.index.SyncProjects(ctx, s.store)
			}
		}
	}

	return apitypes.SynthesizePlaybookResponse{
		Title:        title,
		Markdown:     md.String(),
		AssetCount:   len(assets),
		PatternCount: len(patterns),
		ProjectID:    projID,
	}, nil
}

func (s *Service) gatherAssets(ctx context.Context, ids []string, query string) []domain.Asset {
	out := make([]domain.Asset, 0)
	seen := map[string]bool{}
	for _, id := range ids {
		if id == "" || seen[id] {
			continue
		}
		if s.index != nil {
			if a, ok := s.index.GetAsset(id); ok {
				seen[id] = true
				out = append(out, a)
				continue
			}
		}
		if a, err := s.store.GetAsset(ctx, id); err == nil {
			seen[id] = true
			out = append(out, a)
		}
	}
	if len(out) == 0 && strings.TrimSpace(query) != "" && s.index != nil {
		res := s.index.Search(index.SearchRequest{Query: query, Limit: 24, IncludeUserPrivate: true})
		out = append(out, res.Items...)
	}
	return out
}

func (s *Service) publish(ctx context.Context, payload any) {
	if s.hub != nil {
		_, _ = s.hub.Publish(ctx, domain.EventPlaybookUpdated, payload)
	}
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}

func compactNonEmpty(vals ...string) []string {
	out := make([]string, 0, len(vals))
	for _, v := range vals {
		if !strings.HasSuffix(v, "/") && strings.TrimSpace(v) != "" {
			out = append(out, v)
		}
	}
	return out
}
