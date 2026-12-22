// Package plugins implements Weft's L1 declarative extension packs and
// L3 sandboxed plugin microkernel aligned with yeisme.plugin-interop.v1.
package plugins

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// StyleGuide represents a curated or L1-pack-loaded Markdown design/style guide.
// Source is always a relative logical label (never a host filesystem path).
type StyleGuide struct {
	Slug        string   `json:"slug"`
	Name        string   `json:"name"`
	Category    string   `json:"category"`
	Summary     string   `json:"summary"`
	Tags        []string `json:"tags"`
	Source      string   `json:"source"` // "builtin" | "pack:<slug>/style-guides/<file>"
	ContentMD   string   `json:"content_md"`
	PaletteHint []string `json:"palette_hint,omitempty"`
}

// PackTemplate represents a declarative JSON template loaded from ${WEFT_DATA}/packs/<slug>/templates/*.json.
type PackTemplate struct {
	Slug        string         `json:"slug"`
	PackSlug    string         `json:"pack_slug"`
	Name        string         `json:"name"`
	Description string         `json:"description,omitempty"`
	Tags        []string       `json:"tags,omitempty"`
	Source      string         `json:"source"`
	Payload     map[string]any `json:"payload"`
}

// PackTokenSet represents a declarative DTCG token file loaded from ${WEFT_DATA}/packs/<slug>/tokens/*.tokens.json.
type PackTokenSet struct {
	Slug     string         `json:"slug"`
	PackSlug string         `json:"pack_slug"`
	Name     string         `json:"name"`
	Source   string         `json:"source"`
	Tokens   map[string]any `json:"tokens"`
}

// PackSummary summarizes one discovered L1 declarative pack under ${WEFT_DATA}/packs/<slug>/.
type PackSummary struct {
	Slug             string   `json:"slug"`
	StyleGuideCount  int      `json:"style_guide_count"`
	TemplateCount    int      `json:"template_count"`
	TokenSetCount    int      `json:"token_set_count"`
	StyleGuideSlugs  []string `json:"style_guide_slugs,omitempty"`
	TemplateSlugs    []string `json:"template_slugs,omitempty"`
	TokenSetSlugs    []string `json:"token_set_slugs,omitempty"`
}

// BuiltinStyleGuides returns the 10 curated deterministic Style Guide corpus entries.
func BuiltinStyleGuides() []StyleGuide {
	return []StyleGuide{
		{
			Slug:        "swiss-editorial",
			Name:        "Swiss Editorial Grid",
			Category:    "editorial",
			Summary:     "Asymmetric Swiss typographic grid with warm paper ground, crisp 1px hairlines, and serif-display hierarchy.",
			Tags:        []string{"swiss", "editorial", "grid", "serif", "light", "print"},
			Source:      "builtin",
			PaletteHint: []string{"#FAF9F6", "#161513", "#A8482A"},
			ContentMD:   "# Swiss Editorial Grid\n\n- Ground: warm archival paper (`#FAF9F6`) with carbon ink (`#161513`).\n- Typography: serif display headlines paired with grotesque body and tabular figures.\n- Layout: strict 12-column Swiss baseline grid, hairline dividers, generous margins.",
		},
		{
			Slug:        "linear-dark",
			Name:        "Linear Dark Precision",
			Category:    "developer-tool",
			Summary:     "High-density midnight slate workspace with subtle top-edge specular borders and keyboard-first clarity.",
			Tags:        []string{"linear", "dark", "saas", "developer", "compact", "slate"},
			Source:      "builtin",
			PaletteHint: []string{"#0E1015", "#161922", "#8FA9F2"},
			ContentMD:   "# Linear Dark Precision\n\n- Ground: deep slate (`#0E1015`) with elevated surface (`#161922`) and hairline borders.\n- Accent: restrained cool periwinkle (`#8FA9F2`) used strictly for active focus and primary actions.\n- Density: compact vertical rhythm with crisp monospace metadata.",
		},
		{
			Slug:        "warm-atelier",
			Name:        "Warm Atelier Studio",
			Category:    "studio",
			Summary:     "Tactile daylight studio aesthetic inspired by bookbinding, linen paper, and terracotta ink accents.",
			Tags:        []string{"atelier", "warm", "tactile", "craft", "light", "creative"},
			Source:      "builtin",
			PaletteHint: []string{"#F6F2EA", "#231F1B", "#B55233"},
			ContentMD:   "# Warm Atelier Studio\n\n- Surfaces: tactile linen tones (`#F6F2EA`) with warm espresso ink (`#231F1B`).\n- Motion: calm, weighted transitions with zero neon glow.\n- Framing: subtle matte borders and generous whitespace around visual artifacts.",
		},
		{
			Slug:        "brutalist-mono",
			Name:        "Brutalist Mono Spec",
			Category:    "experimental",
			Summary:     "High-contrast monochrome neo-brutalist layout with raw 2px borders, zero border-radius, and monospace hierarchy.",
			Tags:        []string{"brutalist", "mono", "monospace", "sharp", "high-contrast", "poster"},
			Source:      "builtin",
			PaletteHint: []string{"#FFFFFF", "#0A0A0A", "#E63946"},
			ContentMD:   "# Brutalist Mono Spec\n\n- Geometry: 0px corners, stark 2px solid borders, hard offset shadows.\n- Typography: all-caps monospace labels paired with oversized grotesque headers.\n- Palette: pure black and white with a single signal-red highlight.",
		},
		{
			Slug:        "bento-saas",
			Name:        "Bento Modular SaaS",
			Category:    "saas",
			Summary:     "Structured modular bento grid balancing KPI telemetry cards, crisp iconography, and calm neutral containers.",
			Tags:        []string{"bento", "saas", "dashboard", "modular", "product", "cards"},
			Source:      "builtin",
			PaletteHint: []string{"#F7F8FA", "#FFFFFF", "#2563EB"},
			ContentMD:   "# Bento Modular SaaS\n\n- Grid: asymmetric 2x3 and 3x2 modular tiles with uniform 12px radius.\n- Hierarchy: one dominant hero metric per tile; avoid 3-identical-card walls.\n- Contrast: WCAG AA enforced on every badge and secondary label.",
		},
		{
			Slug:        "magazine-cjk",
			Name:        "Magazine CJK Typography",
			Category:    "editorial",
			Summary:     "Bilingual Chinese-English magazine layout tuned for Songti/PingFang optical balance and clean punctuation flow.",
			Tags:        []string{"cjk", "chinese", "magazine", "editorial", "typography", "bilingual"},
			Source:      "builtin",
			PaletteHint: []string{"#FBF9F5", "#1C1B19", "#9B2C2C"},
			ContentMD:   "# Magazine CJK Typography\n\n- Font Stack: Songti SC / Noto Serif SC display paired with PingFang SC / Inter body.\n- Rhythm: 1.75 line-height for CJK paragraphs, zero orphan punctuation at line starts.\n- Accents: cinnabar vermilion (`#9B2C2C`) reserved for section markers and seals.",
		},
		{
			Slug:        "fintech-crisp",
			Name:        "Fintech Crisp Ledger",
			Category:    "fintech",
			Summary:     "Trust-first financial interface with tabular numerals, deep navy ink, and clear positive/negative delta semantics.",
			Tags:        []string{"fintech", "finance", "ledger", "stripe", "crisp", "light"},
			Source:      "builtin",
			PaletteHint: []string{"#F7F9FC", "#0A2540", "#0E7C66"},
			ContentMD:   "# Fintech Crisp Ledger\n\n- Numerals: mandatory `font-variant-numeric: tabular-nums` on every balance and table column.\n- Palette: deep navy ink (`#0A2540`), emerald positive (`#0E7C66`), crimson debit (`#C53030`).\n- Clarity: explicit empty, loading, and reconciliation error states.",
		},
		{
			Slug:        "tactile-paper",
			Name:        "Tactile Paper Folio",
			Category:    "editorial",
			Summary:     "Physical paper-folder and index-card metaphor with tabbed dividers, archival stamps, and soft elevation.",
			Tags:        []string{"paper", "tactile", "folio", "archive", "folder", "craft"},
			Source:      "builtin",
			PaletteHint: []string{"#F3EFE6", "#1F1D1A", "#3B6E5C"},
			ContentMD:   "# Tactile Paper Folio\n\n- Metaphor: stepped folder tabs, matte archival cards, subtle top-edge highlight.\n- Ink: graphite and sage green accents with muted kraft dividers.\n- Restraint: tactile shadows stay soft and grounded; no floating neon gradients.",
		},
		{
			Slug:        "terminal-craft",
			Name:        "Terminal Craft Console",
			Category:    "developer-tool",
			Summary:     "Refined CLI/TUI-inspired web console with crisp monospace alignment, status dots, and zero visual noise.",
			Tags:        []string{"terminal", "cli", "tui", "console", "dark", "monospace"},
			Source:      "builtin",
			PaletteHint: []string{"#0B0E11", "#E6EDF3", "#3FB950"},
			ContentMD:   "# Terminal Craft Console\n\n- Typography: JetBrains Mono / SF Mono for commands, logs, and structured key-value tables.\n- Status: calm phosphor green (`#3FB950`), amber warn (`#D29922`), red error (`#F85149`).\n- Layout: fixed-width columns and keyboard shortcut hints on primary actions.",
		},
		{
			Slug:        "minimal-portfolio",
			Name:        "Minimal Portfolio Gallery",
			Category:    "portfolio",
			Summary:     "Gallery-grade monochrome showcase putting photography, prototypes, and case studies at center stage.",
			Tags:        []string{"minimal", "portfolio", "gallery", "showcase", "clean", "light"},
			Source:      "builtin",
			PaletteHint: []string{"#FFFFFF", "#111111", "#666666"},
			ContentMD:   "# Minimal Portfolio Gallery\n\n- Framing: full-bleed or cleanly matted artwork with quiet captions underneath.\n- Chrome: ultra-receded navigation so the work itself carries all color.\n- Pacing: one strong focal point per viewport fold.",
		},
	}
}

// PackLoader scans ${WEFT_DATA}/packs/<slug>/ and combines L1 declarative packs with builtin style guides.
type PackLoader struct {
	packsDir string
}

// NewPackLoader creates an L1 declarative pack loader rooted at ${dataDir}/packs.
func NewPackLoader(dataDir string) *PackLoader {
	return &PackLoader{
		packsDir: filepath.Join(strings.TrimSpace(dataDir), "packs"),
	}
}

// LoadStyleGuides returns all builtin style guides merged with L1 pack style-guides/*.md.
// Pack guides with the same slug override builtins.
func (l *PackLoader) LoadStyleGuides() ([]StyleGuide, error) {
	bySlug := map[string]StyleGuide{}
	for _, g := range BuiltinStyleGuides() {
		bySlug[g.Slug] = g
	}

	packSlugs := listSafeSubdirs(l.packsDir)
	for _, packSlug := range packSlugs {
		guidesDir := filepath.Join(l.packsDir, packSlug, "style-guides")
		entries, err := os.ReadDir(guidesDir)
		if err != nil {
			continue
		}
		for _, ent := range entries {
			if ent.IsDir() || !strings.HasSuffix(strings.ToLower(ent.Name()), ".md") {
				continue
			}
			raw, err := os.ReadFile(filepath.Join(guidesDir, ent.Name()))
			if err != nil {
				continue
			}
			guide := parseStyleGuideMD(packSlug, ent.Name(), string(raw))
			bySlug[guide.Slug] = guide
		}
	}

	out := make([]StyleGuide, 0, len(bySlug))
	for _, g := range bySlug {
		out = append(out, g)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Slug < out[j].Slug })
	return out, nil
}

// SearchStyleGuides performs fuzzy search across slug, name, category, summary, and tags.
func (l *PackLoader) SearchStyleGuides(query string, tags []string) ([]StyleGuide, error) {
	all, err := l.LoadStyleGuides()
	if err != nil {
		return nil, err
	}
	qTokens := strings.Fields(strings.ToLower(strings.TrimSpace(query)))
	wantTags := make([]string, 0, len(tags))
	for _, tg := range tags {
		if s := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(tg, "#"))); s != "" {
			wantTags = append(wantTags, s)
		}
	}

	var matched []StyleGuide
	for _, g := range all {
		hay := strings.ToLower(g.Slug + " " + g.Name + " " + g.Category + " " + g.Summary + " " + strings.Join(g.Tags, " "))
		ok := true
		for _, qt := range qTokens {
			if !strings.Contains(hay, qt) {
				ok = false
				break
			}
		}
		if !ok {
			continue
		}
		for _, wt := range wantTags {
			tagHit := false
			for _, gt := range g.Tags {
				if strings.Contains(strings.ToLower(gt), wt) {
					tagHit = true
					break
				}
			}
			if !tagHit && !strings.Contains(strings.ToLower(g.Category), wt) && !strings.Contains(strings.ToLower(g.Slug), wt) {
				ok = false
				break
			}
		}
		if ok {
			matched = append(matched, g)
		}
	}
	return matched, nil
}

// LoadTemplates scans ${WEFT_DATA}/packs/<slug>/templates/*.json.
func (l *PackLoader) LoadTemplates() ([]PackTemplate, error) {
	var out []PackTemplate
	for _, packSlug := range listSafeSubdirs(l.packsDir) {
		dir := filepath.Join(l.packsDir, packSlug, "templates")
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, ent := range entries {
			if ent.IsDir() || !strings.HasSuffix(strings.ToLower(ent.Name()), ".json") {
				continue
			}
			raw, err := os.ReadFile(filepath.Join(dir, ent.Name()))
			if err != nil {
				continue
			}
			var payload map[string]any
			if err := json.Unmarshal(raw, &payload); err != nil {
				continue
			}
			slug := strings.TrimSuffix(ent.Name(), filepath.Ext(ent.Name()))
			if s, ok := payload["slug"].(string); ok && strings.TrimSpace(s) != "" {
				slug = strings.TrimSpace(s)
			}
			name := slug
			if s, ok := payload["name"].(string); ok && strings.TrimSpace(s) != "" {
				name = strings.TrimSpace(s)
			}
			desc, _ := payload["description"].(string)
			var tags []string
			if rawTags, ok := payload["tags"].([]any); ok {
				for _, t := range rawTags {
					if ts, ok := t.(string); ok && strings.TrimSpace(ts) != "" {
						tags = append(tags, strings.TrimSpace(ts))
					}
				}
			}
			out = append(out, PackTemplate{
				Slug:        slug,
				PackSlug:    packSlug,
				Name:        name,
				Description: strings.TrimSpace(desc),
				Tags:        tags,
				Source:      "pack:" + packSlug + "/templates/" + ent.Name(),
				Payload:     payload,
			})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Source < out[j].Source })
	return out, nil
}

// LoadTokenSets scans ${WEFT_DATA}/packs/<slug>/tokens/*.tokens.json.
func (l *PackLoader) LoadTokenSets() ([]PackTokenSet, error) {
	var out []PackTokenSet
	for _, packSlug := range listSafeSubdirs(l.packsDir) {
		dir := filepath.Join(l.packsDir, packSlug, "tokens")
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, ent := range entries {
			if ent.IsDir() || !strings.HasSuffix(strings.ToLower(ent.Name()), ".tokens.json") {
				continue
			}
			raw, err := os.ReadFile(filepath.Join(dir, ent.Name()))
			if err != nil {
				continue
			}
			var tokens map[string]any
			if err := json.Unmarshal(raw, &tokens); err != nil {
				continue
			}
			slug := strings.TrimSuffix(ent.Name(), ".tokens.json")
			name := slug
			if s, ok := tokens["$description"].(string); ok && strings.TrimSpace(s) != "" {
				name = strings.TrimSpace(s)
			}
			out = append(out, PackTokenSet{
				Slug:     slug,
				PackSlug: packSlug,
				Name:     name,
				Source:   "pack:" + packSlug + "/tokens/" + ent.Name(),
				Tokens:   tokens,
			})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Source < out[j].Source })
	return out, nil
}

// ListPacks returns a redacted summary of all discovered L1 packs under ${WEFT_DATA}/packs/.
func (l *PackLoader) ListPacks() ([]PackSummary, error) {
	packSlugs := listSafeSubdirs(l.packsDir)
	out := make([]PackSummary, 0, len(packSlugs))
	for _, packSlug := range packSlugs {
		sum := PackSummary{Slug: packSlug}
		if entries, err := os.ReadDir(filepath.Join(l.packsDir, packSlug, "style-guides")); err == nil {
			for _, ent := range entries {
				if !ent.IsDir() && strings.HasSuffix(strings.ToLower(ent.Name()), ".md") {
					sum.StyleGuideCount++
					sum.StyleGuideSlugs = append(sum.StyleGuideSlugs, strings.TrimSuffix(ent.Name(), filepath.Ext(ent.Name())))
				}
			}
		}
		if entries, err := os.ReadDir(filepath.Join(l.packsDir, packSlug, "templates")); err == nil {
			for _, ent := range entries {
				if !ent.IsDir() && strings.HasSuffix(strings.ToLower(ent.Name()), ".json") {
					sum.TemplateCount++
					sum.TemplateSlugs = append(sum.TemplateSlugs, strings.TrimSuffix(ent.Name(), filepath.Ext(ent.Name())))
				}
			}
		}
		if entries, err := os.ReadDir(filepath.Join(l.packsDir, packSlug, "tokens")); err == nil {
			for _, ent := range entries {
				if !ent.IsDir() && strings.HasSuffix(strings.ToLower(ent.Name()), ".tokens.json") {
					sum.TokenSetCount++
					sum.TokenSetSlugs = append(sum.TokenSetSlugs, strings.TrimSuffix(ent.Name(), ".tokens.json"))
				}
			}
		}
		sort.Strings(sum.StyleGuideSlugs)
		sort.Strings(sum.TemplateSlugs)
		sort.Strings(sum.TokenSetSlugs)
		out = append(out, sum)
	}
	return out, nil
}

// parseStyleGuideMD parses optional YAML frontmatter (--- ... ---) and/or Markdown H1/tags metadata.
func parseStyleGuideMD(packSlug, filename, raw string) StyleGuide {
	slug := strings.TrimSuffix(filename, filepath.Ext(filename))
	name := slug
	category := "custom"
	summary := ""
	var tags []string
	body := raw

	trimmed := strings.TrimSpace(raw)
	if strings.HasPrefix(trimmed, "---\n") || strings.HasPrefix(trimmed, "---\r\n") {
		rest := strings.TrimPrefix(strings.TrimPrefix(trimmed, "---\r\n"), "---\n")
		if idx := strings.Index(rest, "\n---"); idx >= 0 {
			fm := rest[:idx]
			body = strings.TrimSpace(rest[idx+4:])
			for _, line := range strings.Split(fm, "\n") {
				k, v, ok := strings.Cut(strings.TrimSpace(line), ":")
				if !ok {
					continue
				}
				k = strings.ToLower(strings.TrimSpace(k))
				v = strings.Trim(strings.TrimSpace(v), `"'`)
				switch k {
				case "slug":
					if v != "" {
						slug = v
					}
				case "name", "title":
					if v != "" {
						name = v
					}
				case "category":
					if v != "" {
						category = v
					}
				case "summary", "description":
					summary = v
				case "tags":
					v = strings.Trim(v, "[]")
					for _, part := range strings.Split(v, ",") {
						if t := strings.Trim(strings.TrimSpace(part), `"'#`); t != "" {
							tags = append(tags, t)
						}
					}
				}
			}
		}
	}

	for _, line := range strings.Split(body, "\n") {
		t := strings.TrimSpace(line)
		if strings.HasPrefix(t, "# ") && name == slug {
			name = strings.TrimSpace(strings.TrimPrefix(t, "# "))
		} else if strings.HasPrefix(strings.ToLower(t), "tags:") && len(tags) == 0 {
			rest := strings.TrimSpace(t[5:])
			for _, part := range strings.Split(rest, ",") {
				if tg := strings.Trim(strings.TrimSpace(part), `"'#`); tg != "" {
					tags = append(tags, tg)
				}
			}
		} else if summary == "" && t != "" && !strings.HasPrefix(t, "#") && !strings.HasPrefix(t, "-") {
			summary = t
		}
	}

	return StyleGuide{
		Slug:      slug,
		Name:      name,
		Category:  category,
		Summary:   summary,
		Tags:      tags,
		Source:    "pack:" + packSlug + "/style-guides/" + filename,
		ContentMD: raw,
	}
}

func listSafeSubdirs(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, ent := range entries {
		if !ent.IsDir() {
			continue
		}
		name := ent.Name()
		if name == "" || strings.HasPrefix(name, ".") || strings.ContainsAny(name, `/\`) || strings.Contains(name, "..") {
			continue
		}
		out = append(out, name)
	}
	sort.Strings(out)
	return out
}
