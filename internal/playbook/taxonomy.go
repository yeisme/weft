package playbook

import (
	"context"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

// BuiltinTagAliases returns the curated bilingual synonym map into Weft's 6 designer namespaces.
func BuiltinTagAliases() []domain.TagAlias {
	pairs := [][3]string{
		{"定价页", "feature:pricing", "zh-CN"},
		{"价格表", "feature:pricing", "zh-CN"},
		{"pricing-page", "feature:pricing", "en"},
		{"pricing", "feature:pricing", "en"},
		{"引导页", "feature:onboarding", "zh-CN"},
		{"新手引导", "feature:onboarding", "zh-CN"},
		{"onboarding", "feature:onboarding", "en"},
		{"登录注册", "feature:auth", "zh-CN"},
		{"login", "feature:auth", "en"},
		{"结账流", "feature:checkout", "zh-CN"},
		{"checkout", "feature:checkout", "en"},
		{"仪表盘", "feature:dashboard", "zh-CN"},
		{"dashboard", "feature:dashboard", "en"},
		{"落地页", "feature:landing", "zh-CN"},
		{"landing-page", "feature:landing", "en"},
		{"命令面板", "pattern:command-palette", "zh-CN"},
		{"cmdk", "pattern:command-palette", "en"},
		{"分屏抽屉", "pattern:split-drawer", "zh-CN"},
		{"便当网格", "pattern:bento-grid", "zh-CN"},
		{"bento", "pattern:bento-grid", "en"},
		{"数据表格", "component:data-table", "zh-CN"},
		{"筛选栏", "component:filter-bar", "zh-CN"},
		{"瑞士网格", "style:swiss-editorial", "zh-CN"},
		{"编辑感", "style:swiss-editorial", "zh-CN"},
		{"暗房风格", "style:obsidian-darkroom", "zh-CN"},
		{"金融科技", "domain:fintech", "zh-CN"},
		{"fintech", "domain:fintech", "en"},
		{"saas", "domain:saas", "en"},
		{"桌面端", "platform:desktop", "zh-CN"},
		{"移动端", "platform:mobile", "zh-CN"},
		{"演示文稿", "platform:deck", "zh-CN"},
	}
	out := make([]domain.TagAlias, 0, len(pairs))
	for _, p := range pairs {
		out = append(out, domain.TagAlias{AliasKey: p[0], CanonicalKey: p[1], Locale: p[2]})
	}
	return out
}

// BuiltinPromptRecipes returns starter SQLite prompt recipes replacing localStorage-only prompts.
func BuiltinPromptRecipes() []domain.PromptRecipe {
	return []domain.PromptRecipe{
		{
			Slug:         "saas-multi-screen-flow",
			Title:        "SaaS Multi-Screen Prototype Flow",
			Summary:      "Generate a cohesive desktop workspace + upgrade flow constrained by DESIGN.md.",
			Category:     domain.PromptCatPrototype,
			TemplateBody: "Design a calm, high-craft {{product_type}} workspace for {{target_persona}} focused on {{core_job}}. Use density={{density}} and include clickable navigation between overview and pricing screens.",
			Variables: []domain.PromptVariable{
				{Name: "product_type", Label: "Product Type", Default: "B2B SaaS"},
				{Name: "target_persona", Label: "Target Persona", Default: "Product Designers"},
				{Name: "core_job", Label: "Core Job", Default: "organizing visual research and prototypes"},
				{Name: "density", Label: "Density", Default: "comfortable", Options: []string{"compact", "comfortable", "spacious"}},
			},
			NegativeConstraints: "No generic neon purple gradients, no Lorem Ipsum, no nested double-border cards.",
			TargetSurface:       "prototype",
			SourceKind:          domain.PromptSourceBuiltin,
			Tags:                []string{"feature:dashboard", "style:swiss-editorial", "platform:desktop"},
			Rating:              5,
			Visibility:          domain.PlaybookShareable,
		},
		{
			Slug:         "editorial-pitch-deck",
			Title:        "Editorial Magazine Pitch Deck",
			Summary:      "Structure research findings and metrics into a crisp 16:9 interactive deck.",
			Category:     domain.PromptCatDeck,
			TemplateBody: "Build an editorial 16:9 presentation deck pitching {{topic}} to {{audience}}. Highlight key metric {{headline_metric}} with restrained Swiss typography.",
			Variables: []domain.PromptVariable{
				{Name: "topic", Label: "Topic", Default: "Q3 Product Prototype Initiative"},
				{Name: "audience", Label: "Audience", Default: "Product Leadership"},
				{Name: "headline_metric", Label: "Headline Metric", Default: "4.8x faster validation"},
			},
			NegativeConstraints: "Max 45 words per slide; no clipart or crowded bullet walls.",
			TargetSurface:       "deck",
			SourceKind:          domain.PromptSourceBuiltin,
			Tags:                []string{"platform:deck", "style:swiss-editorial"},
			Rating:              5,
			Visibility:          domain.PlaybookShareable,
		},
		{
			Slug:         "ux-pattern-teardown",
			Title:        "Competitor UX Feature Teardown",
			Summary:      "Extract user flow, edge states, and acceptance criteria from reference screens.",
			Category:     domain.PromptCatCritique,
			TemplateBody: "Deconstruct the {{feature_name}} experience for {{domain_name}} into: 1) step-by-step user flow, 2) default/loading/empty/error states, 3) layout hierarchy, and 4) engineering acceptance checklist.",
			Variables: []domain.PromptVariable{
				{Name: "feature_name", Label: "Feature", Default: "Pricing & Plan Switcher"},
				{Name: "domain_name", Label: "Domain", Default: "Developer SaaS"},
			},
			NegativeConstraints: "Avoid generic praise; cite concrete interaction states and constraints.",
			TargetSurface:       "agent_chat",
			SourceKind:          domain.PromptSourceBuiltin,
			Tags:                []string{"feature:pricing", "domain:saas"},
			Rating:              4,
			Visibility:          domain.PlaybookShareable,
		},
	}
}

// BuiltinPatternCards returns starter reusable feature/interaction pattern cards.
func BuiltinPatternCards() []domain.PatternCard {
	return []domain.PatternCard{
		{
			Slug:    "pricing-cadence-matrix",
			Title:   "Pricing Cadence Toggle & 3-Tier Matrix",
			Summary: "Annual/monthly switch paired with 3 calm hairline cards and one accented recommended tier.",
			UserFlow: []string{
				"Toggle Monthly vs Annual billing cadence with clear savings badge",
				"Scan 3 aligned tiers with tabular numerals and concise bulleted deliverables",
				"Trigger primary CTA straight into onboarding or plan confirmation",
			},
			StatesMatrix: map[string]string{
				"default": "Annual pre-selected; middle tier highlighted with 1px var(--ds-accent) border",
				"loading": "Price numbers show neutral skeleton bars without shifting card height",
				"empty":   "Fallback to single-tier contact CTA when regional pricing unavailable",
				"error":   "Inline calm error strip with retry action; keep selected cadence",
			},
			LayoutNotesMD: "Keep equal card heights, 1px hairline borders (`var(--ds-line)`), and `font-variant-numeric: tabular-nums` on every price figure.",
			Acceptance: []string{
				"Keyboard toggle updates all tier prices in <16ms",
				"WCAG AA contrast >= 4.5:1 on accent CTA and muted text",
				"Zero horizontal overflow at 390px mobile viewport",
			},
			Tags:       []string{"feature:pricing", "pattern:bento-grid", "domain:saas", "platform:desktop"},
			Rating:     5,
			Visibility: domain.PlaybookShareable,
		},
		{
			Slug:    "calm-command-palette",
			Title:   "Two-Pane Command Palette (⌘K)",
			Summary: "Instant keyboard launcher pairing grouped search results with a right-hand live preview pane.",
			UserFlow: []string{
				"Invoke with ⌘K or / from anywhere outside text inputs",
				"Filter across Assets, Patterns, Prompts, and Prototypes with ↑/↓",
				"Press Enter to jump or insert directly without leaving flow",
			},
			StatesMatrix: map[string]string{
				"default": "Recent items and quick actions pre-populated before typing",
				"loading": "Subtle inline spinner inside input capsule without clearing results",
				"empty":   "Actionable empty state offering direct Quick-Create shortcut",
				"error":   "Graceful fallback to local cached navigation items",
			},
			LayoutNotesMD: "Cap width at 640px, clamp within viewport margins, maintain crisp 1px outer frame.",
			Acceptance: []string{
				"Arrow keys wrap smoothly and Escape restores previous focus",
				"IME composition Enter never prematurely submits",
			},
			Tags:       []string{"pattern:command-palette", "component:filter-bar", "platform:desktop"},
			Rating:     5,
			Visibility: domain.PlaybookShareable,
		},
	}
}

// BuiltinTasteRules returns starter explicit designer craft & anti-slop rules (private by default).
func BuiltinTasteRules() []domain.TasteRule {
	return []domain.TasteRule{
		{
			Kind:        domain.TasteAvoid,
			Scope:       "global",
			Title:       "No Generic AI Purple Glow",
			RuleText:    "Never use neon purple/magenta glow shadows, floating mesh blobs, or decorative multi-color card strips.",
			Rationale:   "Preserves timeless Swiss editorial & studio craft across prototypes and decks.",
			Confidence:  1.0,
			Enabled:     true,
			PrivateOnly: true,
		},
		{
			Kind:        domain.TasteCraft,
			Scope:       "global",
			Title:       "Tabular Numerals & Hairline Cards",
			RuleText:    "Always apply font-variant-numeric: tabular-nums on KPIs/prices and use uniform 1px var(--ds-line) card borders without nested boxes.",
			Rationale:   "Prevents jitter during live value updates and eliminates visual clutter.",
			Confidence:  1.0,
			Enabled:     true,
			PrivateOnly: true,
		},
	}
}

// NormalizeTags resolves raw tags through SQLite tag_aliases and deduplicates them.
func NormalizeTags(ctx context.Context, st *store.Store, rawTags []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(rawTags))
	for _, raw := range rawTags {
		trimmed := strings.TrimPrefix(strings.TrimSpace(raw), "#")
		if trimmed == "" {
			continue
		}
		canon := strings.ToLower(trimmed)
		if st != nil {
			canon = st.ResolveTagAlias(ctx, trimmed)
		}
		if canon != "" && !seen[canon] {
			seen[canon] = true
			out = append(out, canon)
		}
	}
	return out
}
