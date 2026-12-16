//go:build ignore

package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/pack"
)

type kitSpec struct {
	Slug        string
	Title       string
	Summary     string
	MarkdownDoc string
	Tags        []string
	Assets      []kitAsset
}

type kitAsset struct {
	Filename string
	Title    string
	Notes    string
	Tags     []string
	Content  string
}

var officialKits = []kitSpec{
	{
		Slug:    "saas-pricing-patterns",
		Title:   "SaaS Pricing Pattern Pack",
		Summary: "Curated 3-tier pricing layouts, usage-meter callouts, annual toggle copy, and WCAG contrast guidelines.",
		Tags:    []string{"kit", "pricing", "saas", "pattern:pricing"},
		MarkdownDoc: `# SaaS Pricing Pattern Pack

> [!TIP]
> Use 3 visible tiers max (Starter / Pro / Team) with one clear recommended anchor.

## Anatomy of High-Converting Pricing
- **Billing Toggle**: Annual default with explicit savings badge (e.g. Save 20%).
- **Value Metric**: Align tier jumps with a single obvious creator/team axis (seats, synced workspaces, or AI credits).
- **Trust Strip**: Local-first data ownership, instant export, zero lock-in.

## Checklist
- [ ] Verify contrast ratio >= 4.5:1 on highlighted tier CTA
- [ ] Keep feature matrix under 12 scannable rows
- [ ] Add FAQ addressing migration & refunds
`,
		Assets: []kitAsset{
			{
				Filename: "pricing-wireframe.svg",
				Title:    "3-Tier Pricing Grid Reference",
				Notes:    "Balanced 3-column pricing card rhythm with warm-paper surface hierarchy.",
				Tags:     []string{"pricing", "wireframe", "layout"},
				Content:  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"><rect width="960" height="540" fill="#F7F5F1"/><rect x="60" y="90" width="260" height="360" rx="16" fill="#FFFFFF" stroke="#E4DFD7"/><rect x="350" y="66" width="260" height="408" rx="16" fill="#171717"/><rect x="640" y="90" width="260" height="360" rx="16" fill="#FFFFFF" stroke="#E4DFD7"/><text x="190" y="150" text-anchor="middle" font-family="sans-serif" font-size="20" fill="#171717">Core · $0</text><text x="480" y="130" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#F7F5F1">Cloud · $8</text><text x="770" y="150" text-anchor="middle" font-family="sans-serif" font-size="20" fill="#171717">Team · $19</text></svg>`,
			},
		},
	},
	{
		Slug:    "swiss-editorial-design-system",
		Title:   "Swiss Editorial DESIGN.md Kit",
		Summary: "Warm-paper editorial palette, typographic scale, hairline borders, and zero-slop token rules for Weft Prototype Studio.",
		Tags:    []string{"kit", "design-system", "swiss", "style:editorial"},
		MarkdownDoc: "# Swiss Editorial DESIGN.md Kit\n\n## Surface & Ink Tokens\n- Canvas: `#F7F5F1` (Warm Paper)\n- Elevated Surface: `#FFFFFF`\n- Hairline Border: `#E4DFD7`\n- Primary Ink: `#171717` (Contrast > 14:1)\n- Signal Accent: `#D95D39` (Vermilion)\n\n## Craft Guardrails\n- No generic neon gradients or heavy drop shadows.\n- Prefer tabular numerals for metrics, timestamps, and tables.\n- Keep one primary action per toolbar zone.\n",
		Assets: []kitAsset{
			{
				Filename: "swiss-palette-swatch.svg",
				Title:    "Swiss Warm Paper Token Swatch",
				Notes:    "Canonical 5-token palette extracted for DESIGN.md.",
				Tags:     []string{"tokens", "palette", "swiss"},
				Content:  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 240"><rect width="160" height="240" fill="#F7F5F1"/><rect x="160" width="160" height="240" fill="#FFFFFF"/><rect x="320" width="160" height="240" fill="#E4DFD7"/><rect x="480" width="160" height="240" fill="#171717"/><rect x="640" width="160" height="240" fill="#D95D39"/></svg>`,
			},
		},
	},
	{
		Slug:    "indie-launch-kit",
		Title:   "Indie Hacker Launch Kit",
		Summary: "End-to-end launch checklist, Show HN & Product Hunt copy templates, demo GIF storyboard, and release readiness audit.",
		Tags:    []string{"kit", "launch", "gtm", "indie"},
		MarkdownDoc: `# Indie Hacker Launch Kit

## 7-Day Launch Sprint
- [ ] Record 20-second crisp product loop GIF (no filler intro)
- [ ] Publish zero-friction 1-line install script + GitHub Release binaries
- [ ] Prepare Show HN technical story (architecture + real tradeoffs)
- [ ] Prepare Product Hunt gallery (4 high-contrast annotated screens)
- [ ] Ship 3 free starter templates so newcomers feel value in 60 seconds
`,
		Assets: []kitAsset{
			{
				Filename: "launch-funnel-diagram.svg",
				Title:    "Creator Launch Funnel Diagram",
				Notes:    "From GitHub Star -> 1-Line Install -> First Prototype -> Public Share.",
				Tags:     []string{"gtm", "funnel", "diagram"},
				Content:  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 260"><rect width="900" height="260" fill="#F7F5F1"/><rect x="40" y="90" width="170" height="80" rx="12" fill="#FFFFFF" stroke="#171717"/><rect x="255" y="90" width="170" height="80" rx="12" fill="#FFFFFF" stroke="#171717"/><rect x="470" y="90" width="170" height="80" rx="12" fill="#FFFFFF" stroke="#171717"/><rect x="685" y="90" width="170" height="80" rx="12" fill="#171717"/><text x="125" y="135" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#171717">1. Capture</text><text x="340" y="135" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#171717">2. Distill</text><text x="555" y="135" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#171717">3. Prototype</text><text x="770" y="135" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#F7F5F1">4. Share</text></svg>`,
			},
		},
	},
	{
		Slug:    "design-engineer-mcp-pack",
		Title:   "Design-Engineer MCP Workflow Pack",
		Summary: "Ready-to-use MCP 2.5 toolset recipes and AAIF SKILL.md patterns connecting Weft with Claude Code, Cursor, Codex, and Figma.",
		Tags:    []string{"kit", "mcp", "skills", "agent"},
		MarkdownDoc: "# Design-Engineer MCP Workflow Pack\n\n## Recommended MCP Loop\n1. Run `weft mcp setup --client claude --install` (or `cursor` / `codex`).\n2. Attach a visual reference in Weft Vault and extract a `DESIGN.md`.\n3. Ask your coding agent to call `weft_design_system` + `weft_prototype_manage(handoff)`.\n4. Review generated diffs with Weft's Approve-Before-Apply gate.\n",
		Assets: []kitAsset{
			{
				Filename: "mcp-bridge-architecture.svg",
				Title:    "Bidirectional MCP Host Architecture",
				Notes:    "Weft as both 21-tool MCP Server and MCP Client/Host.",
				Tags:     []string{"mcp", "architecture", "agent"},
				Content:  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 320"><rect width="880" height="320" fill="#F7F5F1"/><rect x="330" y="100" width="220" height="120" rx="16" fill="#171717"/><text x="440" y="155" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#F7F5F1">Weft Workbench</text><text x="440" y="182" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#D95D39">MCP Server + Host</text><rect x="50" y="120" width="190" height="80" rx="12" fill="#FFFFFF" stroke="#E4DFD7"/><text x="145" y="165" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#171717">Claude / Cursor / Codex</text><rect x="640" y="120" width="190" height="80" rx="12" fill="#FFFFFF" stroke="#E4DFD7"/><text x="735" y="165" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#171717">Figma / Stitch / GitHub</text></svg>`,
			},
		},
	},
	{
		Slug:    "bilingual-research-brief-kit",
		Title:   "Bilingual Research Brief Kit",
		Summary: "Structured EN/zh-CN competitive analysis template, source citation cards, and executive decision matrix for product creators.",
		Tags:    []string{"kit", "research", "bilingual", "template"},
		MarkdownDoc: `# Bilingual Research Brief Kit / 双语调研简报模板

## Executive Summary / 核心结论
- **Market Gap / 市场空白**: Local-first visual inspiration vaults rarely bridge directly into interactive HTML prototypes and MCP coding agents.
- **Decision / 决策建议**: Keep core 100% MIT local-first; monetize optional hosted sharing and E2EE sync.

## Competitive Matrix / 竞品对比
| Dimension | Legacy Vaults | AI Prototypers | Weft |
| :--- | :--- | :--- | :--- |
| Local-First Offline | Partial | No | **100% Local SQLite + CAS** |
| Interactive Prototypes | No | Yes | **Sandboxed HTML5 + Critique** |
| MCP + AAIF Skills | No | Partial | **21-Tool Server + MCP Host** |
`,
		Assets: []kitAsset{
			{
				Filename: "research-matrix-card.svg",
				Title:    "Competitive Matrix Visual Card",
				Notes:    "Clean 2x2 positioning quadrant for bilingual research briefs.",
				Tags:     []string{"research", "matrix", "bilingual"},
				Content:  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#F7F5F1"/><line x1="320" y1="40" x2="320" y2="360" stroke="#171717" stroke-width="2"/><line x1="60" y1="200" x2="580" y2="200" stroke="#171717" stroke-width="2"/><circle cx="470" cy="110" r="24" fill="#D95D39"/><text x="470" y="152" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="bold" fill="#171717">Weft</text></svg>`,
			},
		},
	},
}

func main() {
	outDir := flag.String("out", "dist/kits", "directory to write .weftpack archives")
	flag.Parse()

	if err := os.MkdirAll(*outDir, 0o755); err != nil {
		fmt.Fprintf(os.Stderr, "mkdir %s: %v\n", *outDir, err)
		os.Exit(1)
	}

	ctx := context.Background()
	for _, kit := range officialKits {
		tmpDir, err := os.MkdirTemp("", "weft-kit-*")
		if err != nil {
			fmt.Fprintf(os.Stderr, "mkdirtemp: %v\n", err)
			os.Exit(1)
		}
		svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: tmpDir})
		if err != nil {
			_ = os.RemoveAll(tmpDir)
			fmt.Fprintf(os.Stderr, "open vault: %v\n", err)
			os.Exit(1)
		}

		var assetIDs []string
		for _, a := range kit.Assets {
			tags := make([]domain.AssetTag, 0, len(a.Tags))
			for _, tk := range a.Tags {
				tags = append(tags, domain.AssetTag{NS: "tag", Value: tk})
			}
			ingested, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
				FilenameHint: a.Filename,
				Title:        a.Title,
				Note:         a.Notes,
				Tags:         tags,
				Rights:       domain.RightsLicensed,
				Reader:       strings.NewReader(a.Content),
			})
			if err != nil {
				_ = svc.Close()
				_ = os.RemoveAll(tmpDir)
				fmt.Fprintf(os.Stderr, "ingest %s: %v\n", a.Filename, err)
				os.Exit(1)
			}
			assetIDs = append(assetIDs, ingested.ID)
		}

		proj, err := svc.Store().CreateProject(ctx, domain.CreatorProject{
			Title:       kit.Title,
			Summary:     kit.Summary,
			Stage:       domain.ProjectRealized,
			MarkdownDoc: kit.MarkdownDoc,
			Tags:        kit.Tags,
		}, assetIDs)
		if err != nil {
			_ = svc.Close()
			_ = os.RemoveAll(tmpDir)
			fmt.Fprintf(os.Stderr, "create project %s: %v\n", kit.Slug, err)
			os.Exit(1)
		}

		packer, err := pack.NewPackerFromService(svc)
		if err != nil {
			_ = svc.Close()
			_ = os.RemoveAll(tmpDir)
			fmt.Fprintf(os.Stderr, "new packer: %v\n", err)
			os.Exit(1)
		}
		outPath := filepath.Join(*outDir, kit.Slug+".weftpack")
		res, err := packer.Export(ctx, pack.ExportOptions{
			ProjectID:  proj.ID,
			OutputPath: outPath,
		})
		_ = svc.Close()
		_ = os.RemoveAll(tmpDir)
		if err != nil {
			fmt.Fprintf(os.Stderr, "export %s: %v\n", kit.Slug, err)
			os.Exit(1)
		}
		fmt.Printf("built %s (%d assets, %d bytes)\n", outPath, res.AssetCount, res.BytesWritten)
	}
}
