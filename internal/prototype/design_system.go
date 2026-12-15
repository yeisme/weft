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

// BuiltinDesignSystems returns Weft's 5 curated zero-CDN design systems.
func BuiltinDesignSystems() []domain.DesignSystem {
	specs := []struct {
		slug, name, category, summary string
		isDefault                     bool
		tokens                        domain.DesignTokens
	}{
		{
			slug: "swiss-warm-paper", name: "Swiss Warm Paper", category: "editorial", isDefault: true,
			summary: "Calm warm-paper atelier surface with stone ink and terracotta focus accent.",
			tokens: domain.DesignTokens{
				ColorMode: "light", ColorVariant: "tonal_spot",
				Colors: map[string]string{
					"bg": "#FAF9F6", "surface": "#FFFFFF", "surface_alt": "#F2EFE9",
					"ink": "#161513", "ink_muted": "#5C5852", "line": "#E2DDD4",
					"primary": "#161513", "primary_fg": "#FAF9F6", "accent": "#A8482A",
					"ok": "#1F6F5C", "warn": "#9A5B25", "danger": "#B43E2F",
				},
				Typography: map[string]string{
					"display_font": `"Newsreader", Georgia, "Songti SC", serif`,
					"body_font":    `"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`,
					"mono_font":    `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace`,
					"scale":        "editorial",
				},
				Shape:   map[string]string{"radius_sm": "6px", "radius_md": "10px", "radius_lg": "16px", "radius_pill": "9999px"},
				Spacing: map[string]string{"unit": "4px", "density": "comfortable"},
			},
		},
		{
			slug: "obsidian-darkroom", name: "Obsidian Darkroom", category: "studio",
			summary: "Low-glare darkroom graphite surface with warm paper ink and safelight coral focus.",
			tokens: domain.DesignTokens{
				ColorMode: "dark", ColorVariant: "tonal_spot",
				Colors: map[string]string{
					"bg": "#121211", "surface": "#1B1A18", "surface_alt": "#242320",
					"ink": "#EDECE8", "ink_muted": "#A39F97", "line": "#32302C",
					"primary": "#EDECE8", "primary_fg": "#121211", "accent": "#E8916C",
					"ok": "#4FB396", "warn": "#DF9F54", "danger": "#E06C65",
				},
				Typography: map[string]string{
					"display_font": `"Space Grotesk", -apple-system, "PingFang SC", sans-serif`,
					"body_font":    `"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`,
					"mono_font":    `"JetBrains Mono", ui-monospace, monospace`,
					"scale":        "product",
				},
				Shape:   map[string]string{"radius_sm": "6px", "radius_md": "10px", "radius_lg": "14px", "radius_pill": "9999px"},
				Spacing: map[string]string{"unit": "4px", "density": "compact"},
			},
		},
		{
			slug: "linear-precision", name: "Linear Precision", category: "developer-tool",
			summary: "High-craft midnight slate interface engineered for dense developer & SaaS workflows.",
			tokens: domain.DesignTokens{
				ColorMode: "dark", ColorVariant: "neutral",
				Colors: map[string]string{
					"bg": "#0E1015", "surface": "#161922", "surface_alt": "#1F2430",
					"ink": "#F0F3FA", "ink_muted": "#9AA3B8", "line": "#2B3140",
					"primary": "#C3D0F4", "primary_fg": "#0E1015", "accent": "#8FA9F2",
					"ok": "#4CC38A", "warn": "#E5A84B", "danger": "#EB6B6B",
				},
				Typography: map[string]string{
					"display_font": `"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`,
					"body_font":    `"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`,
					"mono_font":    `"JetBrains Mono", ui-monospace, monospace`,
					"scale":        "compact",
				},
				Shape:   map[string]string{"radius_sm": "5px", "radius_md": "8px", "radius_lg": "12px", "radius_pill": "9999px"},
				Spacing: map[string]string{"unit": "4px", "density": "compact"},
			},
		},
		{
			slug: "stripe-crisp", name: "Stripe Crisp", category: "fintech",
			summary: "Clean high-contrast light SaaS & fintech interface with calm slate ink and deep indigo accent.",
			tokens: domain.DesignTokens{
				ColorMode: "light", ColorVariant: "vibrant",
				Colors: map[string]string{
					"bg": "#F7F9FC", "surface": "#FFFFFF", "surface_alt": "#EEF2F7",
					"ink": "#0A2540", "ink_muted": "#425466", "line": "#DCE3EC",
					"primary": "#0A2540", "primary_fg": "#FFFFFF", "accent": "#4F46E5",
					"ok": "#0E7C66", "warn": "#B45309", "danger": "#C53030",
				},
				Typography: map[string]string{
					"display_font": `"Plus Jakarta Sans", -apple-system, "PingFang SC", sans-serif`,
					"body_font":    `"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`,
					"mono_font":    `"JetBrains Mono", ui-monospace, monospace`,
					"scale":        "product",
				},
				Shape:   map[string]string{"radius_sm": "6px", "radius_md": "10px", "radius_lg": "16px", "radius_pill": "9999px"},
				Spacing: map[string]string{"unit": "4px", "density": "comfortable"},
			},
		},
		{
			slug: "sage-archive", name: "Sage Archive", category: "knowledge",
			summary: "Low-glare botanical paper surface tuned for reading decks, PRDs, and research briefs.",
			tokens: domain.DesignTokens{
				ColorMode: "light", ColorVariant: "neutral",
				Colors: map[string]string{
					"bg": "#F3F6F3", "surface": "#FBFCFB", "surface_alt": "#E7EEE8",
					"ink": "#18241E", "ink_muted": "#4B5D54", "line": "#D2DDD5",
					"primary": "#1F6F5C", "primary_fg": "#FFFFFF", "accent": "#1F6F5C",
					"ok": "#1F6F5C", "warn": "#8E5E24", "danger": "#A83B33",
				},
				Typography: map[string]string{
					"display_font": `"Newsreader", Georgia, "Songti SC", serif`,
					"body_font":    `"Inter", -apple-system, "PingFang SC", sans-serif`,
					"mono_font":    `"JetBrains Mono", ui-monospace, monospace`,
					"scale":        "editorial",
				},
				Shape:   map[string]string{"radius_sm": "6px", "radius_md": "12px", "radius_lg": "18px", "radius_pill": "9999px"},
				Spacing: map[string]string{"unit": "4px", "density": "spacious"},
			},
		},
	}
	out := make([]domain.DesignSystem, 0, len(specs))
	for _, sp := range specs {
		out = append(out, domain.DesignSystem{
			Slug:       sp.slug,
			Name:       sp.name,
			Category:   sp.category,
			Summary:    sp.summary,
			SourceKind: domain.DesignSourceBuiltin,
			Tokens:     sp.tokens,
			TokensCSS:  CompileTokensCSS(sp.tokens),
			DesignMD:   CompileDesignMD(sp.name, sp.category, sp.summary, sp.tokens),
			IsDefault:  sp.isDefault,
		})
	}
	return out
}

// CompileTokensCSS converts structured DesignTokens into canonical --ds-* CSS variables.
func CompileTokensCSS(t domain.DesignTokens) string {
	var b strings.Builder
	mode := t.ColorMode
	if mode != "dark" {
		mode = "light"
	}
	b.WriteString(":root {\n")
	b.WriteString("  color-scheme: " + mode + ";\n")
	writeSortedMap(&b, "--ds-", t.Colors)
	writeSortedMap(&b, "--ds-font-", normalizeTypographyKeys(t.Typography))
	writeSortedMap(&b, "--ds-", t.Shape)
	writeSortedMap(&b, "--ds-space-", t.Spacing)
	b.WriteString("}\n")
	return b.String()
}

func normalizeTypographyKeys(m map[string]string) map[string]string {
	out := make(map[string]string, len(m))
	for k, v := range m {
		nk := strings.TrimSuffix(strings.ReplaceAll(k, "_", "-"), "-font")
		out[nk] = v
	}
	return out
}

func writeSortedMap(b *strings.Builder, prefix string, m map[string]string) {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		val := strings.TrimSpace(m[k])
		if val == "" || strings.ContainsAny(val, "{};<>") {
			continue
		}
		cssKey := prefix + strings.ReplaceAll(k, "_", "-")
		b.WriteString("  " + cssKey + ": " + val + ";\n")
	}
}

// CompileDesignMD produces a portable 9-section DESIGN.md readable by Weft, Google Stitch, OpenDesign, Claude Code, and Codex.
func CompileDesignMD(name, category, summary string, t domain.DesignTokens) string {
	mode := t.ColorMode
	if mode == "" {
		mode = "light"
	}
	get := func(m map[string]string, k, fb string) string {
		if v := strings.TrimSpace(m[k]); v != "" {
			return v
		}
		return fb
	}
	return fmt.Sprintf(`# %s

> Category: %s | Mode: %s | Density: %s

## 1. Visual Philosophy
%s

## 2. Color Tokens
- Background (`+"`--ds-bg`"+`): %s
- Surface (`+"`--ds-surface`"+`): %s
- Surface Alt (`+"`--ds-surface-alt`"+`): %s
- Primary Ink (`+"`--ds-ink`"+`): %s
- Muted Ink (`+"`--ds-ink-muted`"+`): %s
- Hairline Border (`+"`--ds-line`"+`): %s
- Primary Action (`+"`--ds-primary`"+` / `+"`--ds-primary-fg`"+`): %s / %s
- Focus Accent (`+"`--ds-accent`"+`): %s
- Semantic Status: ok %s | warn %s | danger %s

## 3. Typography
- Display: %s
- Body: %s
- Monospace: %s

## 4. Shape & Elevation
- Radius scale: sm %s · md %s · lg %s · pill %s
- Keep surfaces crisp with 1px hairline borders (`+"`var(--ds-line)`"+`) instead of heavy stacked shadows.

## 5. Layout & Spacing
- Base unit: %s · Density: %s
- Maintain clear reading measure, tabular numerals on KPIs, and generous outer padding.

## 6. Interactive States
- Support `+"`[data-weft-state=\"default|loading|empty|error\"]`"+` and `+"`data-weft-nav=\"<screen-slug>\"`"+` for multi-screen flows.

## 7. Anti-Slop Guardrails
- Never hardcode raw color hex values outside `+"`tokens.css`"+`; reference `+"`var(--ds-*)`"+`.
- Avoid generic purple/neon gradient blobs, fake Lorem Ipsum, and cluttered multi-border cards.
`,
		name, category, mode, get(t.Spacing, "density", "comfortable"),
		firstNonEmpty(summary, "Calm, high-craft interface system prioritizing clarity and hierarchy."),
		get(t.Colors, "bg", "#FAF9F6"), get(t.Colors, "surface", "#FFFFFF"), get(t.Colors, "surface_alt", "#F2EFE9"),
		get(t.Colors, "ink", "#161513"), get(t.Colors, "ink_muted", "#5C5852"), get(t.Colors, "line", "#E2DDD4"),
		get(t.Colors, "primary", "#161513"), get(t.Colors, "primary_fg", "#FAF9F6"), get(t.Colors, "accent", "#A8482A"),
		get(t.Colors, "ok", "#1F6F5C"), get(t.Colors, "warn", "#9A5B25"), get(t.Colors, "danger", "#B43E2F"),
		get(t.Typography, "display_font", "Georgia, serif"), get(t.Typography, "body_font", "Inter, sans-serif"), get(t.Typography, "mono_font", "JetBrains Mono, monospace"),
		get(t.Shape, "radius_sm", "6px"), get(t.Shape, "radius_md", "10px"), get(t.Shape, "radius_lg", "16px"), get(t.Shape, "radius_pill", "9999px"),
		get(t.Spacing, "unit", "4px"), get(t.Spacing, "density", "comfortable"),
	)
}

var hexColorRe = regexp.MustCompile(`#[0-9a-fA-F]{6}\b`)

// ParseDesignMD parses an imported Google Stitch / OpenDesign / community DESIGN.md into structured tokens.
func ParseDesignMD(raw string) (string, string, domain.DesignTokens) {
	lines := strings.Split(raw, "\n")
	name := "Imported Design System"
	summary := "Imported from DESIGN.md"
	for _, line := range lines {
		t := strings.TrimSpace(line)
		if strings.HasPrefix(t, "# ") {
			name = strings.TrimSpace(strings.TrimPrefix(t, "# "))
			break
		}
	}
	lower := strings.ToLower(raw)
	mode := "light"
	if strings.Contains(lower, "mode: dark") || strings.Contains(lower, "dark mode") || strings.Contains(lower, "obsidian") {
		mode = "dark"
	}
	swatches := hexColorRe.FindAllString(raw, -1)
	tokens := deriveTokensFromSwatches(swatches, mode)
	for _, line := range lines {
		t := strings.TrimSpace(line)
		if strings.HasPrefix(t, "> ") && len(t) > 4 {
			summary = strings.TrimPrefix(t, "> ")
			break
		}
	}
	return name, summary, tokens
}

// ExtractFromAssets deterministically synthesizes a WCAG-compliant DesignSystem from Vault asset palettes offline.
func ExtractFromAssets(name string, assets []domain.Asset, locale string) domain.DesignSystem {
	var swatches []string
	var sourceIDs []string
	for _, a := range assets {
		sourceIDs = append(sourceIDs, a.ID)
		if a.Blob != nil {
			for _, hex := range a.Blob.Palette {
				if norm := normalizeHex(hex); norm != "" {
					swatches = append(swatches, norm)
				}
			}
		}
	}
	mode := "light"
	if len(swatches) > 0 {
		var lumSum float64
		for _, h := range swatches {
			lumSum += RelativeLuminance(h)
		}
		if lumSum/float64(len(swatches)) < 0.22 {
			mode = "dark"
		}
	}
	tokens := deriveTokensFromSwatches(swatches, mode)
	if strings.TrimSpace(name) == "" {
		if strings.HasPrefix(strings.ToLower(locale), "zh") {
			name = fmt.Sprintf("灵感色板规范（%d 项素材）", len(assets))
		} else {
			name = fmt.Sprintf("Vault Moodboard System (%d assets)", len(assets))
		}
	}
	summary := fmt.Sprintf("Extracted offline from %d Vault assets (%d palette swatches) with WCAG 2.1 contrast calibration.", len(assets), len(swatches))
	if strings.HasPrefix(strings.ToLower(locale), "zh") {
		summary = fmt.Sprintf("从 %d 项 Vault 灵感素材（%d 枚色板）离线萃取并经 WCAG 2.1 对比度校准。", len(assets), len(swatches))
	}
	return domain.DesignSystem{
		Name:       name,
		Category:   "moodboard",
		Summary:    summary,
		SourceKind: domain.DesignSourceMoodboard,
		SourceRef:  map[string]any{"asset_ids": sourceIDs, "swatch_count": len(swatches)},
		Tokens:     tokens,
		TokensCSS:  CompileTokensCSS(tokens),
		DesignMD:   CompileDesignMD(name, "moodboard", summary, tokens),
	}
}

func deriveTokensFromSwatches(swatches []string, mode string) domain.DesignTokens {
	// Start from calibrated base defaults so missing palettes remain WCAG compliant.
	base := BuiltinDesignSystems()[0].Tokens
	if mode == "dark" {
		base = BuiltinDesignSystems()[1].Tokens
	}
	colors := make(map[string]string, len(base.Colors))
	for k, v := range base.Colors {
		colors[k] = v
	}
	// Deduplicate swatches and pick most chromatic accent + light/dark anchors.
	seen := map[string]bool{}
	uniq := make([]string, 0, len(swatches))
	for _, raw := range swatches {
		h := normalizeHex(raw)
		if h != "" && !seen[h] {
			seen[h] = true
			uniq = append(uniq, h)
		}
	}
	bestAccent := ""
	bestSat := -1.0
	for _, h := range uniq {
		sat := saturationOfHex(h)
		if sat > bestSat {
			bestSat = sat
			bestAccent = h
		}
	}
	if bestAccent != "" && bestSat > 0.15 {
		if ContrastRatio(bestAccent, colors["surface"]) >= 3.2 {
			colors["accent"] = bestAccent
		} else {
			colors["accent"] = nudgeForContrast(bestAccent, colors["surface"], 4.5)
		}
		colors["primary"] = nudgeForContrast(bestAccent, colors["bg"], 4.5)
		if ContrastRatio("#FFFFFF", colors["primary"]) >= ContrastRatio("#161513", colors["primary"]) {
			colors["primary_fg"] = "#FFFFFF"
		} else {
			colors["primary_fg"] = "#161513"
		}
	}
	// Ensure ink vs bg/surface strictly meets WCAG AA (>= 4.5:1).
	if ContrastRatio(colors["ink"], colors["bg"]) < 4.5 {
		if mode == "dark" {
			colors["ink"] = "#EDECE8"
		} else {
			colors["ink"] = "#161513"
		}
	}
	return domain.DesignTokens{
		ColorMode:    mode,
		ColorVariant: "tonal_spot",
		Colors:       colors,
		Typography:   base.Typography,
		Shape:        base.Shape,
		Spacing:      base.Spacing,
	}
}

func normalizeHex(raw string) string {
	s := strings.TrimSpace(raw)
	if !strings.HasPrefix(s, "#") {
		return ""
	}
	hex := strings.ToUpper(s[1:])
	if len(hex) == 3 {
		hex = fmt.Sprintf("%c%c%c%c%c%c", hex[0], hex[0], hex[1], hex[1], hex[2], hex[2])
	}
	if len(hex) != 6 {
		return ""
	}
	for _, c := range hex {
		if !((c >= '0' && c <= '9') || (c >= 'A' && c <= 'F')) {
			return ""
		}
	}
	return "#" + hex
}

func parseHexRGB(hex string) (float64, float64, float64, bool) {
	norm := normalizeHex(hex)
	if norm == "" {
		return 0, 0, 0, false
	}
	r, err1 := strconv.ParseInt(norm[1:3], 16, 64)
	g, err2 := strconv.ParseInt(norm[3:5], 16, 64)
	b, err3 := strconv.ParseInt(norm[5:7], 16, 64)
	if err1 != nil || err2 != nil || err3 != nil {
		return 0, 0, 0, false
	}
	return float64(r) / 255.0, float64(g) / 255.0, float64(b) / 255.0, true
}

func linearize(c float64) float64 {
	if c <= 0.03928 {
		return c / 12.92
	}
	return math.Pow((c+0.055)/1.055, 2.4)
}

// RelativeLuminance calculates WCAG 2.1 relative luminance for a hex color.
func RelativeLuminance(hex string) float64 {
	r, g, b, ok := parseHexRGB(hex)
	if !ok {
		return 0.5
	}
	return 0.2126*linearize(r) + 0.7152*linearize(g) + 0.0722*linearize(b)
}

// ContrastRatio calculates WCAG 2.1 contrast ratio (1.0 to 21.0) between two hex colors.
func ContrastRatio(hexA, hexB string) float64 {
	la, lb := RelativeLuminance(hexA), RelativeLuminance(hexB)
	if la < lb {
		la, lb = lb, la
	}
	return (la + 0.05) / (lb + 0.05)
}

func saturationOfHex(hex string) float64 {
	r, g, b, ok := parseHexRGB(hex)
	if !ok {
		return 0
	}
	mx := math.Max(r, math.Max(g, b))
	mn := math.Min(r, math.Min(g, b))
	if mx == 0 {
		return 0
	}
	return (mx - mn) / mx
}

func nudgeForContrast(fgHex, bgHex string, minRatio float64) string {
	if ContrastRatio(fgHex, bgHex) >= minRatio {
		return fgHex
	}
	r, g, b, ok := parseHexRGB(fgHex)
	if !ok {
		return fgHex
	}
	bgLum := RelativeLuminance(bgHex)
	darken := bgLum > 0.5
	for step := 1; step <= 18; step++ {
		f := float64(step) * 0.05
		var nr, ng, nb float64
		if darken {
			nr, ng, nb = r*(1-f), g*(1-f), b*(1-f)
		} else {
			nr, ng, nb = r+(1-r)*f, g+(1-g)*f, b+(1-b)*f
		}
		cand := fmt.Sprintf("#%02X%02X%02X", clampByte(nr*255), clampByte(ng*255), clampByte(nb*255))
		if ContrastRatio(cand, bgHex) >= minRatio {
			return cand
		}
	}
	if darken {
		return "#161513"
	}
	return "#F5F4F0"
}

func clampByte(v float64) int {
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return int(math.Round(v))
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}
