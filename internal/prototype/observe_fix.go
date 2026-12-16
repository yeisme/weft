package prototype

import (
	"context"
	"fmt"
	"html"
	"regexp"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

var (
	viewportMetaRe  = regexp.MustCompile(`(?i)<meta\b[^>]*\bname\s*=\s*["']viewport["'][^>]*>`)
	imgTagRe        = regexp.MustCompile(`(?i)<img\b[^>]*>`)
	buttonElemRe    = regexp.MustCompile(`(?is)<button\b([^>]*)>(.*?)</button>`)
	headingElemRe   = regexp.MustCompile(`(?is)<(h[1-3])\b[^>]*>(.*?)</h[1-3]>`)
	htmlTagStripRe  = regexp.MustCompile(`(?is)<[^>]+>`)
	h1OpenRe        = regexp.MustCompile(`(?i)<h1\b`)
	loremIpsumRe    = regexp.MustCompile(`(?i)lorem ipsum[^<]{0,240}`)
	bodyOpenRe      = regexp.MustCompile(`(?i)<body[^>]*>`)
	headCloseRe     = regexp.MustCompile(`(?i)</head>`)
	mainOpenRe      = regexp.MustCompile(`(?i)<main[^>]*>`)
	altAttrRe       = regexp.MustCompile(`(?i)\balt\s*=`)
	ariaLabelAttrRe = regexp.MustCompile(`(?i)\b(?:aria-label|aria-labelledby|title)\s*=`)
	srcAttrRe       = regexp.MustCompile(`(?i)\bsrc\s*=\s*["']([^"']+)["']`)
)

func (s *Service) getObservationEntry(screenID string) (screenObsEntry, bool) {
	s.obsMu.RLock()
	defer s.obsMu.RUnlock()
	if s.observations == nil {
		return screenObsEntry{}, false
	}
	e, ok := s.observations[screenID]
	return e, ok
}

// RecordObservation ingests a live rendered DOM/runtime telemetry snapshot from the preview stage
// or headless verifier, persists merged critique diagnostics, and notifies Studio over SSE.
func (s *Service) RecordObservation(ctx context.Context, protoID, screenID string, obs domain.ScreenObservation) (domain.ScreenObservationReport, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return domain.ScreenObservationReport{}, err
	}
	sc, err := s.store.GetPrototypeScreen(ctx, screenID)
	if err != nil || sc.PrototypeID != p.ID {
		return domain.ScreenObservationReport{}, domain.NewError(domain.ErrNotFound, "prototype screen not found")
	}
	if obs.ObservedAt.IsZero() {
		obs.ObservedAt = time.Now().UTC()
	}
	if len(obs.VisibleTextSample) > 500 {
		obs.VisibleTextSample = obs.VisibleTextSample[:500]
	}
	if len(obs.RuntimeErrors) > 20 {
		obs.RuntimeErrors = obs.RuntimeErrors[:20]
	}
	if len(obs.OverflowSelectors) > 16 {
		obs.OverflowSelectors = obs.OverflowSelectors[:16]
	}
	if len(obs.BrokenImages) > 16 {
		obs.BrokenImages = obs.BrokenImages[:16]
	}
	if len(obs.UnlabeledControls) > 16 {
		obs.UnlabeledControls = obs.UnlabeledControls[:16]
	}
	if len(obs.ContrastSamples) > 20 {
		obs.ContrastSamples = obs.ContrastSamples[:20]
	}

	prevEntry, hadPrev := s.getObservationEntry(sc.ID)
	s.obsMu.Lock()
	if s.observations == nil {
		s.observations = map[string]screenObsEntry{}
	}
	s.observations[sc.ID] = screenObsEntry{Revision: sc.Revision, HTMLBlobSHA256: sc.HTMLBlobSHA256, Obs: obs}
	s.obsMu.Unlock()

	rawHTML := s.ReadHTMLBlob(sc.HTMLBlobSHA256)
	rep := s.evaluateScreenCritique(ctx, p, sc, rawHTML, &obs)
	if upd, uErr := s.store.UpdatePrototypeScreen(ctx, sc.ID, store.PrototypeScreenPatch{Critique: &rep}); uErr == nil {
		sc = upd
	}
	changed := !hadPrev ||
		prevEntry.HTMLBlobSHA256 != sc.HTMLBlobSHA256 ||
		prevEntry.Obs.HorizontalOverflow != obs.HorizontalOverflow ||
		len(prevEntry.Obs.RuntimeErrors) != len(obs.RuntimeErrors) ||
		len(prevEntry.Obs.BrokenImages) != len(obs.BrokenImages) ||
		prevEntry.Obs.Device != obs.Device ||
		prevEntry.Obs.PreviewState != obs.PreviewState
	if changed {
		s.publish(ctx, domain.EventPrototypeUpdated, map[string]any{
			"op":           "screen_observed",
			"id":           p.ID,
			"screen_id":    sc.ID,
			"composite":    rep.Composite,
			"issue_count":  len(rep.Issues),
			"error_count":  len(obs.RuntimeErrors),
			"has_overflow": obs.HorizontalOverflow,
		})
	}
	return s.buildObservationReport(ctx, p, sc, rawHTML, rep), nil
}

// ObserveScreen returns the combined static HTML analysis, latest live rendered DOM telemetry,
// merged critique findings, and queued annotations for a screen.
func (s *Service) ObserveScreen(ctx context.Context, protoID, screenID string) (domain.ScreenObservationReport, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return domain.ScreenObservationReport{}, err
	}
	sc, err := s.store.GetPrototypeScreen(ctx, screenID)
	if err != nil || sc.PrototypeID != p.ID {
		return domain.ScreenObservationReport{}, domain.NewError(domain.ErrNotFound, "prototype screen not found")
	}
	rawHTML := s.ReadHTMLBlob(sc.HTMLBlobSHA256)
	var freshObs *domain.ScreenObservation
	if entry, ok := s.getObservationEntry(sc.ID); ok && entry.HTMLBlobSHA256 == sc.HTMLBlobSHA256 {
		obsCopy := entry.Obs
		freshObs = &obsCopy
	}
	rep := s.evaluateScreenCritique(ctx, p, sc, rawHTML, freshObs)
	if upd, uErr := s.store.UpdatePrototypeScreen(ctx, sc.ID, store.PrototypeScreenPatch{Critique: &rep}); uErr == nil {
		sc = upd
	}
	return s.buildObservationReport(ctx, p, sc, rawHTML, rep), nil
}

func (s *Service) buildObservationReport(ctx context.Context, p domain.Prototype, sc domain.PrototypeScreen, rawHTML string, rep domain.CritiqueReport) domain.ScreenObservationReport {
	out := domain.ScreenObservationReport{
		PrototypeID:   p.ID,
		ScreenID:      sc.ID,
		ScreenTitle:   sc.Title,
		ScreenSlug:    sc.Slug,
		Revision:      sc.Revision,
		StaticSummary: AnalyzeStaticHTML(rawHTML),
		Critique:      rep,
	}
	if entry, ok := s.getObservationEntry(sc.ID); ok {
		obsCopy := entry.Obs
		out.LiveObservation = &obsCopy
		out.LiveObservationRev = entry.Revision
		out.LiveObservationStale = entry.HTMLBlobSHA256 != sc.HTMLBlobSHA256
	}
	if anns, err := s.store.ListPrototypeAnnotations(ctx, p.ID, sc.ID); err == nil {
		for _, a := range anns {
			if a.Status != domain.AnnotationResolved {
				out.QueuedAnnotations = append(out.QueuedAnnotations, a)
			}
		}
	}
	return out
}

// AnalyzeStaticHTML extracts deterministic structural metrics from raw screen HTML.
func AnalyzeStaticHTML(rawHTML string) domain.ScreenStaticSummary {
	imgs := imgTagRe.FindAllString(rawHTML, -1)
	missingAlt := 0
	for _, tag := range imgs {
		if !altAttrRe.MatchString(tag) {
			missingAlt++
		}
	}
	unlabeledBtns := 0
	for _, m := range buttonElemRe.FindAllStringSubmatch(rawHTML, -1) {
		attrs, inner := m[1], strings.TrimSpace(htmlTagStripRe.ReplaceAllString(m[2], ""))
		if inner == "" && !ariaLabelAttrRe.MatchString(attrs) {
			unlabeledBtns++
		}
	}
	headings := []string{}
	for _, m := range headingElemRe.FindAllStringSubmatch(rawHTML, -1) {
		txt := strings.TrimSpace(html.UnescapeString(htmlTagStripRe.ReplaceAllString(m[2], "")))
		txt = strings.Join(strings.Fields(txt), " ")
		if txt != "" {
			headings = append(headings, strings.ToLower(m[1])+": "+txt)
		}
		if len(headings) >= 12 {
			break
		}
	}
	return domain.ScreenStaticSummary{
		HTMLBytes:            len(rawHTML),
		HasViewportMeta:      viewportMetaRe.MatchString(rawHTML),
		UsesDesignTokens:     strings.Contains(rawHTML, "var(--ds-"),
		ExternalScriptCount:  len(externalScriptRe.FindAllString(rawHTML, -1)),
		ExternalStyleCount:   len(externalCSSRe.FindAllString(rawHTML, -1)),
		ImageCount:           len(imgs),
		MissingAltCount:      missingAlt,
		UnlabeledButtonCount: unlabeledBtns,
		Headings:             headings,
		NavTargets:           ExtractNavTargets(rawHTML),
		TweaksCount:          len(ParseTweaksSchema(rawHTML)),
	}
}

func (s *Service) evaluateScreenCritique(ctx context.Context, p domain.Prototype, sc domain.PrototypeScreen, rawHTML string, liveObs *domain.ScreenObservation) domain.CritiqueReport {
	issues := []domain.CritiqueIssue{}
	scores := map[string]float64{
		"contrast": 10.0, "a11y": 10.0, "links": 10.0, "brand": 10.0, "copy": 9.5, "layout": 10.0,
	}
	summary := AnalyzeStaticHTML(rawHTML)

	// 1. DesignSystem WCAG contrast check
	if p.DesignSystemID != "" {
		if ds, dErr := s.store.GetDesignSystem(ctx, p.DesignSystemID); dErr == nil {
			bg, ink := ds.Tokens.Colors["bg"], ds.Tokens.Colors["ink"]
			if bg != "" && ink != "" {
				if r := ContrastRatio(ink, bg); r < 4.5 {
					scores["contrast"] = 5.5
					issues = append(issues, domain.CritiqueIssue{
						Axis: "contrast", Severity: "error",
						Message:    fmt.Sprintf("Primary ink (%s) on bg (%s) contrast is %.2f:1 (< 4.5:1 WCAG AA)", ink, bg, r),
						Suggestion: "Darken --ds-ink or lighten --ds-bg in Design System Studio.",
					})
				}
			}
		}
	}

	// 2. External CDN / security checks
	if summary.ExternalScriptCount > 0 {
		scores["brand"] -= 2.5
		issues = append(issues, domain.CritiqueIssue{
			Axis: "security", Severity: "warn", Selector: "script[src^=\"http\"]",
			Message:    fmt.Sprintf("%d external <script src=\"http...\"> tag(s) detected and stripped offline.", summary.ExternalScriptCount),
			Suggestion: "Remove external CDN scripts and use inline vanilla JS.",
		})
	}
	if summary.ExternalStyleCount > 0 {
		scores["brand"] -= 1.5
		issues = append(issues, domain.CritiqueIssue{
			Axis: "security", Severity: "warn", Selector: "link[href^=\"http\"]",
			Message:    fmt.Sprintf("%d external stylesheet link(s) detected and stripped offline.", summary.ExternalStyleCount),
			Suggestion: "Replace external CSS links with var(--ds-*) tokens and inline styles.",
		})
	}

	// 3. Design token binding check
	if !summary.UsesDesignTokens {
		scores["brand"] -= 3.0
		issues = append(issues, domain.CritiqueIssue{
			Axis: "brand", Severity: "warn", Selector: ":root",
			Message:    "Screen does not reference any --ds-* Design System variables.",
			Suggestion: "Bind colors and radii to var(--ds-bg), var(--ds-surface), var(--ds-ink), var(--ds-accent).",
		})
	}

	// 4. Static accessibility & structure checks
	if summary.MissingAltCount > 0 {
		scores["a11y"] -= 2.0
		issues = append(issues, domain.CritiqueIssue{
			Axis: "a11y", Severity: "warn", Selector: "img:not([alt])",
			Message:    fmt.Sprintf("%d <img> element(s) lack an alt attribute.", summary.MissingAltCount),
			Suggestion: "Add descriptive alt text to every informative image.",
		})
	}
	if summary.UnlabeledButtonCount > 0 {
		scores["a11y"] -= 2.0
		issues = append(issues, domain.CritiqueIssue{
			Axis: "a11y", Severity: "warn", Selector: "button:empty",
			Message:    fmt.Sprintf("%d <button> control(s) have no visible text or aria-label.", summary.UnlabeledButtonCount),
			Suggestion: "Add concise button text or an explicit aria-label attribute.",
		})
	}
	if !h1OpenRe.MatchString(rawHTML) {
		scores["a11y"] -= 1.0
		issues = append(issues, domain.CritiqueIssue{
			Axis: "a11y", Severity: "info", Selector: "main",
			Message:    "Missing top-level <h1> landmark heading.",
			Suggestion: "Include a clear primary <h1> heading for screen-reader hierarchy.",
		})
	}
	if !summary.HasViewportMeta {
		scores["layout"] -= 1.0
		issues = append(issues, domain.CritiqueIssue{
			Axis: "layout", Severity: "info", Selector: "head",
			Message:    "Missing <meta name=\"viewport\"> declaration in raw screen HTML.",
			Suggestion: "Include <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> for standalone handoff.",
		})
	}

	// 5. Broken data-weft-nav link check across sibling screens
	validSlugs := map[string]bool{}
	for _, sib := range p.Screens {
		validSlugs[sib.Slug] = true
	}
	for _, target := range summary.NavTargets {
		if !validSlugs[target] {
			scores["links"] -= 2.0
			issues = append(issues, domain.CritiqueIssue{
				Axis: "links", Severity: "warn", Selector: fmt.Sprintf(`[data-weft-nav="%s"]`, target),
				Message:    fmt.Sprintf("Interactive navigation target %q does not match any screen slug in this prototype.", target),
				Suggestion: "Create the missing screen or update data-weft-nav to an existing screen slug.",
			})
		}
	}

	// 6. Placeholder copy check
	if strings.Contains(strings.ToLower(rawHTML), "lorem ipsum") {
		scores["copy"] -= 3.0
		issues = append(issues, domain.CritiqueIssue{
			Axis: "copy", Severity: "warn",
			Message:    "Placeholder 'Lorem ipsum' detected.",
			Suggestion: "Replace with grounded copy from the linked Build PRD or prototype summary.",
		})
	}

	// 7. Merge REAL rendered DOM & runtime observations when available for this revision!
	mode := "deterministic"
	if liveObs != nil {
		mode = "observed_live"
		if len(liveObs.RuntimeErrors) > 0 {
			scores["layout"] -= float64(min(5, len(liveObs.RuntimeErrors)*2))
			for i, re := range liveObs.RuntimeErrors {
				if i >= 3 {
					break
				}
				issues = append(issues, domain.CritiqueIssue{
					Axis: "runtime", Severity: "error",
					Message:    fmt.Sprintf("Live runtime %s: %s (line %d)", re.Kind, re.Message, re.Line),
					Suggestion: "Fix the script exception inside this screen and re-verify in the live preview.",
				})
			}
		}
		if liveObs.HorizontalOverflow {
			scores["layout"] -= 3.0
			sel := "body"
			if len(liveObs.OverflowSelectors) > 0 {
				sel = liveObs.OverflowSelectors[0]
			}
			issues = append(issues, domain.CritiqueIssue{
				Axis: "layout", Severity: "warn", Selector: sel,
				Message:    fmt.Sprintf("Rendered horizontal overflow detected (%dpx > %dpx viewport at %s).", liveObs.ScrollWidth, liveObs.ViewportWidth, firstNonEmpty(liveObs.Device, string(sc.DeviceType))),
				Suggestion: "Constrain overflowing containers with max-width:100%, box-sizing:border-box, or responsive flex/grid wrapping.",
			})
		}
		if len(liveObs.BrokenImages) > 0 {
			scores["layout"] -= 2.0
			for i, bi := range liveObs.BrokenImages {
				if i >= 3 {
					break
				}
				issues = append(issues, domain.CritiqueIssue{
					Axis: "media", Severity: "error", Selector: bi.Selector,
					Message:    fmt.Sprintf("Broken image rendered (%s): %s", bi.Label, bi.Detail),
					Suggestion: "Use a valid weft://asset/<id> URI, inline SVG, or data URI.",
				})
			}
		}
		if len(liveObs.UnlabeledControls) > 0 && summary.UnlabeledButtonCount == 0 {
			scores["a11y"] -= 1.5
			first := liveObs.UnlabeledControls[0]
			issues = append(issues, domain.CritiqueIssue{
				Axis: "a11y", Severity: "warn", Selector: first.Selector,
				Message:    fmt.Sprintf("%d rendered interactive control(s) lack accessible labels (e.g. %s).", len(liveObs.UnlabeledControls), first.Selector),
				Suggestion: "Add visible label text or aria-label to interactive controls.",
			})
		}
		lowContrastCount := 0
		for _, cs := range liveObs.ContrastSamples {
			if !cs.PassesAA {
				lowContrastCount++
				if lowContrastCount <= 2 {
					issues = append(issues, domain.CritiqueIssue{
						Axis: "contrast", Severity: "warn", Selector: cs.Selector,
						Message:    fmt.Sprintf("Low rendered contrast %.2f:1 on %q (%s on %s).", cs.Ratio, cs.Text, cs.Foreground, cs.Background),
						Suggestion: "Bind text and surface colors to var(--ds-ink) / var(--ds-bg) or deepen contrast >= 4.5:1.",
					})
				}
			}
		}
		if lowContrastCount > 0 {
			scores["contrast"] -= float64(min(4, lowContrastCount*2))
		}
	}

	total := 0.0
	for k, v := range scores {
		if v < 1.0 {
			v = 1.0
			scores[k] = v
		}
		total += v
	}
	composite := total / float64(len(scores))
	return domain.CritiqueReport{
		Mode:        mode,
		Composite:   float64(int(composite*10+0.5)) / 10.0,
		Scores:      scores,
		Issues:      issues,
		Summary:     fmt.Sprintf("Composite %.1f/10 (%d findings; mode=%s).", composite, len(issues), mode),
		EvaluatedAt: time.Now().UTC(),
	}
}

// ApplyScreenHTMLPatches performs exact surgical text edits on screen HTML, returning actionable errors on miss.
func ApplyScreenHTMLPatches(rawHTML string, edits []apitypes.ScreenEditPatchDTO) (string, int, error) {
	if len(edits) == 0 {
		return rawHTML, 0, domain.NewError(domain.ErrInvalidArgument, "edits must be non-empty")
	}
	out := rawHTML
	applied := 0
	for i, ed := range edits {
		if ed.OldText == "" {
			return rawHTML, applied, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("edit[%d].old_text is required", i))
		}
		cnt := strings.Count(out, ed.OldText)
		if cnt == 0 {
			preview := ed.OldText
			if len(preview) > 80 {
				preview = preview[:80] + "..."
			}
			return rawHTML, applied, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("edit[%d].old_text not found in current screen HTML (%q); call observe or get to read latest HTML", i, preview))
		}
		if cnt > 1 && !ed.ReplaceAll {
			return rawHTML, applied, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("edit[%d].old_text matched %d occurrences; supply more surrounding context or set replace_all=true", i, cnt))
		}
		if ed.ReplaceAll {
			out = strings.ReplaceAll(out, ed.OldText, ed.NewText)
		} else {
			out = strings.Replace(out, ed.OldText, ed.NewText, 1)
		}
		applied++
	}
	return out, applied, nil
}

// AutoFixScreen deterministically repairs structural, security, a11y, token, overflow, placeholder-copy,
// and navigation issues on a prototype screen, saves a new CAS revision, and re-verifies immediately.
func (s *Service) AutoFixScreen(ctx context.Context, protoID, screenID string, resolveQueuedPins bool) (domain.ScreenAutoFixResult, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return domain.ScreenAutoFixResult{}, err
	}
	sc, err := s.store.GetPrototypeScreen(ctx, screenID)
	if err != nil || sc.PrototypeID != p.ID {
		return domain.ScreenAutoFixResult{}, domain.NewError(domain.ErrNotFound, "prototype screen not found")
	}
	curHTML := s.ReadHTMLBlob(sc.HTMLBlobSHA256)
	var liveObs *domain.ScreenObservation
	if entry, ok := s.getObservationEntry(sc.ID); ok && entry.HTMLBlobSHA256 == sc.HTMLBlobSHA256 {
		obsCopy := entry.Obs
		liveObs = &obsCopy
	}
	beforeRep := s.evaluateScreenCritique(ctx, p, sc, curHTML, liveObs)

	nextHTML := curHTML
	appliedFixes := []string{}

	// 1. Strip external CDN scripts and stylesheets
	if externalScriptRe.MatchString(nextHTML) {
		nextHTML = externalScriptRe.ReplaceAllString(nextHTML, "")
		appliedFixes = append(appliedFixes, "Removed external CDN <script> tags")
	}
	if externalCSSRe.MatchString(nextHTML) {
		nextHTML = externalCSSRe.ReplaceAllString(nextHTML, "")
		appliedFixes = append(appliedFixes, "Removed external CDN stylesheet <link> tags")
	}

	// 2. Ensure <meta name="viewport">
	if !viewportMetaRe.MatchString(nextHTML) {
		metaTag := `<meta name="viewport" content="width=device-width, initial-scale=1">`
		if headCloseRe.MatchString(nextHTML) {
			nextHTML = headCloseRe.ReplaceAllString(nextHTML, "  "+metaTag+"\n</head>")
		} else {
			nextHTML = "<!doctype html><html><head><meta charset=\"utf-8\">" + metaTag + "</head><body>" + nextHTML + "</body></html>"
		}
		appliedFixes = append(appliedFixes, "Added responsive viewport meta tag")
	}

	// 3. Bind baseline Design System CSS variables when screen has zero var(--ds-*) usage
	if !strings.Contains(nextHTML, "var(--ds-") {
		tokenStyle := `<style data-weft-autofix="tokens">body{background:var(--ds-bg,#fafafa);color:var(--ds-ink,#18181b);font-family:var(--ds-font-body,system-ui,sans-serif);}button,.btn{background:var(--ds-accent,#18181b);color:var(--ds-primary-fg,#ffffff);border-radius:var(--ds-radius-md,8px);}</style>`
		nextHTML = injectIntoHead(nextHTML, tokenStyle)
		appliedFixes = append(appliedFixes, "Bound baseline Design System var(--ds-*) tokens")
	}

	// 4. Add defensive overflow containment (including exact observed overflowing selectors)
	if liveObs != nil && liveObs.HorizontalOverflow && !strings.Contains(nextHTML, `data-weft-autofix="layout"`) {
		extra := ""
		var safeSelectors []string
		for _, sel := range liveObs.OverflowSelectors {
			clean := strings.TrimSpace(sel)
			if isSafeCSSSelector(clean) {
				safeSelectors = append(safeSelectors, clean)
			}
		}
		if len(safeSelectors) > 0 {
			extra = strings.Join(safeSelectors, ",") + "{max-width:100%!important;width:auto!important;}"
		}
		layoutStyle := `<style data-weft-autofix="layout">*,*::before,*::after{box-sizing:border-box;}html,body{max-width:100%;overflow-x:clip;}img,svg,video,canvas,table,pre{max-width:100%;}` + extra + `</style>`
		nextHTML = injectIntoHead(nextHTML, layoutStyle)
		appliedFixes = append(appliedFixes, fmt.Sprintf("Constrained overflowing container(s) (%dpx > %dpx)", liveObs.ScrollWidth, liveObs.ViewportWidth))
	}

	// 4b. Fix live observed low-contrast text selectors by binding to accessible --ds-ink
	if liveObs != nil && !strings.Contains(nextHTML, `data-weft-autofix="contrast"`) {
		var lowContrastSelectors []string
		seen := map[string]bool{}
		for _, cs := range liveObs.ContrastSamples {
			clean := strings.TrimSpace(cs.Selector)
			if !cs.PassesAA && !seen[clean] && isSafeCSSSelector(clean) {
				seen[clean] = true
				lowContrastSelectors = append(lowContrastSelectors, clean)
			}
		}
		if len(lowContrastSelectors) > 0 {
			contrastStyle := `<style data-weft-autofix="contrast">` + strings.Join(lowContrastSelectors, ",") + `{color:var(--ds-ink,#18181b)!important;}</style>`
			nextHTML = injectIntoHead(nextHTML, contrastStyle)
			appliedFixes = append(appliedFixes, fmt.Sprintf("Fixed %d low-contrast selector(s) to WCAG AA var(--ds-ink)", len(lowContrastSelectors)))
		}
	}

	// 5. Add descriptive alt attributes to bare <img> tags
	imgFixCount := 0
	nextHTML = imgTagRe.ReplaceAllStringFunc(nextHTML, func(tag string) string {
		if altAttrRe.MatchString(tag) {
			return tag
		}
		imgFixCount++
		altText := fmt.Sprintf("%s illustration %d", firstNonEmpty(sc.Title, "Screen"), imgFixCount)
		if m := srcAttrRe.FindStringSubmatch(tag); len(m) == 2 {
			parts := strings.Split(strings.TrimSuffix(m[1], "/"), "/")
			last := strings.TrimSpace(parts[len(parts)-1])
			if last != "" && !strings.HasPrefix(last, "data:") {
				last = strings.Split(last, "?")[0]
				altText = strings.ReplaceAll(last, "-", " ")
			}
		}
		altAttr := fmt.Sprintf(` alt="%s"`, html.EscapeString(altText))
		if strings.HasSuffix(tag, "/>") {
			return strings.TrimSuffix(tag, "/>") + altAttr + " />"
		}
		return strings.TrimSuffix(tag, ">") + altAttr + ">"
	})
	if imgFixCount > 0 {
		appliedFixes = append(appliedFixes, fmt.Sprintf("Added alt text to %d image(s)", imgFixCount))
	}

	// 6. Add aria-label to unlabeled <button> elements
	btnFixCount := 0
	nextHTML = buttonElemRe.ReplaceAllStringFunc(nextHTML, func(full string) string {
		sub := buttonElemRe.FindStringSubmatch(full)
		if len(sub) != 3 {
			return full
		}
		attrs, inner := sub[1], sub[2]
		text := strings.TrimSpace(htmlTagStripRe.ReplaceAllString(inner, ""))
		if text != "" || ariaLabelAttrRe.MatchString(attrs) {
			return full
		}
		btnFixCount++
		label := fmt.Sprintf("Action %d", btnFixCount)
		return fmt.Sprintf(`<button%s aria-label="%s">%s</button>`, attrs, html.EscapeString(label), inner)
	})
	if btnFixCount > 0 {
		appliedFixes = append(appliedFixes, fmt.Sprintf("Added aria-label to %d unlabeled button(s)", btnFixCount))
	}

	// 7. Add top-level <h1> landmark heading if absent
	if !h1OpenRe.MatchString(nextHTML) {
		h1 := fmt.Sprintf(`<h1 data-weft-autofix="h1" style="margin:0 0 12px;font-size:1.5rem;line-height:1.25;color:var(--ds-ink,#18181b)">%s</h1>`, html.EscapeString(firstNonEmpty(sc.Title, p.Title, "Screen Overview")))
		switch {
		case mainOpenRe.MatchString(nextHTML):
			loc := mainOpenRe.FindStringIndex(nextHTML)
			nextHTML = nextHTML[:loc[1]] + "\n" + h1 + "\n" + nextHTML[loc[1]:]
		case bodyOpenRe.MatchString(nextHTML):
			loc := bodyOpenRe.FindStringIndex(nextHTML)
			nextHTML = nextHTML[:loc[1]] + "\n" + h1 + "\n" + nextHTML[loc[1]:]
		default:
			nextHTML = h1 + "\n" + nextHTML
		}
		appliedFixes = append(appliedFixes, "Inserted primary <h1> landmark heading")
	}

	// 8. Repair broken data-weft-nav targets when a valid sibling slug exists
	validSlugs := map[string]bool{}
	fallbackSlug := ""
	for _, sib := range p.Screens {
		validSlugs[sib.Slug] = true
		if sib.ID != sc.ID && fallbackSlug == "" {
			fallbackSlug = sib.Slug
		}
	}
	if fallbackSlug == "" {
		fallbackSlug = sc.Slug
	}
	navFixed := 0
	nextHTML = navAttrRe.ReplaceAllStringFunc(nextHTML, func(m string) string {
		sub := navAttrRe.FindStringSubmatch(m)
		if len(sub) != 2 {
			return m
		}
		target := strings.TrimSpace(sub[1])
		if validSlugs[target] {
			return m
		}
		best := matchClosestSlug(target, p.Screens, fallbackSlug)
		navFixed++
		return fmt.Sprintf(`data-weft-nav="%s"`, best)
	})
	if navFixed > 0 {
		appliedFixes = append(appliedFixes, fmt.Sprintf("Repaired %d broken data-weft-nav link(s)", navFixed))
	}

	// 9. Replace Lorem ipsum placeholder copy with grounded summary
	if loremIpsumRe.MatchString(nextHTML) {
		grounded := firstNonEmpty(strings.TrimSpace(p.Summary), fmt.Sprintf("%s — interactive creator workflow preview.", firstNonEmpty(p.Title, sc.Title)))
		nextHTML = loremIpsumRe.ReplaceAllString(nextHTML, html.EscapeString(grounded))
		appliedFixes = append(appliedFixes, "Replaced 'Lorem ipsum' placeholder copy with grounded project copy")
	}

	nextHTML = preserveTweaksDeclaration(curHTML, nextHTML)

	if len(appliedFixes) == 0 {
		return domain.ScreenAutoFixResult{
			Screen:          sc,
			BeforeScore:     beforeRep.Composite,
			AfterScore:      beforeRep.Composite,
			BeforeCritique:  beforeRep,
			AfterCritique:   beforeRep,
			AppliedFixes:    []string{},
			RemainingIssues: beforeRep.Issues,
		}, nil
	}

	summaryText := fmt.Sprintf("Auto-fixed %d issue(s): %s", len(appliedFixes), strings.Join(appliedFixes, "; "))
	updSc, rev, err := s.UpdateScreenHTML(ctx, p.ID, sc.ID, nextHTML, "Deterministic auto-fix & re-verify", "weft-autofix", summaryText)
	if err != nil {
		return domain.ScreenAutoFixResult{}, err
	}
	var resolvedCnt int64
	if resolveQueuedPins {
		resolvedCnt, _ = s.store.ResolveQueuedAnnotations(ctx, sc.ID, rev.ID)
	}
	// Re-evaluate immediately against static checks (live browser will re-report on reload of the new revision)
	afterRep := s.evaluateScreenCritique(ctx, p, updSc, nextHTML, nil)
	_, _ = s.store.UpdatePrototypeScreen(ctx, updSc.ID, store.PrototypeScreenPatch{Critique: &afterRep})
	updSc.Critique = &afterRep

	return domain.ScreenAutoFixResult{
		Screen:              updSc,
		Revision:            rev,
		BeforeScore:         beforeRep.Composite,
		AfterScore:          afterRep.Composite,
		BeforeCritique:      beforeRep,
		AfterCritique:       afterRep,
		AppliedFixes:        appliedFixes,
		RemainingIssues:     afterRep.Issues,
		ResolvedAnnotations: resolvedCnt,
	}, nil
}

// RestoreRevision restores a screen's HTML from any prior revision, recording a fresh non-destructive revision.
func (s *Service) RestoreRevision(ctx context.Context, protoID, screenID, revisionID string, revisionNo int64) (domain.PrototypeScreen, domain.PrototypeRevision, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return domain.PrototypeScreen{}, domain.PrototypeRevision{}, err
	}
	sc, err := s.store.GetPrototypeScreen(ctx, screenID)
	if err != nil || sc.PrototypeID != p.ID {
		return domain.PrototypeScreen{}, domain.PrototypeRevision{}, domain.NewError(domain.ErrNotFound, "prototype screen not found")
	}
	revs, err := s.store.ListPrototypeRevisions(ctx, sc.ID, 100)
	if err != nil {
		return domain.PrototypeScreen{}, domain.PrototypeRevision{}, err
	}
	var target *domain.PrototypeRevision
	for i := range revs {
		if (revisionID != "" && revs[i].ID == revisionID) || (revisionNo > 0 && revs[i].RevisionNo == revisionNo) {
			target = &revs[i]
			break
		}
	}
	if target == nil {
		return domain.PrototypeScreen{}, domain.PrototypeRevision{}, domain.NewError(domain.ErrNotFound, "prototype revision not found")
	}
	restoredHTML := s.ReadHTMLBlob(target.HTMLBlobSHA256)
	if strings.TrimSpace(restoredHTML) == "" {
		return domain.PrototypeScreen{}, domain.PrototypeRevision{}, domain.NewError(domain.ErrNotFound, "revision HTML blob unavailable")
	}
	summary := fmt.Sprintf("Restored from v%d", target.RevisionNo)
	return s.UpdateScreenHTML(ctx, p.ID, sc.ID, restoredHTML, summary, "restore", summary)
}

func isSafeCSSSelector(sel string) bool {
	if sel == "" || len(sel) > 200 {
		return false
	}
	if strings.ContainsAny(sel, "{};<\r\n") {
		return false
	}
	if strings.Contains(sel, "/*") || strings.Contains(sel, "*/") {
		return false
	}
	return true
}

func injectIntoHead(rawHTML, snippet string) string {
	if headCloseRe.MatchString(rawHTML) {
		return headCloseRe.ReplaceAllString(rawHTML, snippet+"\n</head>")
	}
	return snippet + "\n" + rawHTML
}

func matchClosestSlug(target string, screens []domain.PrototypeScreen, fallback string) string {
	lt := strings.ToLower(strings.TrimSpace(target))
	for _, sc := range screens {
		ls := strings.ToLower(sc.Slug)
		if ls == lt || strings.Contains(ls, lt) || strings.Contains(lt, ls) {
			return sc.Slug
		}
	}
	return fallback
}
