package prototype

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"

	"github.com/yeisme/weft/internal/acp"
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
	ACP        *acp.Manager
	Creds      *agent.Credentials
	Hub        kernel.EventHub
	HTTPClient *http.Client
}

type screenObsEntry struct {
	Revision       int64
	HTMLBlobSHA256 string
	Obs            domain.ScreenObservation
}

type Service struct {
	store        *store.Store
	cas          *cas.Store
	index        *index.Engine
	acpMgr       *acp.Manager
	creds        *agent.Credentials
	hub          kernel.EventHub
	httpClient   *http.Client
	seedMu       sync.Mutex
	seeded       bool
	obsMu        sync.RWMutex
	observations map[string]screenObsEntry
}

func NewService(cfg Config) *Service {
	return &Service{
		store: cfg.Store, cas: cfg.CAS, index: cfg.Index,
		acpMgr: cfg.ACP, creds: cfg.Creds, hub: cfg.Hub, httpClient: cfg.HTTPClient,
		observations: map[string]screenObsEntry{},
	}
}

// EnsureDefaultDesignSystems idempotently seeds Weft's 5 bundled design systems when the table is empty.
func (s *Service) EnsureDefaultDesignSystems(ctx context.Context) error {
	if s == nil || s.store == nil || s.store.ReadOnly() {
		return nil
	}
	s.seedMu.Lock()
	defer s.seedMu.Unlock()
	if s.seeded {
		return nil
	}
	existing, err := s.store.ListDesignSystems(ctx)
	if err != nil {
		return err
	}
	if len(existing) == 0 {
		for _, ds := range BuiltinDesignSystems() {
			_, _ = s.store.CreateDesignSystem(ctx, ds)
		}
	}
	s.seeded = true
	return nil
}

func (s *Service) SaveHTMLBlob(html string) (string, error) {
	if s.cas == nil {
		return "", domain.NewError(domain.ErrDaemonRequired, "CAS unavailable")
	}
	if strings.TrimSpace(html) == "" {
		html = "<!doctype html><html><body></body></html>"
	}
	info, err := s.cas.PutMedia(strings.NewReader(html), "screen.html")
	if err != nil {
		return "", err
	}
	return info.SHA256, nil
}

func (s *Service) ReadHTMLBlob(sha string) string {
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

func (s *Service) HydratePrototypeHTML(p *domain.Prototype) {
	if p == nil {
		return
	}
	for i := range p.Screens {
		if p.Screens[i].HTML == "" && p.Screens[i].HTMLBlobSHA256 != "" {
			p.Screens[i].HTML = s.ReadHTMLBlob(p.Screens[i].HTMLBlobSHA256)
		}
	}
}

func (s *Service) ExtractDesignSystem(ctx context.Context, req apitypes.ExtractDesignSystemRequest) (domain.DesignSystem, error) {
	if err := s.EnsureDefaultDesignSystems(ctx); err != nil {
		return domain.DesignSystem{}, err
	}
	// Path A: Import from DESIGN.md markdown directly.
	if md := strings.TrimSpace(req.DesignMD); md != "" {
		name, summary, tokens := ParseDesignMD(md)
		if strings.TrimSpace(req.Name) != "" {
			name = strings.TrimSpace(req.Name)
		}
		ds, err := s.store.CreateDesignSystem(ctx, domain.DesignSystem{
			Name:       name,
			Category:   "imported",
			Summary:    summary,
			SourceKind: domain.DesignSourceImport,
			DesignMD:   md,
			TokensCSS:  CompileTokensCSS(tokens),
			Tokens:     tokens,
		})
		if err == nil {
			s.publish(ctx, domain.EventDesignSystemUpdated, map[string]any{"op": "created", "id": ds.ID})
		}
		return ds, err
	}

	// Path B: Extract offline from Vault asset palettes (selected IDs or SOOTY query).
	var assets []domain.Asset
	for _, id := range req.AssetIDs {
		if s.index != nil {
			if a, ok := s.index.GetAsset(id); ok {
				assets = append(assets, a)
				continue
			}
		}
		if a, err := s.store.GetAsset(ctx, id); err == nil {
			assets = append(assets, a)
		}
	}
	if len(assets) == 0 && strings.TrimSpace(req.Query) != "" && s.index != nil {
		res := s.index.Search(index.SearchRequest{Query: req.Query, Limit: 12, IncludeUserPrivate: true})
		assets = res.Items
	}
	dsModel := ExtractFromAssets(req.Name, assets, req.Locale)
	created, err := s.store.CreateDesignSystem(ctx, dsModel)
	if err == nil {
		s.publish(ctx, domain.EventDesignSystemUpdated, map[string]any{"op": "extracted", "id": created.ID})
	}
	return created, err
}

// designSystemOf is what dresses a prototype, or nil when it is gone.
func (s *Service) designSystemOf(ctx context.Context, p domain.Prototype) *domain.DesignSystem {
	if p.DesignSystemID == "" {
		return nil
	}
	ds, err := s.store.GetDesignSystem(ctx, p.DesignSystemID)
	if err != nil {
		return nil
	}
	return &ds
}

func (s *Service) CreatePrototype(ctx context.Context, req apitypes.CreatePrototypeRequest) (domain.Prototype, error) {
	_ = s.EnsureDefaultDesignSystems(ctx)
	dsID := strings.TrimSpace(req.DesignSystemID)
	if dsID == "" {
		if systems, err := s.store.ListDesignSystems(ctx); err == nil && len(systems) > 0 {
			dsID = systems[0].ID
		}
	}
	kind := domain.ArtifactKind(strings.TrimSpace(req.ArtifactKind))
	if !kind.Valid() {
		kind = domain.ArtifactPrototype
	}
	dev := domain.DeviceType(strings.TrimSpace(req.DeviceType))
	if !dev.Valid() {
		dev = domain.DeviceDesktop
	}
	// The title, summary and brief are printed on the starter screens as headings and paragraphs, so
	// a fenced card pasted in with an agent reply must not reach them. The prompt itself is kept
	// whole in the revision log below.
	title := proseTitle(req.Title, req.Prompt)
	brief := stripFencedBlocks(req.Prompt)
	p, err := s.store.CreatePrototype(ctx, domain.Prototype{
		Title:            title,
		Summary:          stripFencedBlocks(req.Summary),
		ArtifactKind:     kind,
		DeviceType:       dev,
		DesignSystemID:   dsID,
		ProjectID:        req.ProjectID,
		TopicID:          req.TopicID,
		LinkedAssetIDs:   req.LinkedAssetIDs,
		LinkedPatternIDs: req.LinkedPatternIDs,
		AgentID:          firstNonEmpty(req.AgentID, "weft-byok"),
		Tags:             req.Tags,
	})
	if err != nil {
		return domain.Prototype{}, err
	}
	seed := req.SeedStarter == nil || *req.SeedStarter
	if seed {
		specs, rawEdges := BuildStarterScreens(p.Title, brief, p.ArtifactKind, p.DeviceType, req.Locale, s.designSystemOf(ctx, p))
		slugToID := map[string]string{}
		for i, sp := range specs {
			sha, err := s.SaveHTMLBlob(sp.HTML)
			if err != nil {
				return domain.Prototype{}, err
			}
			sc, err := s.store.CreatePrototypeScreen(ctx, domain.PrototypeScreen{
				PrototypeID:    p.ID,
				Title:          sp.Title,
				Slug:           sp.Slug,
				DeviceType:     sp.DeviceType,
				Position:       float64(i + 1),
				X:              float64(i * 440),
				Y:              0,
				W:              defaultWidthForDevice(sp.DeviceType),
				H:              defaultHeightForDevice(sp.DeviceType),
				HTMLBlobSHA256: sha,
				TweaksSchema:   ParseTweaksSchema(sp.HTML),
				States:         sp.States,
			})
			if err != nil {
				return domain.Prototype{}, err
			}
			_, _ = s.store.CreatePrototypeRevision(ctx, domain.PrototypeRevision{
				PrototypeID: p.ID, ScreenID: sc.ID, HTMLBlobSHA256: sha,
				Prompt: firstNonEmpty(req.Prompt, "Starter template"), AgentSlug: "weft-starter", DiffSummary: "Initial starter screen",
			})
			slugToID[sp.Slug] = sc.ID
		}
		if len(rawEdges) > 0 {
			edges := make([]domain.PrototypeFlowEdge, 0, len(rawEdges))
			for _, e := range rawEdges {
				if fromID, ok1 := slugToID[e.FromScreenID]; ok1 {
					if toID, ok2 := slugToID[e.ToScreenID]; ok2 {
						edges = append(edges, domain.PrototypeFlowEdge{
							ID: e.ID, FromScreenID: fromID, ToScreenID: toID, Trigger: e.Trigger, Label: e.Label,
						})
					}
				}
			}
			_, _ = s.store.UpdatePrototype(ctx, p.ID, store.PrototypePatch{Flow: &edges})
		}
	}
	full, err := s.store.GetPrototype(ctx, p.ID)
	if err != nil {
		return domain.Prototype{}, err
	}
	s.HydratePrototypeHTML(&full)
	s.publish(ctx, domain.EventPrototypeUpdated, map[string]any{"op": "created", "id": full.ID})
	return full, nil
}

func (s *Service) AddScreen(ctx context.Context, protoID string, req apitypes.CreatePrototypeScreenRequest) (domain.PrototypeScreen, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return domain.PrototypeScreen{}, err
	}
	dev := domain.DeviceType(strings.TrimSpace(req.DeviceType))
	if !dev.Valid() {
		dev = p.DeviceType
	}
	rawHTML := strings.TrimSpace(req.HTML)
	if rawHTML == "" {
		specs, _ := BuildStarterScreens(req.Title, req.Prompt, p.ArtifactKind, dev, pickLocale(hasCJK(p.Title+req.Title+req.Prompt), "zh-CN", "en"), s.designSystemOf(ctx, p))
		rawHTML = specs[0].HTML
	}
	sha, err := s.SaveHTMLBlob(rawHTML)
	if err != nil {
		return domain.PrototypeScreen{}, err
	}
	sc, err := s.store.CreatePrototypeScreen(ctx, domain.PrototypeScreen{
		PrototypeID:    p.ID,
		ParentScreenID: req.ParentScreenID,
		VariantKind:    domain.VariantKind(req.VariantKind),
		Title:          req.Title,
		Slug:           req.Slug,
		DeviceType:     dev,
		Position:       float64(len(p.Screens) + 1),
		X:              float64(len(p.Screens) * 440),
		Y:              0,
		W:              defaultWidthForDevice(dev),
		H:              defaultHeightForDevice(dev),
		HTMLBlobSHA256: sha,
		TweaksSchema:   ParseTweaksSchema(rawHTML),
		States:         []string{"default", "loading", "empty", "error"},
	})
	if err != nil {
		return domain.PrototypeScreen{}, err
	}
	_, _ = s.store.CreatePrototypeRevision(ctx, domain.PrototypeRevision{
		PrototypeID: p.ID, ScreenID: sc.ID, HTMLBlobSHA256: sha,
		Prompt: firstNonEmpty(req.Prompt, "Manual screen create"), AgentSlug: "creator", DiffSummary: "Created screen",
	})
	sc.HTML = rawHTML
	s.publish(ctx, domain.EventPrototypeUpdated, map[string]any{"op": "screen_created", "id": p.ID, "screen_id": sc.ID})
	return sc, nil
}

func (s *Service) UpdateScreenHTML(ctx context.Context, protoID, screenID, newHTML, prompt, agentSlug, diffSummary string) (domain.PrototypeScreen, domain.PrototypeRevision, error) {
	sha, err := s.SaveHTMLBlob(newHTML)
	if err != nil {
		return domain.PrototypeScreen{}, domain.PrototypeRevision{}, err
	}
	tweaks := ParseTweaksSchema(newHTML)
	sc, err := s.store.UpdatePrototypeScreen(ctx, screenID, store.PrototypeScreenPatch{
		HTMLBlobSHA256: &sha,
		TweaksSchema:   &tweaks,
	})
	if err != nil {
		return domain.PrototypeScreen{}, domain.PrototypeRevision{}, err
	}
	rev, err := s.store.CreatePrototypeRevision(ctx, domain.PrototypeRevision{
		PrototypeID: protoID, ScreenID: screenID, HTMLBlobSHA256: sha,
		Prompt: prompt, AgentSlug: agentSlug, DiffSummary: diffSummary,
	})
	sc.HTML = newHTML
	s.publish(ctx, domain.EventPrototypeUpdated, map[string]any{"op": "screen_updated", "id": protoID, "screen_id": screenID})
	return sc, rev, err
}

// GenerateScreens invokes configured LLM (with DESIGN.md + TASTE.md + PatternCards + Vault context) or deterministic starter.
func (s *Service) GenerateScreens(ctx context.Context, protoID string, req apitypes.GeneratePrototypeRequest) (domain.Prototype, string, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return domain.Prototype{}, "", err
	}
	sysPrompt, userPrompt := s.composeGenerationPrompt(ctx, p, req)
	mode := "offline_template"
	if llmHTML, ok := s.tryCompleteHTML(ctx, sysPrompt, userPrompt); ok {
		mode = "live_llm"
		title := firstNonEmpty(req.Prompt, "Generated Screen")
		if len([]rune(title)) > 36 {
			title = string([]rune(title)[:36])
		}
		if _, err := s.AddScreen(ctx, p.ID, apitypes.CreatePrototypeScreenRequest{
			Title: title, DeviceType: string(p.DeviceType), HTML: llmHTML, Prompt: req.Prompt,
		}); err != nil {
			return domain.Prototype{}, mode, err
		}
	} else {
		specs, _ := BuildStarterScreens(p.Title, req.Prompt, p.ArtifactKind, p.DeviceType, req.Locale, s.designSystemOf(ctx, p))
		count := req.ScreenCount
		if count <= 0 || count > len(specs) {
			count = 1
		}
		for i := 0; i < count; i++ {
			sp := specs[i]
			_, err := s.AddScreen(ctx, p.ID, apitypes.CreatePrototypeScreenRequest{
				Title: sp.Title, DeviceType: string(sp.DeviceType), HTML: sp.HTML, Prompt: req.Prompt,
			})
			if err != nil {
				return domain.Prototype{}, mode, err
			}
		}
	}
	full, err := s.store.GetPrototype(ctx, p.ID)
	if err != nil {
		return domain.Prototype{}, mode, err
	}
	s.HydratePrototypeHTML(&full)
	return full, mode, nil
}

// EditScreen applies direct HTML, surgical patches, or an LLM/offline prompt + optional queued element-pinned annotations.
func (s *Service) EditScreen(ctx context.Context, protoID, screenID string, req apitypes.EditPrototypeScreenRequest) (domain.PrototypeScreen, int64, string, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return domain.PrototypeScreen{}, 0, "", err
	}
	sc, err := s.store.GetPrototypeScreen(ctx, screenID)
	if err != nil {
		return domain.PrototypeScreen{}, 0, "", err
	}
	curHTML := s.ReadHTMLBlob(sc.HTMLBlobSHA256)
	var queued []domain.PrototypeAnnotation
	if req.ApplyQueuedPins {
		if allAnns, aErr := s.store.ListPrototypeAnnotations(ctx, p.ID, sc.ID); aErr == nil {
			for _, a := range allAnns {
				if a.Status == domain.AnnotationQueued {
					queued = append(queued, a)
				}
			}
		}
	}

	var newHTML, mode, diffSummary string
	switch {
	case len(req.Edits) > 0:
		patched, appliedCount, patchErr := ApplyScreenHTMLPatches(curHTML, req.Edits)
		if patchErr != nil {
			return domain.PrototypeScreen{}, 0, "surgical_patch", patchErr
		}
		newHTML = preserveTweaksDeclaration(curHTML, patched)
		mode = "surgical_patch"
		diffSummary = fmt.Sprintf("Applied %d surgical HTML patch(es)", appliedCount)
	case strings.TrimSpace(req.HTML) != "":
		newHTML = preserveTweaksDeclaration(curHTML, req.HTML)
		mode = "direct_html"
		diffSummary = firstNonEmpty(strings.TrimSpace(req.Prompt), "Direct HTML update")
	default:
		var editPrompt strings.Builder
		editPrompt.WriteString("Perform a surgical edit on this HTML screen while preserving all --ds-* tokens, data-weft-nav attributes, and the existing <!-- weft-tweaks: [...] --> declaration exactly. Never remove or rewrite that declaration.\n")
		if strings.TrimSpace(req.Prompt) != "" {
			editPrompt.WriteString("User instruction: " + req.Prompt + "\n")
		}
		if len(queued) > 0 {
			editPrompt.WriteString("Element-pinned review annotations to resolve:\n")
			for i, a := range queued {
				editPrompt.WriteString(fmt.Sprintf("%d. [%s] (%s): %s\n", i+1, a.Selector, a.ElementLabel, a.Body))
			}
		}
		editPrompt.WriteString("\nCurrent HTML:\n```html\n" + curHTML + "\n```")

		sysPrompt := "You are Weft Prototype Editor. Return ONLY the complete updated HTML document using var(--ds-*) tokens."
		newHTML, mode = curHTML, "offline_surgical"
		diffSummary = fmt.Sprintf("Resolved %d annotations", len(queued))
		if llmHTML, ok := s.tryCompleteHTML(ctx, sysPrompt, editPrompt.String()); ok {
			newHTML, mode = llmHTML, "live_llm"
			newHTML = preserveTweaksDeclaration(curHTML, newHTML)
			if strings.TrimSpace(req.Prompt) != "" {
				diffSummary = strings.TrimSpace(req.Prompt)
			}
		} else {
			newHTML, diffSummary = ApplyOfflineStructuralEdit(curHTML, req.Prompt, queued)
			newHTML = preserveTweaksDeclaration(curHTML, newHTML)
		}
	}
	if len(queued) > 0 && (mode == "surgical_patch" || mode == "direct_html") {
		diffSummary = fmt.Sprintf("%s; resolved %d annotations", diffSummary, len(queued))
	}
	agentSlug := firstNonEmpty(strings.TrimSpace(req.AgentID), mode)
	updSc, rev, err := s.UpdateScreenHTML(ctx, p.ID, sc.ID, newHTML, firstNonEmpty(req.Prompt, diffSummary), agentSlug, diffSummary)
	if err != nil {
		return domain.PrototypeScreen{}, 0, mode, err
	}
	var resolvedCnt int64
	if req.ApplyQueuedPins && len(queued) > 0 {
		resolvedCnt, _ = s.store.ResolveQueuedAnnotations(ctx, sc.ID, rev.ID)
	}
	return updSc, resolvedCnt, mode, nil
}

func preserveTweaksDeclaration(currentHTML, updatedHTML string) string {
	decl := tweaksCommentRe.FindString(currentHTML)
	if decl == "" || tweaksCommentRe.MatchString(updatedHTML) {
		return updatedHTML
	}
	return decl + "\n" + strings.TrimLeft(updatedHTML, "\n")
}

// GenerateVariants creates 1-4 Google Stitch-style design variant branches linked to parent screen.
func (s *Service) GenerateVariants(ctx context.Context, protoID, screenID string, req apitypes.GenerateVariantsRequest) ([]domain.PrototypeScreen, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return nil, err
	}
	parent, err := s.store.GetPrototypeScreen(ctx, screenID)
	if err != nil {
		return nil, err
	}
	parentHTML := s.ReadHTMLBlob(parent.HTMLBlobSHA256)
	count := req.Count
	if count <= 0 {
		count = 2
	}
	if count > 4 {
		count = 4
	}
	vKind := domain.VariantKind(strings.ToLower(strings.TrimSpace(req.CreativeRange)))
	if !vKind.Valid() || vKind == domain.VariantNone {
		vKind = domain.VariantExplore
	}

	// Deterministic visual variant CSS overlays when running offline.
	variantOverlays := []struct {
		label string
		css   string
	}{
		{"Tight Craft", `<style data-weft-variant="1">:root{--ds-radius-md:6px;--ds-radius-lg:10px}body{letter-spacing:-0.01em}</style>`},
		{"Editorial Airy", `<style data-weft-variant="2">:root{--ds-radius-md:16px;--ds-radius-lg:22px}.shell,.wrap{max-width:1120px;gap:26px}</style>`},
		{"High Contrast", `<style data-weft-variant="3">:root{--ds-line:var(--ds-ink-muted)}button,.btn{font-weight:700}</style>`},
		{"Compact Density", `<style data-weft-variant="4">:root{--ds-radius-md:4px;--ds-radius-lg:8px}.card,.tier{padding:12px}</style>`},
	}

	created := make([]domain.PrototypeScreen, 0, count)
	for i := 0; i < count; i++ {
		ov := variantOverlays[i%len(variantOverlays)]
		vHTML := parentHTML
		if llmHTML, ok := s.tryCompleteHTML(ctx,
			"You are Weft Variant Explorer. Produce an alternative HTML design variant preserving var(--ds-*) tokens.",
			fmt.Sprintf("Creative range: %s. Focus aspects: %s. Variant #%d (%s). Prompt: %s\n\nBase HTML:\n```html\n%s\n```",
				vKind, strings.Join(req.Aspects, ","), i+1, ov.label, req.Prompt, parentHTML),
		); ok {
			vHTML = llmHTML
		} else if strings.Contains(strings.ToLower(vHTML), "</head>") {
			vHTML = regexp.MustCompile(`(?i)</head>`).ReplaceAllString(vHTML, ov.css+"</head>")
		} else {
			vHTML = ov.css + vHTML
		}
		sc, err := s.AddScreen(ctx, p.ID, apitypes.CreatePrototypeScreenRequest{
			Title:          fmt.Sprintf("%s · %s %d", parent.Title, strings.ToUpper(string(vKind)), i+1),
			DeviceType:     string(parent.DeviceType),
			ParentScreenID: parent.ID,
			VariantKind:    string(vKind),
			HTML:           vHTML,
			Prompt:         firstNonEmpty(req.Prompt, ov.label),
		})
		if err != nil {
			return created, err
		}
		created = append(created, sc)
	}
	return created, nil
}

// PromoteVariant copies a variant screen's HTML onto its parent screen cleanly as a new revision.
func (s *Service) PromoteVariant(ctx context.Context, protoID, variantScreenID string) (domain.PrototypeScreen, error) {
	v, err := s.store.GetPrototypeScreen(ctx, variantScreenID)
	if err != nil {
		return domain.PrototypeScreen{}, err
	}
	if v.ParentScreenID == "" {
		return domain.PrototypeScreen{}, domain.NewError(domain.ErrInvalidArgument, "screen is not a variant branch")
	}
	vHTML := s.ReadHTMLBlob(v.HTMLBlobSHA256)
	upd, _, err := s.UpdateScreenHTML(ctx, protoID, v.ParentScreenID, vHTML, "Promoted variant "+v.Title, "creator", "Promoted variant "+v.ID)
	return upd, err
}

// CritiqueScreen runs deterministic zero-cost WCAG/a11y/security/link/layout checks merged with any live rendered telemetry.
func (s *Service) CritiqueScreen(ctx context.Context, protoID, screenID string) (domain.CritiqueReport, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return domain.CritiqueReport{}, err
	}
	sc, err := s.store.GetPrototypeScreen(ctx, screenID)
	if err != nil {
		return domain.CritiqueReport{}, err
	}
	rawHTML := s.ReadHTMLBlob(sc.HTMLBlobSHA256)
	var liveObs *domain.ScreenObservation
	if entry, ok := s.getObservationEntry(sc.ID); ok && entry.HTMLBlobSHA256 == sc.HTMLBlobSHA256 {
		obsCopy := entry.Obs
		liveObs = &obsCopy
	}
	rep := s.evaluateScreenCritique(ctx, p, sc, rawHTML, liveObs)
	_, _ = s.store.UpdatePrototypeScreen(ctx, sc.ID, store.PrototypeScreenPatch{Critique: &rep})
	return rep, nil
}

// ExportHandoff generates standard engineering handoff files (DESIGN.md, tokens.css, PROTOTYPE.md, flow.json, screens/*.html).
func (s *Service) ExportHandoff(ctx context.Context, protoID, outDir string) (apitypes.PrototypeHandoffResponse, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return apitypes.PrototypeHandoffResponse{}, err
	}
	s.HydratePrototypeHTML(&p)

	files := map[string]string{}
	var ds *domain.DesignSystem
	if p.DesignSystemID != "" {
		if found, dErr := s.store.GetDesignSystem(ctx, p.DesignSystemID); dErr == nil {
			ds = &found
			files["DESIGN.md"] = found.DesignMD
			files["tokens.css"] = found.TokensCSS
		}
	}
	if ds == nil {
		fallback := BuiltinDesignSystems()[0]
		ds = &fallback
		files["DESIGN.md"] = fallback.DesignMD
		files["tokens.css"] = fallback.TokensCSS
	}

	flowBytes, _ := json.MarshalIndent(p.Flow, "", "  ")
	files["flow.json"] = string(flowBytes) + "\n"

	var md strings.Builder
	md.WriteString("# " + p.Title + " — Engineering Handoff\n\n")
	if p.Summary != "" {
		md.WriteString(p.Summary + "\n\n")
	}
	md.WriteString(fmt.Sprintf("- **Artifact Kind**: `%s`\n- **Primary Device**: `%s`\n- **Design System**: `%s`\n- **Screens**: %d\n\n", p.ArtifactKind, p.DeviceType, ds.Name, len(p.Screens)))
	md.WriteString("## Screen Inventory\n\n")
	for i, sc := range p.Screens {
		rel := fmt.Sprintf("screens/%02d-%s.html", i+1, sc.Slug)
		md.WriteString(fmt.Sprintf("%d. **%s** (`%s`, `%s`) → `%s`\n", i+1, sc.Title, sc.Slug, sc.DeviceType, rel))
		compiled := CompileScreenHTML(sc.HTML, ds, p.TweaksState, CompileOptions{IncludeBridge: false})
		files[rel] = compiled.HTML
	}
	if anns, aErr := s.store.ListPrototypeAnnotations(ctx, p.ID, ""); aErr == nil && len(anns) > 0 {
		md.WriteString("\n## Review Annotations\n\n")
		for _, a := range anns {
			md.WriteString(fmt.Sprintf("- `[%s]` **%s** (`%s`): %s\n", a.Status, a.ElementLabel, a.Selector, a.Body))
		}
	}
	files["PROTOTYPE.md"] = md.String()

	writtenDir := ""
	if strings.TrimSpace(outDir) != "" {
		absDir, err := filepath.Abs(strings.TrimSpace(outDir))
		if err != nil {
			return apitypes.PrototypeHandoffResponse{}, err
		}
		keys := make([]string, 0, len(files))
		for k := range files {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, rel := range keys {
			dest := filepath.Join(absDir, filepath.FromSlash(rel))
			if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
				return apitypes.PrototypeHandoffResponse{}, err
			}
			if err := os.WriteFile(dest, []byte(files[rel]), 0o644); err != nil {
				return apitypes.PrototypeHandoffResponse{}, err
			}
		}
		writtenDir = absDir
	}

	return apitypes.PrototypeHandoffResponse{
		PrototypeID: p.ID,
		Title:       p.Title,
		OutputDir:   writtenDir,
		Files:       files,
	}, nil
}

func (s *Service) composeGenerationPrompt(ctx context.Context, p domain.Prototype, req apitypes.GeneratePrototypeRequest) (string, string) {
	var sys strings.Builder
	sys.WriteString("You are Weft Prototype Studio. Output a complete, self-contained semantic HTML5 document.\n")
	sys.WriteString("STRICT RULES:\n")
	sys.WriteString("1. Reference active Design System CSS variables (`var(--ds-bg)`, `var(--ds-surface)`, `var(--ds-ink)`, `var(--ds-accent)`, `var(--ds-line)`, `var(--ds-radius-md)`). Zero external CDN links.\n")
	sys.WriteString("2. Include a `<!-- weft-tweaks: [...] -->` JSON comment exposing 2-4 useful live tweak parameters.\n")
	sys.WriteString("3. Mark clickable screen transitions with `data-weft-nav=\"<target-slug>\"` and support `[data-state-only=\"default|loading|empty|error\"]`.\n")

	var usr strings.Builder
	usr.WriteString(fmt.Sprintf("Project: %s (%s / %s)\nBrief: %s\n", p.Title, p.ArtifactKind, p.DeviceType, firstNonEmpty(req.Prompt, p.Summary)))

	if p.DesignSystemID != "" {
		if ds, err := s.store.GetDesignSystem(ctx, p.DesignSystemID); err == nil {
			usr.WriteString("\n## Active DESIGN.md\n" + ds.DesignMD + "\n")
		}
	}
	includeTaste := req.IncludeTaste == nil || *req.IncludeTaste
	if includeTaste {
		if rules, err := s.store.ListTasteRules(ctx, "global", true, true); err == nil && len(rules) > 0 {
			usr.WriteString("\n## Personal Taste Memory (TASTE.md)\n")
			for _, r := range rules {
				usr.WriteString(fmt.Sprintf("- [%s] %s: %s\n", r.Kind, r.Title, r.RuleText))
			}
		}
	}
	patIDs := append([]string{}, p.LinkedPatternIDs...)
	patIDs = append(patIDs, req.PatternCardIDs...)
	for _, pid := range patIDs {
		if pc, err := s.store.GetPatternCard(ctx, pid); err == nil {
			usr.WriteString(fmt.Sprintf("\n## Pattern Card: %s\n%s\nFlow: %s\n", pc.Title, pc.Summary, strings.Join(pc.UserFlow, " -> ")))
		}
	}
	if p.ProjectID != "" {
		if proj, err := s.store.GetProject(ctx, p.ProjectID); err == nil {
			doc := proj.MarkdownDoc
			if len(doc) > 1800 {
				doc = doc[:1800]
			}
			usr.WriteString("\n## Linked Build Blueprint\n" + doc + "\n")
		}
	}
	return sys.String(), usr.String()
}

var htmlFenceRe = regexp.MustCompile("(?s)```(?:html)?\\s*(<!doctype[\\s\\S]*?</html>|<html[\\s\\S]*?</html>)\\s*```")

func (s *Service) tryCompleteHTML(ctx context.Context, system, prompt string) (string, bool) {
	if s.store == nil || s.creds == nil {
		return "", false
	}
	ps, err := s.store.Providers(ctx)
	if err != nil || len(ps) == 0 {
		return "", false
	}
	sort.SliceStable(ps, func(i, j int) bool { return ps[i].IsDefault && !ps[j].IsDefault })
	for _, p := range ps {
		key, err := s.creds.GetToken(p.CredentialRef)
		if err != nil || (key == "" && p.Kind != "openai_compatible") {
			continue
		}
		reply, err := (agent.Runner{Client: s.httpClient}).Complete(ctx, p.AgentProvider, key, "", system, prompt)
		if err != nil || strings.TrimSpace(reply) == "" {
			continue
		}
		if m := htmlFenceRe.FindStringSubmatch(reply); len(m) == 2 {
			return strings.TrimSpace(m[1]), true
		}
		trimmed := strings.TrimSpace(reply)
		if strings.Contains(strings.ToLower(trimmed), "<html") || strings.Contains(strings.ToLower(trimmed), "<!doctype") {
			return trimmed, true
		}
	}
	return "", false
}

func (s *Service) publish(ctx context.Context, ev domain.EventType, payload any) {
	if s.hub != nil {
		_, _ = s.hub.Publish(ctx, ev, payload)
	}
}

func defaultWidthForDevice(d domain.DeviceType) float64 {
	switch d {
	case domain.DeviceMobile:
		return 390
	case domain.DeviceTablet:
		return 834
	case domain.DeviceSocial4x5:
		return 480
	case domain.DeviceSquare1x1:
		return 540
	case domain.DeviceEmail600:
		return 600
	default:
		return 1280
	}
}

func defaultHeightForDevice(d domain.DeviceType) float64 {
	switch d {
	case domain.DeviceMobile:
		return 844
	case domain.DeviceTablet:
		return 1080
	case domain.DeviceSocial4x5:
		return 600
	case domain.DeviceSquare1x1:
		return 540
	case domain.DeviceSlide16x9:
		return 720
	default:
		return 820
	}
}
