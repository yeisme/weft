package httpapi

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"html/template"
	"image"
	"image/color"
	"image/png"
	"math"
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/store"
)

const (
	starterPackSlug = "editorial-design-kit-pack"
	showcaseCSP     = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"
)

func (s *Server) handleStarterSeed(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	ctx := r.Context()
	existingProjects, err := st.ListProjects(ctx, "")
	if err != nil {
		WriteError(w, err)
		return
	}
	for _, p := range existingProjects {
		if p.Slug == starterPackSlug {
			cnt := 0
			if s.index != nil {
				cnt, _, _ = s.index.Stats()
			}
			WriteJSON(w, http.StatusOK, map[string]any{"seeded": false, "asset_count": cnt, "project_count": len(existingProjects)})
			return
		}
	}

	ingest := func(name, title, note, summary, lang, srcURL string, stage domain.AssetStage, rating int, src domain.SourceType, rights domain.AssetRights, tags []string, data []byte) (string, error) {
		parsed, _ := parseTagStrings(tags)
		a, _, err := s.vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{
			FilenameHint: name, Reader: bytes.NewReader(data), Title: title, Note: note, Summary: summary,
			Language: lang, Stage: stage, Rating: rating, SourceType: src, SourceURL: srcURL, SourceLabel: "starter",
			Rights: rights, Sensitivity: domain.SensitivityNormal, Tags: parsed,
		})
		return a.ID, err
	}

	idGrid, err := ingest("swiss-editorial-grid.png", "Swiss Editorial Paper Grid", "Warm paper 12-column poster study with terracotta focal rule.", "Architectural print composition balancing generous margins and hairline grid rhythm.", "", "", domain.StageMonetized, 5, domain.SourceLocal, domain.RightsLicensed, []string{"design", "swiss", "editorial", "layout"}, makeSwissPosterPNG())
	if err != nil {
		WriteError(w, err)
		return
	}
	idGrad, _ := ingest("obsidian-horizon-study.png", "Obsidian Horizon Gradient", "Dark Obsidian palette study with warm amber horizon line for hero backdrops.", "High-contrast twilight surface calibration for dark-mode interfaces.", "", "", domain.StageCurated, 5, domain.SourceLocal, domain.RightsLicensed, []string{"color", "gradient", "dark-ui", "design"}, makeObsidianHorizonPNG())
	idSVG, _ := ingest("bauhaus-precision-mark.svg", "Bauhaus Precision Mark", "Geometric vector emblem built on a 24px modular square.", "Clean geometric brand mark ready for favicons, stamps, and cover cards.", "", "", domain.StageRealized, 5, domain.SourceLocal, domain.RightsLicensed, []string{"vector", "svg", "brand", "swiss"}, []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160"><rect width="240" height="160" fill="#F6F3EE"/><g stroke="#D8D2C8" stroke-width="1"><line x1="60" y1="0" x2="60" y2="160"/><line x1="120" y1="0" x2="120" y2="160"/><line x1="180" y1="0" x2="180" y2="160"/><line x1="0" y1="80" x2="240" y2="80"/></g><circle cx="90" cy="80" r="42" fill="#161616"/><rect x="120" y="38" width="60" height="84" fill="#D95D39"/><circle cx="150" cy="80" r="16" fill="#F6F3EE"/></svg>`))
	idAudio, _ := ingest("warm-rhodes-chord.wav", "Warm Rhodes Chord Bed", "Synthesized Cmaj9 harmonic pad (1.6s, 22kHz PCM) for subtle UI feedback & reel intros.", "Gentle harmonic chord texture with smooth attack/release envelope.", "", "", domain.StageBuilding, 4, domain.SourceLocal, domain.RightsLicensed, []string{"audio", "ambient", "sound-design"}, makeWarmChordWAV())
	idNote, _ := ingest("creator-workbench-manifesto.md", "Creator Workbench Manifesto", "Core craft principles: warm paper clarity, hairline dividers, zero clutter, local-first ownership.", "A short manifesto on calm creative tools that get out of the way.", "markdown", "", domain.StageCurated, 5, domain.SourceLocal, domain.RightsLicensed, []string{"editorial", "design-system", "notes"}, []byte("# Creator Workbench Manifesto\n\n1. **Speed is taste.** Filtering 10,000 references should feel instantaneous.\n2. **Hairlines over shadows.** Let typography, rhythm, and real media carry hierarchy.\n3. **Approve before apply.** AI should propose clean diffs, never mutate silently.\n4. **Own your archive.** Content-addressed blobs, portable `.weftpack` kits, zero lock-in.\n"))
	idCode, _ := ingest("contrast-ratio.ts", "WCAG Contrast Ratio Helper", "Zero-dependency TypeScript utility for verifying AA/AAA ink contrast on warm paper and dark obsidian surfaces.", "Pure relative-luminance calculator for design-token validation.", "typescript", "", domain.StageBuilding, 4, domain.SourceLocal, domain.RightsLicensed, []string{"code", "typescript", "color", "design-system"}, []byte("export function luminance(r: number, g: number, b: number): number {\n  const [rl, gl, bl] = [r, g, b].map((v) => {\n    const s = v / 255;\n    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);\n  });\n  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;\n}\n\nexport function contrastRatio(a: [number, number, number], b: [number, number, number]): number {\n  const l1 = luminance(...a), l2 = luminance(...b);\n  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);\n}\n"))
	idWeb, _ := ingest("swiss-grid-reference.md", "International Typographic Style — Grid Proportions", "Reference notes on asymmetric grids, optical baseline alignment, and modular type scales.", "Curated web study on Swiss typographic proportion systems.", "markdown", "https://swissgrid.design/principles", domain.StageSpark, 4, domain.SourceWeb, domain.RightsPublicEval, []string{"web", "typography", "swiss", "reference"}, []byte("# International Typographic Style\n\nSource: https://swissgrid.design/principles\n\n- Anchor every element to an explicit 8px spatial rhythm.\n- Use tabular numerals (`tabular-nums`) for counts, sizes, and metrics.\n- Reserve saturated accent ink strictly for active focus and primary CTAs.\n"))
	idPrompt, _ := ingest("art-director-critique-prompt.md", "Editorial Art Director Critique Prompt", "Structured review prompt for auditing layout hierarchy, spacing, and visual contrast before shipping.", "Reusable AI critique prompt tailored for product & editorial reviews.", "markdown", "", domain.StageSpark, 5, domain.SourceAIChat, domain.RightsUserPrivate, []string{"ai", "prompt", "critique", "editorial"}, []byte("You are a meticulous Swiss-trained editorial art director.\nReview the selected layout and report:\n1. Visual hierarchy: what draws the eye first, second, third?\n2. Hairline & spacing rhythm: identify redundant boxes or cramped margins.\n3. Typography & contrast: check legibility in both Warm Paper Light and Dark Obsidian.\nReturn concise, actionable edits only.\n"))
	idHTML, _ := ingest("swiss-type-specimen.html", "Interactive Color & Type Specimen", "Self-contained HTML specimen card for previewing paper/obsidian swatches inside Weft's strict sandbox.", "Interactive Swiss palette & typography swatch card.", "html", "", domain.StageRealized, 5, domain.SourceLocal, domain.RightsLicensed, []string{"interactive", "html", "design-system", "color"}, []byte(`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:24px;font:14px/1.5 -apple-system,BlinkMacSystemFont,sans-serif;background:#F7F5F1;color:#171717}h1{margin:0 0 8px;font-size:20px;letter-spacing:-.02em}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:16px}.sw{border:1px solid #DDD8CE;border-radius:6px;padding:12px;cursor:pointer;background:#FFF}.dot{height:36px;border-radius:4px;margin-bottom:8px}code{font-size:12px;color:#666}</style></head><body><h1>Weft Paper &amp; Ink Specimen</h1><div id="out">Click any swatch to inspect its role.</div><div class="grid"><div class="sw" onclick="pick('Warm Paper','#F7F5F1','Primary canvas')"><div class="dot" style="background:#F7F5F1;border:1px solid #E2DDD5"></div><b>Warm Paper</b><br><code>#F7F5F1</code></div><div class="sw" onclick="pick('Obsidian Ink','#161616','Primary typography')"><div class="dot" style="background:#161616"></div><b>Obsidian Ink</b><br><code>#161616</code></div><div class="sw" onclick="pick('Terracotta','#D95D39','Editorial accent')"><div class="dot" style="background:#D95D39"></div><b>Terracotta</b><br><code>#D95D39</code></div></div><script>function pick(n,h,r){document.getElementById('out').textContent=n+' ('+h+') — '+r;}</script></body></html>`))

	if g1, err := st.CreateTagGroup(ctx, "Visual Craft", "#D95D39"); err == nil {
		pin := true
		_, _ = st.UpsertTagMeta(ctx, "tag:design", &g1.ID, strPtr("#D95D39"), &pin)
		_, _ = st.UpsertTagMeta(ctx, "tag:swiss", &g1.ID, strPtr("#161616"), &pin)
		_, _ = st.UpsertTagMeta(ctx, "tag:color", &g1.ID, strPtr("#E89D4C"), nil)
	}
	if g2, err := st.CreateTagGroup(ctx, "Code & AI", "#2B6CB0"); err == nil {
		pin := true
		_, _ = st.UpsertTagMeta(ctx, "tag:ai", &g2.ID, strPtr("#2B6CB0"), &pin)
		_, _ = st.UpsertTagMeta(ctx, "tag:code", &g2.ID, strPtr("#2F855A"), nil)
	}
	existingCols, _ := st.ListCollections(ctx, domain.CollectionSmart)
	seenNames, seenExprs := make(map[string]bool, len(existingCols)), make(map[string]bool, len(existingCols))
	for _, c := range existingCols {
		seenNames[strings.ToLower(strings.TrimSpace(c.Name))] = true
		seenExprs[strings.ToLower(strings.TrimSpace(c.QueryExpr))] = true
	}
	for _, sf := range []domain.Collection{
		{Kind: domain.CollectionSmart, Name: "Visual References", QueryExpr: "type:image", Icon: "image", Color: "#D95D39"},
		{Kind: domain.CollectionSmart, Name: "Code & Prompts", QueryExpr: "tag:code OR tag:prompt", Icon: "code", Color: "#2B6CB0"},
	} {
		if seenNames[strings.ToLower(sf.Name)] || seenExprs[strings.ToLower(sf.QueryExpr)] {
			continue
		}
		_, _ = st.CreateCollection(ctx, sf)
	}

	buildDoc := fmt.Sprintf("# Autumn Brand Refresh\n\nWorking composition combining paper geometry, dark-mode surfaces, and audio texture.\n\n- Hero Grid: weft://asset/%s\n- Dark Surface: weft://asset/%s\n- Brand Mark: weft://asset/%s\n- Sound Texture: weft://asset/%s\n", idGrid, idGrad, idSVG, idAudio)
	if p1, err := st.CreateProject(ctx, domain.CreatorProject{
		Title: "Autumn Brand Refresh", Summary: "Active studio sprint aligning editorial typography, dark-surface palettes, and interactive tokens.",
		Stage: domain.ProjectBuilding, MarkdownDoc: buildDoc, CoverAssetID: idGrad, LicenseTier: domain.LicensePrivate, Tags: []string{"brand", "sprint", "design-system"},
	}, nil); err == nil {
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idWeb, domain.RoleInspiration, 0)
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idPrompt, domain.RoleInspiration, 1)
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idAudio, domain.RolePrototype, 2)
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idCode, domain.RolePrototype, 3)
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idGrad, domain.RoleDeliverable, 4)
	}

	packDoc := fmt.Sprintf("# Editorial Design Kit Pack\n\nA curated, commercial-ready starter pack of Swiss grid layouts, dark obsidian gradients, vector marks, interactive HTML specimens, and WCAG contrast utilities.\n\n## Included Highlights\n- Poster System: weft://asset/%s\n- Vector Emblem: weft://asset/%s\n- Interactive Specimen: weft://asset/%s\n- Manifesto & Guidelines: weft://asset/%s\n", idGrid, idSVG, idHTML, idNote)
	if p2, err := st.CreateProject(ctx, domain.CreatorProject{
		Slug: starterPackSlug, Title: "Editorial Design Kit Pack",
		Summary: "Ready-to-ship Swiss paper grids, dark obsidian surfaces, vector emblems, interactive specimens, and WCAG code helpers.",
		Stage:   domain.ProjectMonetized, MarkdownDoc: packDoc, CoverAssetID: idGrid,
		LicenseTier: domain.LicenseCommercial, PriceCents: 4900, Currency: "USD", Tags: []string{"swiss", "design-kit", "editorial", "commercial"},
	}, nil); err == nil {
		sales, rev := int64(14), int64(68600)
		_, _ = st.UpdateProject(ctx, p2.ID, store.ProjectPatch{SalesCount: &sales, RevenueCents: &rev})
		for i, aid := range []string{idGrid, idGrad, idSVG, idHTML, idNote, idCode} {
			if aid != "" {
				_, _ = st.LinkProjectAsset(ctx, p2.ID, aid, domain.RolePackItem, float64(i))
			}
		}
	}

	if s.index != nil {
		_ = s.index.Hydrate(ctx, st)
	}
	projects, _ := st.ListProjects(ctx, "")
	assetCnt := 0
	if s.index != nil {
		assetCnt, _, _ = s.index.Stats()
	}
	s.publishEvent(ctx, domain.EventCreatorProject, map[string]any{"op": "starter_seeded", "assets": assetCnt})
	WriteJSON(w, http.StatusOK, map[string]any{"seeded": true, "asset_count": assetCnt, "project_count": len(projects)})
}

func strPtr(v string) *string { return &v }

func makeSwissPosterPNG() []byte {
	const w, h = 640, 480
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	paper, rule, ink, accent, sand := color.NRGBA{247, 245, 241, 255}, color.NRGBA{224, 219, 210, 255}, color.NRGBA{22, 22, 22, 255}, color.NRGBA{217, 93, 57, 255}, color.NRGBA{235, 230, 221, 255}
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := paper
			if x%80 == 0 || y%80 == 0 {
				c = rule
			}
			if x >= 48 && x < 296 && y >= 56 && y < 340 {
				c = ink
			}
			if x >= 320 && x < 592 && y >= 56 && y < 196 {
				c = accent
			}
			if x >= 320 && x < 592 && y >= 220 && y < 340 {
				c = sand
			}
			if x >= 48 && x < 592 && y >= 384 && y < 390 {
				c = ink
			}
			img.SetNRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func makeObsidianHorizonPNG() []byte {
	const w, h = 640, 480
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		t := float64(y) / float64(h-1)
		r, g, b := uint8(16+28*t), uint8(18+34*t), uint8(22+48*t)
		if d := math.Abs(t - 0.68); d < 0.09 {
			k := 1 - d/0.09
			r, g, b = uint8(float64(r)*(1-k)+232*k), uint8(float64(g)*(1-k)+157*k), uint8(float64(b)*(1-k)+76*k)
		}
		for x := 0; x < w; x++ {
			img.SetNRGBA(x, y, color.NRGBA{r, g, b, 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func makeWarmChordWAV() []byte {
	const sr, durSec = 22050, 1.6
	n := int(sr * durSec)
	dataSize := n * 2
	var buf bytes.Buffer
	buf.Grow(44 + dataSize)
	buf.WriteString("RIFF")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(36+dataSize))
	buf.WriteString("WAVEfmt ")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(16))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sr))
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sr*2))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(2))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(16))
	buf.WriteString("data")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(dataSize))
	freqs := []float64{261.63, 329.63, 392.00, 493.88, 587.33}
	for i := 0; i < n; i++ {
		t := float64(i) / sr
		env := math.Min(1, t/0.08) * math.Exp(-t*1.6)
		var v float64
		for _, f := range freqs {
			v += math.Sin(2 * math.Pi * f * t)
		}
		_ = binary.Write(&buf, binary.LittleEndian, int16(v/float64(len(freqs))*env*22000))
	}
	return buf.Bytes()
}

var showcaseTmpl = template.Must(template.New("showcase").Parse(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{.Title}} — Weft Pack Showcase</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#F7F5F1;color:#171717;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:860px;margin:0 auto;padding:40px 24px 64px}.top{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:1px solid #E3DFD7;padding-bottom:14px;font-size:12px;color:#6E6A63;text-transform:uppercase;letter-spacing:.08em}
.hero{padding:32px 0 28px;border-bottom:1px solid #E3DFD7}.hero h1{margin:0 0 10px;font-size:34px;line-height:1.15;letter-spacing:-.025em}.summary{margin:0 0 20px;font-size:16px;color:#4B4842;max-width:680px}
.meta{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.pill{display:inline-flex;align-items:center;padding:5px 11px;border-radius:999px;border:1px solid #DDD8CE;background:#FFF;font-size:12px;font-weight:500}.price{background:#171717;color:#F7F5F1;border-color:#171717;font-variant-numeric:tabular-nums}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}.tag{font-size:12px;color:#66625B;background:#EFECE6;padding:2px 8px;border-radius:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
h2{margin:28px 0 12px;font-size:14px;text-transform:uppercase;letter-spacing:.08em;color:#6E6A63}.list{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.card{background:#FFF;border:1px solid #E3DFD7;border-radius:8px;padding:14px}.card-top{display:flex;justify-content:space-between;gap:8px;font-size:11px;color:#78736A;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px}
.card h3{margin:0 0 6px;font-size:15px;line-height:1.3}.card p{margin:0;font-size:13px;color:#57534C}
.install{margin-top:28px;background:#FFF;border:1px solid #E3DFD7;border-radius:8px;padding:18px}pre{margin:10px 0 0;padding:12px 14px;border-radius:6px;background:#171717;color:#F3F1EC;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-x:auto}
.doc{margin-top:24px;white-space:pre-wrap;background:#FFF;border:1px solid #E3DFD7;border-radius:8px;padding:16px;font-size:13.5px;color:#3A3732}.foot{margin-top:36px;padding-top:16px;border-top:1px solid #E3DFD7;font-size:12px;color:#7D786F;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
</style></head><body><main class="wrap">
<div class="top"><span>Weft Creator Pack</span><span>{{.Stage}} · {{.AssetCount}} curated items</span></div>
<section class="hero">
<h1>{{.Title}}</h1>
{{if .Summary}}<p class="summary">{{.Summary}}</p>{{end}}
<div class="meta"><span class="pill price">{{.PriceLabel}}</span><span class="pill">License: {{.License}}</span><span class="pill">Format: .weftpack (portable CAS archive)</span></div>
{{if .Tags}}<div class="tags">{{range .Tags}}<span class="tag">#{{.}}</span>{{end}}</div>{{end}}
</section>
<h2>Included Assets</h2>
<div class="list">{{range .Assets}}<article class="card"><div class="card-top"><span>{{.Kind}}</span><span>{{.Role}} · {{.SizeLabel}}</span></div><h3>{{.Title}}</h3>{{if .Desc}}<p>{{.Desc}}</p>{{end}}</article>{{else}}<p class="summary">No assets linked yet.</p>{{end}}</div>
{{if .Notes}}<h2>Pack Notes</h2><div class="doc">{{.Notes}}</div>{{end}}
<section class="install"><strong>Import into Weft Studio or CLI</strong><pre>weft pack import {{.Slug}}.weftpack</pre></section>
<footer class="foot"><span>Packaged with Weft — Local-first Creator Workbench</span><span>Slug: {{.Slug}}</span></footer>
</main></body></html>`))

func (s *Server) handleProjectShowcaseHTML(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	proj, err := st.GetProject(r.Context(), strings.TrimSpace(r.PathValue("id")))
	if err != nil {
		WriteError(w, err)
		return
	}
	type itemView struct{ Title, Kind, Role, SizeLabel, Desc string }
	items := make([]itemView, 0, len(proj.Assets))
	for _, pa := range proj.Assets {
		iv := itemView{Title: pa.AssetID, Kind: "asset", Role: string(pa.Role), SizeLabel: "—"}
		if pa.Asset != nil {
			iv.Title = SanitizeString(pa.Asset.Title)
			iv.Desc = SanitizeString(pa.Asset.Summary)
			if iv.Desc == "" {
				iv.Desc = SanitizeString(pa.Asset.Note)
			}
			if pa.Asset.Blob != nil {
				if pa.Asset.Blob.MediaKind != "" {
					iv.Kind = pa.Asset.Blob.MediaKind
				}
				iv.SizeLabel = fmtBytes(pa.Asset.Blob.Size)
			}
		}
		items = append(items, iv)
	}
	price := "Free"
	if proj.PriceCents > 0 {
		cur := proj.Currency
		if cur == "" {
			cur = "USD"
		}
		price = fmt.Sprintf("$%.2f %s", float64(proj.PriceCents)/100.0, cur)
	}
	lic := strings.ToUpper(string(proj.LicenseTier))
	if lic == "" {
		lic = "PERSONAL"
	}
	var buf bytes.Buffer
	_ = showcaseTmpl.Execute(&buf, map[string]any{
		"Title": SanitizeString(proj.Title), "Summary": SanitizeString(proj.Summary), "Stage": string(proj.Stage),
		"License": lic, "PriceLabel": price, "Slug": proj.Slug, "Tags": proj.Tags,
		"Assets": items, "AssetCount": len(items), "Notes": SanitizeString(proj.MarkdownDoc),
	})
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", showcaseCSP)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buf.Bytes())
}

func fmtBytes(b int64) string {
	switch {
	case b >= 1<<20:
		return fmt.Sprintf("%.1f MiB", float64(b)/(1<<20))
	case b >= 1<<10:
		return fmt.Sprintf("%.1f KiB", float64(b)/(1<<10))
	default:
		return fmt.Sprintf("%d B", b)
	}
}
