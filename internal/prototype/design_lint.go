package prototype

import (
	"fmt"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

var (
	purpleGlowRe       = regexp.MustCompile(`(?is)(?:linear-gradient|radial-gradient|conic-gradient|box-shadow)\s*[:(][^;}{]*(?:#(?:7c3aed|8b5cf6|a855f7|9333ea|6366f1|c084fc|d946ef)|rgba?\(\s*(?:12[0-9]|13[0-9]|14[0-9]|15[0-9]|16[0-9])\s*,\s*[0-9]{1,2}\s*,\s*(?:2[0-5][0-9]|1[89][0-9])|purple|violet|fuchsia)`)
	threeCardGridRe    = regexp.MustCompile(`(?is)grid-template-columns\s*:\s*repeat\(\s*3\s*,`)
	cardClassCountRe   = regexp.MustCompile(`(?i)\bclass\s*=\s*["'][^"']*\b(?:card|feature-card|bento-card)\b[^"']*["']`)
	roundedHeavyRe     = regexp.MustCompile(`(?i)border-radius\s*:\s*(?:1[6-9]|[2-9][0-9])px`)
	placeholderTextRe  = regexp.MustCompile(`(?i)\b(?:lorem ipsum|dolor sit amet|consectetur adipiscing|placeholder text|tbd\b|todo:)`)
	chromeElemRe       = regexp.MustCompile(`(?is)<(button|nav|h1|h2|h3|th|label)\b[^>]*>(.*?)</(?:button|nav|h1|h2|h3|th|label)>`)
	emojiChromeRe      = regexp.MustCompile(`[🚀✨🔥💡🎉⚡🎨📌💎🌟🤖🔮]`)
	cjkOrphanPunctRe   = regexp.MustCompile(`(?:<br\s*/?>|\n)\s*[，。、；：！？）》】」』]`)
	tinyFontSizeRe     = regexp.MustCompile(`(?i)\bfont-size\s*:\s*([0-9]+(?:\.[0-9]+)?)px`)
	smallTouchTargetRe = regexp.MustCompile(`(?is)<(?:button|a|input)\b[^>]*style\s*=\s*["'][^"']*\b(?:width|height)\s*:\s*([0-9]+)px`)
	fixedWideWidthRe   = regexp.MustCompile(`(?i)\bwidth\s*:\s*(1[3-9][0-9]{2}|[2-9][0-9]{3})px`)
	rootBlockRe        = regexp.MustCompile(`(?is):root\s*\{[^}]*\}`)
	htmlTagTokenRe     = regexp.MustCompile(`(?is)<\s*(/?)\s*([a-z][a-z0-9-]*)([^>]*)>`)
	inlineColorPairRe  = regexp.MustCompile(`(?i)style\s*=\s*["']([^"']*)["']`)
)

var htmlVoidTags = map[string]bool{
	"area": true, "base": true, "br": true, "col": true, "embed": true,
	"hr": true, "img": true, "input": true, "link": true, "meta": true,
	"param": true, "source": true, "track": true, "wbr": true,
}

// LintPrototypeScreen runs Weft's 18+ pure deterministic zero-LLM design lint rules
// under yeisme.design-lint.v1. Two runs on identical input produce byte-identical output.
// AutoFix entries are strictly Approve-Before-Apply proposals and never mutate persisted state.
func LintPrototypeScreen(
	p domain.Prototype,
	sc domain.PrototypeScreen,
	rawHTML string,
	obs *domain.ScreenObservation,
	ds *domain.DesignSystem,
) domain.DesignLintReport {
	var issues []domain.DesignLintIssue
	add := func(ruleID, severity, category, locator, msg string, evidence map[string]any, af *domain.DesignLintAutoFix) {
		idx := len(issues) + 1
		issues = append(issues, domain.DesignLintIssue{
			IssueID:  fmt.Sprintf("det-%s-%02d", ruleID, idx),
			RuleID:   ruleID,
			Severity: severity,
			Category: category,
			Channel:  "deterministic",
			Locator:  locator,
			Message:  msg,
			Evidence: evidence,
			AutoFix:  af,
		})
	}

	// --- ANTI-SLOP (5 rules) ---
	// 1. antislop.purple_glow
	if m := purpleGlowRe.FindString(rawHTML); m != "" {
		add("antislop.purple_glow", "warn", "antislop", "style",
			"Detected generic purple/neon gradient or glow effect; prefer calm tonal surfaces and crisp hairline borders.",
			map[string]any{"match": truncateLintSnippet(m, 80)},
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R1",
				Summary:   "Replace purple gradient/glow with var(--ds-surface) and 1px solid var(--ds-line)",
				PatchPreview: map[string]any{
					"old_text": truncateLintSnippet(m, 80),
					"new_text": "background: var(--ds-surface); border: 1px solid var(--ds-line)",
				},
			})
	}

	// 2. antislop.rounded_card_wall
	cardCount := len(cardClassCountRe.FindAllString(rawHTML, -1))
	roundedCount := len(roundedHeavyRe.FindAllString(rawHTML, -1))
	if cardCount >= 6 && roundedCount >= 2 {
		add("antislop.rounded_card_wall", "warn", "antislop", ".card",
			fmt.Sprintf("Detected dense wall of %d heavily rounded cards; vary visual hierarchy and use hairline lists or editorial sections.", cardCount),
			map[string]any{"card_count": cardCount, "heavy_radius_rules": roundedCount},
			nil)
	}

	// 3. antislop.three_card_row
	if threeCardGridRe.MatchString(rawHTML) && cardCount >= 3 {
		add("antislop.three_card_row", "warn", "antislop", "grid",
			"Detected symmetric 3-card feature row pattern; consider an asymmetric editorial grid or primary focal showcase.",
			map[string]any{"card_count": cardCount},
			nil)
	}

	// 4. antislop.lorem_placeholder
	if m := placeholderTextRe.FindString(rawHTML); m != "" {
		add("antislop.lorem_placeholder", "error", "antislop", "body",
			"Detected placeholder copy (Lorem ipsum / TODO / TBD); replace with realistic domain copy.",
			map[string]any{"match": truncateLintSnippet(m, 64)},
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R1",
				Summary:   "Replace placeholder copy with realistic prototype content",
				PatchPreview: map[string]any{
					"old_text": m,
					"new_text": "Curated overview ready for review.",
				},
			})
	}

	// 5. antislop.emoji_chrome
	for _, m := range chromeElemRe.FindAllStringSubmatch(rawHTML, -1) {
		tag := strings.ToLower(m[1])
		inner := strings.TrimSpace(htmlTagStripRe.ReplaceAllString(m[2], ""))
		if em := emojiChromeRe.FindString(inner); em != "" {
			add("antislop.emoji_chrome", "warn", "antislop", tag,
				fmt.Sprintf("Decorative emoji %q used inside <%s> UI chrome; use clean SVG iconography or typography.", em, tag),
				map[string]any{"tag": tag, "emoji": em},
				&domain.DesignLintAutoFix{
					Supported: true,
					RiskLevel: "R1",
					Summary:   fmt.Sprintf("Strip decorative emoji %q from <%s>", em, tag),
					PatchPreview: map[string]any{
						"old_text": inner,
						"new_text": strings.TrimSpace(strings.ReplaceAll(inner, em, "")),
					},
				})
			break
		}
	}

	// --- A11Y (5 rules) ---
	// 6. a11y.wcag_contrast
	contrastFlagged := false
	if obs != nil {
		for _, sample := range obs.ContrastSamples {
			if !sample.PassesAA || (sample.Ratio > 0 && sample.Ratio < 4.5) {
				contrastFlagged = true
				add("a11y.wcag_contrast", "error", "a11y", firstNonEmpty(sample.Selector, "body"),
					fmt.Sprintf("WCAG AA contrast failure (%.2f:1 < 4.5:1) between %s and %s.", sample.Ratio, sample.Foreground, sample.Background),
					map[string]any{"ratio": sample.Ratio, "fg": sample.Foreground, "bg": sample.Background},
					&domain.DesignLintAutoFix{
						Supported: true,
						RiskLevel: "R1",
						Summary:   "Adjust foreground color to satisfy WCAG AA >= 4.5:1",
						PatchPreview: map[string]any{
							"selector":  sample.Selector,
							"suggested": nudgeForContrast(sample.Foreground, sample.Background, 4.5),
						},
					})
				break
			}
		}
	}
	if !contrastFlagged && ds != nil {
		if fg, bg := ds.Tokens.Colors["ink"], ds.Tokens.Colors["bg"]; fg != "" && bg != "" {
			if ratio := ContrastRatio(fg, bg); ratio < 4.5 {
				contrastFlagged = true
				add("a11y.wcag_contrast", "error", "a11y", ":root",
					fmt.Sprintf("Design system ink/bg contrast %.2f:1 is below WCAG AA 4.5:1.", ratio),
					map[string]any{"ratio": round2(ratio), "fg": fg, "bg": bg},
					&domain.DesignLintAutoFix{
						Supported: true,
						RiskLevel: "R1",
						Summary:   "Calibrate --ds-ink for WCAG AA >= 4.5:1",
						PatchPreview: map[string]any{
							"token":     "--ds-ink",
							"suggested": nudgeForContrast(fg, bg, 4.5),
						},
					})
			}
		}
	}
	if !contrastFlagged {
		for _, m := range inlineColorPairRe.FindAllStringSubmatch(rawHTML, 32) {
			styleStr := m[1]
			var fg, bg string
			for _, decl := range strings.Split(styleStr, ";") {
				k, v, ok := strings.Cut(decl, ":")
				if !ok {
					continue
				}
				k = strings.ToLower(strings.TrimSpace(k))
				if k == "color" {
					fg = extractFirstColorHex(v)
				} else if k == "background" || k == "background-color" {
					bg = extractFirstColorHex(v)
				}
			}
			if fg != "" && bg != "" {
				if ratio := ContrastRatio(fg, bg); ratio < 4.5 {
					add("a11y.wcag_contrast", "error", "a11y", "inline-style",
						fmt.Sprintf("Inline style contrast %.2f:1 (%s on %s) is below WCAG AA 4.5:1.", ratio, fg, bg),
						map[string]any{"ratio": round2(ratio), "fg": fg, "bg": bg},
						&domain.DesignLintAutoFix{
							Supported: true,
							RiskLevel: "R1",
							Summary:   "Adjust inline foreground color to meet WCAG AA 4.5:1",
							PatchPreview: map[string]any{
								"old_text": fg,
								"new_text": nudgeForContrast(fg, bg, 4.5),
							},
						})
					break
				}
			}
		}
	}

	// 7. a11y.unlabeled_control
	unlabeledCount := 0
	unlabeledSel := "button"
	if obs != nil && len(obs.UnlabeledControls) > 0 {
		unlabeledCount = len(obs.UnlabeledControls)
		unlabeledSel = firstNonEmpty(obs.UnlabeledControls[0].Selector, "button")
	} else {
		for _, m := range buttonElemRe.FindAllStringSubmatch(rawHTML, -1) {
			attrs, inner := m[1], strings.TrimSpace(htmlTagStripRe.ReplaceAllString(m[2], ""))
			if inner == "" && !ariaLabelAttrRe.MatchString(attrs) {
				unlabeledCount++
			}
		}
	}
	if unlabeledCount > 0 {
		add("a11y.unlabeled_control", "error", "a11y", unlabeledSel,
			fmt.Sprintf("Found %d interactive button(s) without visible text or aria-label.", unlabeledCount),
			map[string]any{"count": unlabeledCount},
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R1",
				Summary:   "Add aria-label to icon-only interactive controls",
				PatchPreview: map[string]any{
					"attribute": `aria-label="Action"`,
				},
			})
	}

	// 8. a11y.missing_alt
	missingAlt := 0
	for _, tag := range imgTagRe.FindAllString(rawHTML, -1) {
		if !altAttrRe.MatchString(tag) {
			missingAlt++
		}
	}
	if missingAlt > 0 {
		add("a11y.missing_alt", "error", "a11y", "img",
			fmt.Sprintf("Found %d <img> element(s) missing an alt attribute.", missingAlt),
			map[string]any{"count": missingAlt},
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R1",
				Summary:   "Add descriptive alt attribute to images",
				PatchPreview: map[string]any{
					"attribute": `alt=""`,
				},
			})
	}

	// 9. a11y.small_touch_target
	for _, m := range smallTouchTargetRe.FindAllStringSubmatch(rawHTML, 16) {
		px, err := strconv.Atoi(m[1])
		if err == nil && px > 0 && px < 32 {
			add("a11y.small_touch_target", "warn", "a11y", "button,a,input",
				fmt.Sprintf("Interactive control has %dpx dimension (< 32px minimum comfortable touch target).", px),
				map[string]any{"px": px, "min_recommended_px": 36},
				&domain.DesignLintAutoFix{
					Supported: true,
					RiskLevel: "R1",
					Summary:   "Increase interactive control min-width/min-height to 36px",
					PatchPreview: map[string]any{
						"css_patch": "min-width: 36px; min-height: 36px;",
					},
				})
			break
		}
	}

	// 10. a11y.missing_viewport
	if !viewportMetaRe.MatchString(rawHTML) {
		add("a11y.missing_viewport", "error", "a11y", "head",
			"Missing <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">.",
			nil,
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R1",
				Summary:   "Insert responsive viewport meta tag into <head>",
				PatchPreview: map[string]any{
					"insert_before": "</head>",
					"new_text":      `<meta name="viewport" content="width=device-width, initial-scale=1">`,
				},
			})
	}

	// --- TYPOGRAPHY (3 rules) ---
	// 11. typography.cjk_orphan_punctuation
	if m := cjkOrphanPunctRe.FindString(rawHTML); m != "" {
		add("typography.cjk_orphan_punctuation", "warn", "typography", "body",
			"Detected CJK orphan punctuation starting a line; keep punctuation bound to preceding characters.",
			map[string]any{"match": strings.TrimSpace(m)},
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R1",
				Summary:   "Remove line break before CJK punctuation",
				PatchPreview: map[string]any{
					"old_text": m,
					"new_text": strings.TrimSpace(strings.ReplaceAll(m, "<br>", "")),
				},
			})
	}

	// 12. typography.font_fallback
	for _, m := range cssFontFamilyRe.FindAllStringSubmatch(rawHTML, 32) {
		val := strings.TrimSpace(m[1])
		if val == "" || strings.HasPrefix(strings.ToLower(val), "var(") || strings.EqualFold(val, "inherit") {
			continue
		}
		lower := strings.ToLower(val)
		hasFallback := false
		for _, g := range []string{"sans-serif", "serif", "monospace", "system-ui", "ui-sans-serif", "ui-monospace"} {
			if strings.Contains(lower, g) {
				hasFallback = true
				break
			}
		}
		if !hasFallback {
			add("typography.font_fallback", "warn", "typography", "style",
				fmt.Sprintf("font-family %q lacks a generic fallback family (sans-serif/serif/monospace).", truncateLintSnippet(val, 48)),
				map[string]any{"font_family": truncateLintSnippet(val, 64)},
				&domain.DesignLintAutoFix{
					Supported: true,
					RiskLevel: "R1",
					Summary:   "Append generic sans-serif fallback to font-family",
					PatchPreview: map[string]any{
						"old_text": val,
						"new_text": val + ", -apple-system, BlinkMacSystemFont, sans-serif",
					},
				})
			break
		}
	}

	// 13. typography.tiny_body_text
	for _, m := range tinyFontSizeRe.FindAllStringSubmatch(rawHTML, 32) {
		px, err := strconv.ParseFloat(m[1], 64)
		if err == nil && px > 0 && px < 12 {
			add("typography.tiny_body_text", "warn", "typography", "style",
				fmt.Sprintf("Found font-size %.0fpx (< 12px readability floor).", px),
				map[string]any{"font_size_px": px},
				&domain.DesignLintAutoFix{
					Supported: true,
					RiskLevel: "R1",
					Summary:   "Raise tiny font-size to at least 12px",
					PatchPreview: map[string]any{
						"old_text": m[0],
						"new_text": "font-size: 12px",
					},
				})
			break
		}
	}

	// --- LAYOUT (3 rules) ---
	// 14. layout.horizontal_overflow
	if obs != nil && obs.HorizontalOverflow {
		sel := "body"
		if len(obs.OverflowSelectors) > 0 {
			sel = obs.OverflowSelectors[0]
		}
		add("layout.horizontal_overflow", "error", "layout", sel,
			fmt.Sprintf("Live rendered horizontal overflow detected (scrollWidth=%d > viewportWidth=%d).", obs.ScrollWidth, obs.ViewportWidth),
			map[string]any{"scroll_width": obs.ScrollWidth, "viewport_width": obs.ViewportWidth},
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R2",
				Summary:   "Constrain overflowing container with max-width: 100% and box-sizing: border-box",
				PatchPreview: map[string]any{
					"selector":  sel,
					"css_patch": "max-width: 100%; box-sizing: border-box; overflow-x: clip;",
				},
			})
	} else if m := fixedWideWidthRe.FindString(rawHTML); m != "" && !strings.Contains(strings.ToLower(rawHTML), "max-width: 100%") {
		add("layout.horizontal_overflow", "error", "layout", "style",
			fmt.Sprintf("Fixed wide container (%s) without max-width: 100%% risks horizontal overflow.", m),
			map[string]any{"match": m},
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R2",
				Summary:   "Add max-width: 100% to fixed wide container",
				PatchPreview: map[string]any{
					"old_text": m,
					"new_text": m + "; max-width: 100%",
				},
			})
	}

	// 15. layout.excessive_nesting
	if maxDepth := maxHTMLNestingDepth(rawHTML); maxDepth > 12 {
		add("layout.excessive_nesting", "warn", "layout", "dom",
			fmt.Sprintf("Excessive DOM nesting depth (%d levels > 12); flatten wrapper divs for maintainability.", maxDepth),
			map[string]any{"max_depth": maxDepth, "limit": 12},
			nil)
	}

	// 16. layout.mixed_sibling_radius
	distinctRadii := map[int]bool{}
	for _, m := range cssBorderRadiusRe.FindAllStringSubmatch(rawHTML, 64) {
		v, err := strconv.ParseFloat(strings.TrimSuffix(strings.ToLower(m[1]), "px"), 64)
		if err == nil && v > 0 && v < 100 {
			distinctRadii[int(v)] = true
		}
	}
	if len(distinctRadii) >= 4 {
		vals := make([]int, 0, len(distinctRadii))
		for r := range distinctRadii {
			vals = append(vals, r)
		}
		sort.Ints(vals)
		add("layout.mixed_sibling_radius", "warn", "layout", "style",
			fmt.Sprintf("Found %d distinct non-pill border-radius values (%v px); consolidate to design system radius tokens.", len(vals), vals),
			map[string]any{"distinct_radii_px": vals},
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R1",
				Summary:   "Standardize border-radius values to var(--ds-radius-md)",
				PatchPreview: map[string]any{
					"css_token": "var(--ds-radius-md)",
				},
			})
	}

	// --- BRAND (1 rule) ---
	// 17. brand.off_palette_hex
	if ds != nil && len(ds.Tokens.Colors) > 0 {
		palette := map[string]bool{"#FFFFFF": true, "#000000": true}
		for _, hx := range ds.Tokens.Colors {
			if norm := normalizeHex(hx); norm != "" {
				palette[norm] = true
			}
		}
		// Where a tweak begins is no colour of the page, nor is what a design system writes into :root.
		stripped := rootBlockRe.ReplaceAllString(tweaksCommentRe.ReplaceAllString(rawHTML, ""), "")
		offSet := map[string]bool{}
		for _, hx := range hexColorRe.FindAllString(stripped, -1) {
			norm := normalizeHex(hx)
			if norm != "" && !palette[norm] {
				offSet[norm] = true
			}
		}
		if len(offSet) > 0 {
			offList := make([]string, 0, len(offSet))
			for h := range offSet {
				offList = append(offList, h)
			}
			sort.Strings(offList)
			add("brand.off_palette_hex", "warn", "brand", "style",
				fmt.Sprintf("Found %d hardcoded off-palette hex color(s) (%s); reference var(--ds-*) tokens instead.", len(offList), strings.Join(offList[:minInt(len(offList), 4)], ", ")),
				map[string]any{"off_palette_hex": offList},
				&domain.DesignLintAutoFix{
					Supported: true,
					RiskLevel: "R1",
					Summary:   "Replace hardcoded hex with nearest var(--ds-*) token",
					PatchPreview: map[string]any{
						"old_text": offList[0],
						"new_text": "var(--ds-accent)",
					},
				})
		}
	}

	// --- STATES (1 rule) ---
	// 18. states.missing_empty_error
	hasEmpty := strings.Contains(rawHTML, `data-weft-state="empty"`) || strings.Contains(rawHTML, `data-weft-state='empty'`)
	hasError := strings.Contains(rawHTML, `data-weft-state="error"`) || strings.Contains(rawHTML, `data-weft-state='error'`)
	for _, st := range sc.States {
		ls := strings.ToLower(strings.TrimSpace(st))
		if ls == "empty" {
			hasEmpty = true
		}
		if ls == "error" {
			hasError = true
		}
	}
	// A slide, a poster or a sum fetches nothing, so there is nothing to be empty or to fail.
	fetches := p.ArtifactKind == "" || p.ArtifactKind == domain.ArtifactPrototype
	if fetches && (!hasEmpty || !hasError) {
		missing := []string{}
		if !hasEmpty {
			missing = append(missing, "empty")
		}
		if !hasError {
			missing = append(missing, "error")
		}
		add("states.missing_empty_error", "warn", "states", "body",
			fmt.Sprintf("Screen is missing explicit interactive state view(s): %s.", strings.Join(missing, ", ")),
			map[string]any{"missing_states": missing},
			&domain.DesignLintAutoFix{
				Supported: true,
				RiskLevel: "R2",
				Summary:   "Scaffold data-weft-state empty/error view containers",
				PatchPreview: map[string]any{
					"missing_states": missing,
				},
			})
	}

	// Score & deterministic pass/fail gate.
	score := 10.0
	detErrors := 0
	for _, iss := range issues {
		switch iss.Severity {
		case "error":
			detErrors++
			score -= 1.5
		case "warn":
			score -= 0.5
		case "info":
			score -= 0.15
		}
	}
	if score < 0 {
		score = 0
	}
	score = round2(score)
	passed := detErrors == 0 && score >= 6.0

	targetID := firstNonEmpty(sc.ID, p.ID, "screen")
	rev := fmt.Sprintf("%d", sc.Revision)
	if issues == nil {
		issues = []domain.DesignLintIssue{}
	}

	return domain.DesignLintReport{
		Schema:         domain.SchemaDesignLintV1,
		Domain:         "weft.prototype",
		TargetID:       targetID,
		Revision:       rev,
		Deterministic:  true,
		CompositeScore: score,
		Passed:         passed,
		Issues:         issues,
	}
}

// AttachAdvisoryIssues appends optional VLM/LLM advisory suggestions to a deterministic report.
// By contract, advisory issues NEVER mutate Passed, CompositeScore, or Deterministic.
func AttachAdvisoryIssues(rep domain.DesignLintReport, advisory []domain.DesignLintIssue) domain.DesignLintReport {
	out := rep
	out.Issues = make([]domain.DesignLintIssue, 0, len(rep.Issues)+len(advisory))
	out.Issues = append(out.Issues, rep.Issues...)
	for i, adv := range advisory {
		adv.Channel = "advisory"
		if strings.TrimSpace(adv.IssueID) == "" {
			adv.IssueID = fmt.Sprintf("adv-%s-%02d", firstNonEmpty(adv.RuleID, "note"), i+1)
		}
		out.Issues = append(out.Issues, adv)
	}
	return out
}

func maxHTMLNestingDepth(rawHTML string) int {
	depth := 0
	maxDepth := 0
	for _, m := range htmlTagTokenRe.FindAllStringSubmatch(rawHTML, -1) {
		closing := m[1] == "/"
		tag := strings.ToLower(m[2])
		attrs := m[3]
		if htmlVoidTags[tag] || strings.HasSuffix(strings.TrimSpace(attrs), "/") {
			continue
		}
		if closing {
			if depth > 0 {
				depth--
			}
		} else {
			depth++
			if depth > maxDepth {
				maxDepth = depth
			}
		}
	}
	return maxDepth
}

func truncateLintSnippet(s string, maxLen int) string {
	s = strings.Join(strings.Fields(strings.TrimSpace(s)), " ")
	if len(s) > maxLen {
		return s[:maxLen] + "..."
	}
	return s
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
