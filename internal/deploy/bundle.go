package deploy

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"html"
	"html/template"
	"io"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/license"
	"github.com/yeisme/weft/internal/vault/cas"
)

// SiteFile represents one compiled static file in a deployment bundle.
type SiteFile struct {
	Path    string
	Content []byte
}

// BundleOptions selects what to compile into a static site bundle.
type BundleOptions struct {
	TargetKind domain.DeployTargetKind
	ProjectID  string
	SiteName   string
	Locale     string // "bilingual" | "zh-CN" | "en"
}

const maxEmbedImageBytes = 160 << 10

var (
	reSafeSlug   = regexp.MustCompile(`[^a-z0-9-]+`)
	reMultiDash  = regexp.MustCompile(`-+`)
	reHexColor   = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
	reUnsafeCtrl = regexp.MustCompile(`[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]`)
)

// NormalizeLocale normalizes deployment HTML locale to "bilingual", "zh-CN", or "en".
func NormalizeLocale(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case s == "" || s == "bilingual":
		return "bilingual"
	case strings.HasPrefix(s, "zh"):
		return "zh-CN"
	default:
		return "en"
	}
}

// SanitizeSiteName returns a lowercase DNS/Vercel/Cloudflare Pages-compatible site slug.
func SanitizeSiteName(raw, fallback string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = reSafeSlug.ReplaceAllString(s, "-")
	s = reMultiDash.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if len(s) > 48 {
		s = strings.Trim(s[:48], "-")
	}
	if s == "" {
		return fallback
	}
	return s
}

func cleanText(s string) string {
	return reUnsafeCtrl.ReplaceAllString(domain.RedactSensitiveText(s), "")
}

func containsCJK(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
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

func pricingText(p domain.CreatorProject, loc string) string {
	isZH := loc == "zh-CN"
	if p.LicenseTier == domain.LicensePrivate {
		if isZH {
			return "私有"
		}
		return "Private"
	}
	if p.LicenseTier == domain.LicenseFree || p.PriceCents == 0 {
		if isZH {
			return "MIT · 免费"
		}
		return "MIT · Free"
	}
	cur := strings.ToUpper(strings.TrimSpace(p.Currency))
	if cur != "EUR" && cur != "CNY" {
		cur = "USD"
	}
	sym := map[string]string{"USD": "$", "EUR": "€", "CNY": "¥"}[cur]
	price := func(c float64) string { return fmt.Sprintf("%s%.2f %s", sym, c/100, cur) }
	base := float64(p.PriceCents)
	round := func(v float64) float64 { return max(100, math.Round(v/100)*100) }
	personal, commercial, team := base, round(base*2), round(base*4)
	if p.LicenseTier == domain.LicenseCommercial {
		if p.PriceCents >= 9900 {
			personal, commercial, team = round(base/4), round(base/2), base
		} else {
			personal, commercial, team = round(base/2), base, round(base*2.5)
		}
	}
	if isZH {
		return fmt.Sprintf("个人版 %s · 商用版 %s · 团队版 %s", price(personal), price(commercial), price(team))
	}
	return fmt.Sprintf("Personal %s · Commercial %s · Team %s", price(personal), price(commercial), price(team))
}

type noteBlock struct {
	Kind  string
	Lines []string
	Tone  string
	Title string
	Table [][]string
}

func compileNotes(doc string, titles map[string]string, unavail string) []noteBlock {
	doc = domain.ReplaceAssetRefs(doc, func(id string) string {
		if t, ok := titles[id]; ok {
			return t
		}
		return unavail
	})
	doc = domain.ReplaceNonAssetEntityLabels(doc)
	var blocks []noteBlock
	prev := ""
	calloutRe := regexp.MustCompile(`^>\s*\[!(tip|note|warning|important|caution)\][+-]?\s*(.*)$`)
	for _, rawLine := range strings.Split(doc, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			prev = ""
			continue
		}
		if m := calloutRe.FindStringSubmatch(line); len(m) == 3 {
			blocks = append(blocks, noteBlock{Kind: "callout", Tone: strings.ToLower(m[1]), Title: m[2]})
			prev = "callout"
			continue
		}
		if prev == "callout" && strings.HasPrefix(line, ">") {
			blocks[len(blocks)-1].Lines = append(blocks[len(blocks)-1].Lines, strings.TrimSpace(strings.TrimPrefix(line, ">")))
			continue
		}
		if strings.HasPrefix(line, "|") {
			if prev == "table" && markdownTableSeparator(line) {
				continue
			}
			cells := markdownTableCells(line)
			if len(cells) > 0 && len(blocks) > 0 && prev == "table" {
				blocks[len(blocks)-1].Table = append(blocks[len(blocks)-1].Table, cells)
				continue
			}
			if len(cells) > 0 {
				blocks = append(blocks, noteBlock{Kind: "table", Table: [][]string{cells}})
				prev = "table"
				continue
			}
		}
		kind := "paragraph"
		prefix, rest, _ := strings.Cut(line, " ")
		switch prefix {
		case "#", "##", "###", "####", "#####", "######":
			kind, line = "heading", rest
		case "-", "*", "+":
			kind, line = "list", rest
		}
		if prev != kind || kind == "heading" {
			blocks = append(blocks, noteBlock{Kind: kind})
		}
		last := &blocks[len(blocks)-1]
		last.Lines = append(last.Lines, line)
		prev = kind
	}
	return blocks
}

func markdownTableCells(line string) []string {
	parts := strings.Split(strings.Trim(strings.TrimSpace(line), "|"), "|")
	if len(parts) < 2 {
		return nil
	}
	for i := range parts {
		parts[i] = strings.TrimSpace(parts[i])
	}
	allSep := true
	for _, p := range parts {
		if !regexp.MustCompile(`^:?-{3,}:?$`).MatchString(p) {
			allSep = false
			break
		}
	}
	if allSep {
		return nil
	}
	return parts
}

func markdownTableSeparator(line string) bool {
	parts := strings.Split(strings.Trim(strings.TrimSpace(line), "|"), "|")
	if len(parts) < 2 {
		return false
	}
	for _, p := range parts {
		if !regexp.MustCompile(`^:?-{3,}:?$`).MatchString(strings.TrimSpace(p)) {
			return false
		}
	}
	return true
}

func deployInlineHTML(raw string) template.HTML {
	escaped := html.EscapeString(raw)
	escaped = regexp.MustCompile(`==([^=]+)==`).ReplaceAllString(escaped, `<mark>$1</mark>`)
	return template.HTML(escaped)
}

func tableRows(table [][]string) [][]string {
	if len(table) < 2 {
		return nil
	}
	return table[1:]
}

func (e *Engine) embedImage(ctx context.Context, asset *domain.Asset, budget *int, variants ...string) template.URL {
	if e.vault == nil || asset == nil || asset.Blob == nil || asset.Blob.MediaKind != "image" {
		return ""
	}
	for _, variant := range variants {
		f, meta, err := e.vault.OpenContent(ctx, asset.ID, variant)
		if err != nil {
			continue
		}
		allowed := meta.MIME == "image/png" || meta.MIME == "image/jpeg" || meta.MIME == "image/svg+xml"
		if !allowed || meta.Size <= 0 || meta.Size > maxEmbedImageBytes || base64.StdEncoding.EncodedLen(int(meta.Size)) > *budget {
			_ = f.Close()
			continue
		}
		raw, err := io.ReadAll(io.LimitReader(f, maxEmbedImageBytes+1))
		_ = f.Close()
		if err != nil || int64(len(raw)) != meta.Size {
			continue
		}
		uri := "data:" + meta.MIME + ";base64," + base64.StdEncoding.EncodeToString(raw)
		if len(uri) <= *budget {
			*budget -= len(uri)
			return template.URL(uri)
		}
	}
	return ""
}

// BuildSiteFiles compiles a static deployment site (index.html + vercel.json +
// wrangler.toml + README.deploy.md) for either a single project showcase or the
// unified Creator Portfolio Hub.
func (e *Engine) BuildSiteFiles(ctx context.Context, opts BundleOptions) (string, []SiteFile, string, error) {
	if e.store == nil {
		return "", nil, "", domain.NewError(domain.ErrDaemonRequired, "vault store unavailable")
	}
	target := opts.TargetKind
	if target == "" {
		target = domain.DeployTargetHub
	}
	if !target.Valid() {
		return "", nil, "", domain.NewError(domain.ErrInvalidArgument, "target must be 'project' or 'hub'")
	}
	locale := NormalizeLocale(opts.Locale)

	var (
		siteName string
		htmlRaw  []byte
		summary  string
		err      error
	)
	switch target {
	case domain.DeployTargetProject:
		if strings.TrimSpace(opts.ProjectID) == "" {
			return "", nil, "", domain.NewError(domain.ErrInvalidArgument, "project_id is required for project deployment")
		}
		siteName, htmlRaw, summary, err = e.renderProjectSite(ctx, strings.TrimSpace(opts.ProjectID), opts.SiteName, locale)
	case domain.DeployTargetHub:
		siteName, htmlRaw, summary, err = e.renderHubSite(ctx, opts.SiteName, locale)
	}
	if err != nil {
		return "", nil, "", err
	}

	vercelJSON := buildVercelJSON()
	wranglerTOML := buildWranglerTOML(siteName)
	readmeMD := buildDeployReadme(siteName, target, locale)

	files := []SiteFile{
		{Path: "index.html", Content: htmlRaw},
		{Path: "vercel.json", Content: vercelJSON},
		{Path: "wrangler.toml", Content: wranglerTOML},
		{Path: "README.deploy.md", Content: readmeMD},
	}
	return siteName, files, summary, nil
}

// BuildDeployZip compiles and zips a ready-to-deploy static bundle archive.
func (e *Engine) BuildDeployZip(ctx context.Context, opts BundleOptions) (string, []byte, string, error) {
	siteName, files, summary, err := e.BuildSiteFiles(ctx, opts)
	if err != nil {
		return "", nil, "", err
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	fixedTime := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, f := range files {
		hdr := &zip.FileHeader{
			Name:     f.Path,
			Method:   zip.Deflate,
			Modified: fixedTime,
		}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			_ = zw.Close()
			return "", nil, "", err
		}
		if _, err := w.Write(f.Content); err != nil {
			_ = zw.Close()
			return "", nil, "", err
		}
	}
	if err := zw.Close(); err != nil {
		return "", nil, "", err
	}
	filename := fmt.Sprintf("%s-deploy-bundle.zip", siteName)
	return filename, buf.Bytes(), fmt.Sprintf("%s (%s, %d files)", summary, fmtBytes(int64(buf.Len())), len(files)), nil
}

func (e *Engine) renderProjectSite(ctx context.Context, projectID, customSiteName, locale string) (string, []byte, string, error) {
	p, err := e.store.GetProject(ctx, projectID)
	if err != nil {
		return "", nil, "", err
	}
	if p.CoverAssetID != "" && !slices.ContainsFunc(p.Assets, func(link domain.ProjectAsset) bool { return link.AssetID == p.CoverAssetID }) {
		if a, aErr := e.store.GetAsset(ctx, p.CoverAssetID); aErr == nil {
			p.Assets = append(p.Assets, domain.ProjectAsset{AssetID: a.ID, Asset: &a})
		}
	}

	projTrans := map[string]domain.ContentTranslation{}
	if trs, tErr := e.store.ListTranslations(ctx, "project", p.ID); tErr == nil {
		for _, tr := range trs {
			projTrans[tr.Locale] = tr
		}
	}
	eligibleIDs := make([]string, 0, len(p.Assets))
	for _, pa := range p.Assets {
		if a := pa.Asset; a != nil && a.Blob != nil && a.PackExclusionReason() == "" {
			eligibleIDs = append(eligibleIDs, a.ID)
		}
	}
	assetTrans := map[string]map[string]domain.ContentTranslation{}
	if trs, tErr := e.store.ListTranslationsForEntities(ctx, "asset", eligibleIDs); tErr == nil {
		for _, tr := range trs {
			if assetTrans[tr.EntityID] == nil {
				assetTrans[tr.EntityID] = map[string]domain.ContentTranslation{}
			}
			assetTrans[tr.EntityID][tr.Locale] = tr
		}
	}

	type itemRow struct {
		TitleZH, TitleEN, DescZH, DescEN, Kind, Role, SizeLabel string
		Thumb                                                   template.URL
	}
	var items []itemRow
	var cover template.URL
	var palette []string
	titlesZH := map[string]string{}
	titlesEN := map[string]string{}
	budget, thumbs := 768<<10, 0

	for _, pa := range p.Assets {
		if a := pa.Asset; pa.AssetID == p.CoverAssetID && a != nil && a.Blob != nil && a.PackExclusionReason() == "" {
			cover = e.embedImage(ctx, a, &budget, "preview1024", "thumb256", "original")
		}
	}
	for _, pa := range p.Assets {
		a := pa.Asset
		if a == nil || a.Blob == nil || a.PackExclusionReason() != "" {
			continue
		}
		baseTitle := cleanText(a.Title)
		baseDesc := firstNonEmpty(cleanText(a.Summary), cleanText(a.Note))
		trZH := assetTrans[a.ID]["zh-CN"]
		trEN := assetTrans[a.ID]["en"]
		tZH := firstNonEmpty(cleanText(trZH.Title), baseTitle)
		dZH := firstNonEmpty(cleanText(trZH.Summary), cleanText(trZH.Note), baseDesc)
		tEN := firstNonEmpty(cleanText(trEN.Title), baseTitle)
		dEN := firstNonEmpty(cleanText(trEN.Summary), cleanText(trEN.Note), baseDesc)

		var thumb template.URL
		if a.Blob.MediaKind == "image" {
			if thumbs < 8 {
				thumb = e.embedImage(ctx, a, &budget, "thumb256", "original")
				if thumb != "" {
					thumbs++
				}
			}
			colors := a.Blob.Palette
			if len(palette) < 8 && len(colors) == 0 && a.Blob.AnalysisVersion == 0 && cas.IsRaster(a.Blob.MIME) {
				if blob, bErr := e.store.GetBlob(ctx, a.BlobSHA256); bErr == nil {
					colors = blob.Palette
				}
			}
			for _, c := range colors {
				if len(palette) < 8 && reHexColor.MatchString(c) && !slices.Contains(palette, c) {
					palette = append(palette, c)
				}
			}
		}
		titlesZH[a.ID] = tZH
		titlesEN[a.ID] = tEN
		items = append(items, itemRow{
			TitleZH: tZH, TitleEN: tEN, DescZH: dZH, DescEN: dEN,
			Kind: a.Blob.MediaKind, Role: string(pa.Role), SizeLabel: fmtBytes(a.Blob.Size), Thumb: thumb,
		})
	}

	baseT, baseS, baseD := cleanText(p.Title), cleanText(p.Summary), cleanText(p.MarkdownDoc)
	proActive := false
	if e.dataDir != "" {
		if ent, entErr := license.NewManager(e.dataDir).Entitlements(time.Now().UTC(), license.Usage{}); entErr == nil {
			proActive = ent.ProActive
		}
	}
	pZH, pEN := projTrans["zh-CN"], projTrans["en"]
	titleZH := firstNonEmpty(cleanText(pZH.Title), baseT)
	sumZH := firstNonEmpty(cleanText(pZH.Summary), baseS)
	docZH := firstNonEmpty(cleanText(pZH.MarkdownDoc), baseD)
	titleEN := firstNonEmpty(cleanText(pEN.Title), baseT)
	sumEN := firstNonEmpty(cleanText(pEN.Summary), baseS)
	docEN := firstNonEmpty(cleanText(pEN.MarkdownDoc), baseD)

	siteName := SanitizeSiteName(firstNonEmpty(customSiteName, p.Slug), "weft-pack")
	defaultZH := locale == "zh-CN" || (locale == "bilingual" && (containsCJK(baseT) || pZH.Title != ""))
	showToggle := locale == "bilingual"

	var buf bytes.Buffer
	err = projectSiteTmpl.Execute(&buf, map[string]any{
		"DefaultZH":  defaultZH,
		"ShowToggle": showToggle,
		"TitleZH":    titleZH, "TitleEN": titleEN,
		"SummaryZH": sumZH, "SummaryEN": sumEN,
		"PricingZH": pricingText(p, "zh-CN"), "PricingEN": pricingText(p, "en"),
		"Count":        len(items),
		"Slug":         SanitizeSiteName(p.Slug, "pack"),
		"Checkout":     safeHTTPS(p.ShowcaseURL),
		"Cover":        cover,
		"Palette":      palette,
		"Tags":         p.Tags,
		"Assets":       items,
		"NotesZH":      compileNotes(docZH, titlesZH, "未包含素材"),
		"NotesEN":      compileNotes(docEN, titlesEN, "Unavailable asset"),
		"HideBranding": proActive && p.HideBranding,
		"CustomFooter": func() string {
			if proActive {
				return strings.TrimSpace(p.CustomFooter)
			}
			return ""
		}(),
	})
	if err != nil {
		return "", nil, "", err
	}
	return siteName, buf.Bytes(), fmt.Sprintf("Project showcase %q (%d assets, %s)", titleEN, len(items), locale), nil
}

func (e *Engine) renderHubSite(ctx context.Context, customSiteName, locale string) (string, []byte, string, error) {
	allProjects, err := e.store.ListProjects(ctx, "")
	if err != nil {
		return "", nil, "", err
	}
	var selected []domain.CreatorProject
	for _, p := range allProjects {
		if p.Stage == domain.ProjectMonetized || p.Stage == domain.ProjectRealized {
			selected = append(selected, p)
		}
	}
	if len(selected) == 0 {
		selected = allProjects
	}

	projIDs := make([]string, len(selected))
	for i, p := range selected {
		projIDs[i] = p.ID
	}
	projTrans := map[string]map[string]domain.ContentTranslation{}
	if trs, tErr := e.store.ListTranslationsForEntities(ctx, "project", projIDs); tErr == nil {
		for _, tr := range trs {
			if projTrans[tr.EntityID] == nil {
				projTrans[tr.EntityID] = map[string]domain.ContentTranslation{}
			}
			projTrans[tr.EntityID][tr.Locale] = tr
		}
	}

	type hubPackCard struct {
		Slug       string
		Stage      string
		StageZH    string
		TitleZH    string
		TitleEN    string
		SummaryZH  string
		SummaryEN  string
		PricingZH  string
		PricingEN  string
		AssetCount int
		Tags       []string
		Cover      template.URL
		URL        string
	}
	stageMapZH := map[domain.ProjectStage]string{
		domain.ProjectIdea: "构思中", domain.ProjectBuilding: "构筑中",
		domain.ProjectRealized: "已落地", domain.ProjectMonetized: "已上架",
	}

	cards := make([]hubPackCard, 0, len(selected))
	budget := 768 << 10
	totalAssets := 0
	hasZHContent := false
	proActive := false
	if e.dataDir != "" {
		if ent, entErr := license.NewManager(e.dataDir).Entitlements(time.Now().UTC(), license.Usage{}); entErr == nil {
			proActive = ent.ProActive
		}
	}
	hubHideBranding := false
	hubFooter := ""

	for _, p := range selected {
		trZH := projTrans[p.ID]["zh-CN"]
		trEN := projTrans[p.ID]["en"]
		baseT, baseS := cleanText(p.Title), cleanText(p.Summary)
		if containsCJK(baseT) || trZH.Title != "" {
			hasZHContent = true
		}
		var cover template.URL
		if p.CoverAssetID != "" {
			if a, aErr := e.store.GetAsset(ctx, p.CoverAssetID); aErr == nil && a.PackExclusionReason() == "" {
				cover = e.embedImage(ctx, &a, &budget, "thumb256", "preview1024", "original")
			}
		}
		totalAssets += len(p.Assets)
		cards = append(cards, hubPackCard{
			Slug:       SanitizeSiteName(p.Slug, "pack"),
			Stage:      string(p.Stage),
			StageZH:    firstNonEmpty(stageMapZH[p.Stage], string(p.Stage)),
			TitleZH:    firstNonEmpty(cleanText(trZH.Title), baseT),
			TitleEN:    firstNonEmpty(cleanText(trEN.Title), baseT),
			SummaryZH:  firstNonEmpty(cleanText(trZH.Summary), baseS),
			SummaryEN:  firstNonEmpty(cleanText(trEN.Summary), baseS),
			PricingZH:  pricingText(p, "zh-CN"),
			PricingEN:  pricingText(p, "en"),
			AssetCount: len(p.Assets),
			Tags:       p.Tags,
			Cover:      cover,
			URL:        safeHTTPS(p.ShowcaseURL),
		})
		if proActive && p.HideBranding {
			hubHideBranding = true
		}
		if proActive && hubFooter == "" && strings.TrimSpace(p.CustomFooter) != "" {
			hubFooter = strings.TrimSpace(p.CustomFooter)
			hubHideBranding = true
		}
	}

	siteName := SanitizeSiteName(customSiteName, "weft-creator-hub")
	defaultZH := locale == "zh-CN" || (locale == "bilingual" && hasZHContent)
	showToggle := locale == "bilingual"

	var buf bytes.Buffer
	err = hubSiteTmpl.Execute(&buf, map[string]any{
		"DefaultZH":    defaultZH,
		"ShowToggle":   showToggle,
		"SiteName":     siteName,
		"PackCount":    len(cards),
		"TotalAssets":  totalAssets,
		"Packs":        cards,
		"HideBranding": hubHideBranding, "CustomFooter": hubFooter,
	})
	if err != nil {
		return "", nil, "", err
	}
	return siteName, buf.Bytes(), fmt.Sprintf("Creator Hub %q (%d packs, %d assets, %s)", siteName, len(cards), totalAssets, locale), nil
}

func safeHTTPS(raw string) string {
	s := strings.TrimSpace(raw)
	if strings.HasPrefix(s, "https://") {
		return s
	}
	return ""
}

func buildVercelJSON() []byte {
	return []byte(`{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "cleanUrls": true,
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "Referrer-Policy", "value": "no-referrer" },
        { "key": "Content-Security-Policy", "value": "default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; font-src data:" }
      ]
    }
  ]
}
`)
}

func buildWranglerTOML(siteName string) []byte {
	return []byte(fmt.Sprintf(`name = %q
pages_build_output_dir = "."
compatibility_date = "2026-01-01"
`, siteName))
}

func buildDeployReadme(siteName string, target domain.DeployTargetKind, locale string) []byte {
	return []byte(fmt.Sprintf(`# Weft Static Deploy Bundle — %s

Target: %s | Locale: %s
Pure HTML + CSS static site (zero JavaScript, strict CSP ready).

## Deploy to Vercel
`+"```bash"+`
npx vercel --prod
`+"```"+`

## Deploy to Cloudflare Pages
`+"```bash"+`
npx wrangler pages deploy . --project-name %s --branch main
`+"```"+`

Or drag and drop this extracted folder directly into Vercel / Cloudflare Pages Dashboard.
`, siteName, target, locale, siteName))
}

// Pure-CSS zero-script bilingual single-pack showcase template.
var projectSiteTmpl = template.Must(template.New("deploy_project_site").Funcs(template.FuncMap{"md": deployInlineHTML, "tableRows": tableRows}).Parse(`<!doctype html>
<html lang="{{if .DefaultZH}}zh-CN{{else}}en{{end}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{.TitleZH}} / {{.TitleEN}} — Weft</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#F7F5F1;color:#171717;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;-webkit-font-smoothing:antialiased}
.lang-radio{position:absolute;opacity:0;pointer-events:none}
#weft-lang-zh:checked ~ .wrap .i18n-en{display:none}
#weft-lang-en:checked ~ .wrap .i18n-zh{display:none}
.lang-switch{display:inline-flex;align-items:center;border:1px solid #DDD8CE;border-radius:999px;background:#FFF;padding:2px;gap:2px}
.lang-switch label{cursor:pointer;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:600;color:#6E6A63;user-select:none}
#weft-lang-zh:checked ~ .wrap label[for="weft-lang-zh"]{background:#171717;color:#F7F5F1}
#weft-lang-en:checked ~ .wrap label[for="weft-lang-en"]{background:#171717;color:#F7F5F1}
.wrap{max-width:880px;margin:0 auto;padding:40px 24px 72px}.top{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:1px solid #E3DFD7;padding-bottom:14px;font-size:12px;color:#6E6A63;letter-spacing:.04em}
.top-right{display:flex;align-items:center;gap:10px}.hero{padding:32px 0 28px;border-bottom:1px solid #E3DFD7}
.hero h1{margin:0 0 10px;font-size:34px;line-height:1.15;letter-spacing:-.025em}.summary{margin:0 0 20px;font-size:16px;color:#4B4842;max-width:680px}
.meta{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.pill{display:inline-flex;align-items:center;padding:5px 12px;border-radius:999px;border:1px solid #DDD8CE;background:#FFF;font-size:12px;font-weight:500}
.price{background:#171717;color:#F7F5F1;border-color:#171717;font-variant-numeric:tabular-nums}.tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}
.tag{font-size:12px;color:#66625B;background:#EFECE6;padding:2px 8px;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
h2{margin:28px 0 12px;font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#6E6A63}.list{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}
.card{background:#FFF;border:1px solid #E3DFD7;border-radius:12px;padding:14px}.card-top{display:flex;justify-content:space-between;gap:8px;font-size:11px;color:#78736A;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px}
.card h3{margin:0 0 6px;font-size:15px;line-height:1.3}.card p{margin:0;font-size:13px;color:#57534C}
.install{margin-top:28px;background:#FFF;border:1px solid #E3DFD7;border-radius:12px;padding:18px}pre{margin:10px 0 0;padding:12px 14px;border-radius:8px;background:#171717;color:#F3F1EC;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-x:auto}
.doc{margin-top:24px;background:#FFF;border:1px solid #E3DFD7;border-radius:12px;padding:18px;font-size:14px;color:#3A3732}.doc table{width:100%;border-collapse:collapse;margin:10px 0}.doc th,.doc td{border:1px solid #E3DFD7;padding:7px 9px;text-align:left}.doc th{background:#F7F5F1;font-weight:600}.doc mark{background:#F5D98B;border-radius:3px;padding:0 .18em}.weft-callout{margin:12px 0;padding:12px 14px;border-left:3px solid #C98245;border-radius:6px;background:#FFF4DF}.weft-callout.note{border-color:#6B8FB3;background:#EDF5FC}.weft-callout.important{border-color:#A54845;background:#FFF0EF}.weft-callout strong{display:block;margin-bottom:3px}.foot{margin-top:40px;padding-top:16px;border-top:1px solid #E3DFD7;font-size:12px;color:#7D786F;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
.banner,.thumb{display:block;width:100%;object-fit:cover}.banner{max-height:240px;margin:0 0 20px;border-radius:10px;border:1px solid #E3DFD7}.thumb{height:148px;margin-bottom:10px;border-radius:8px;border:1px solid #ECE8E0}
.palette{display:flex;margin:16px 0 0;border-radius:6px;overflow:hidden;border:1px solid #E3DFD7}.swatch{height:10px;flex:1}.buy{display:inline-flex;align-items:center;margin-top:16px;padding:10px 20px;background:#D95D39;color:#FFF;font-size:13px;font-weight:600;text-decoration:none;border-radius:8px}
</style></head><body>
<input class="lang-radio" type="radio" name="weft-lang" id="weft-lang-zh"{{if .DefaultZH}} checked{{end}}>
<input class="lang-radio" type="radio" name="weft-lang" id="weft-lang-en"{{if not .DefaultZH}} checked{{end}}>
<main class="wrap">
<div class="top">
  <span><span class="i18n-zh">Weft 创作作品包</span><span class="i18n-en">Weft Creator Pack</span></span>
  <div class="top-right">
    <span><span class="i18n-zh">共 {{.Count}} 项精选素材</span><span class="i18n-en">{{.Count}} curated items</span></span>
    {{if .ShowToggle}}<span class="lang-switch" role="group" aria-label="Language toggle"><label for="weft-lang-zh">中</label><label for="weft-lang-en">EN</label></span>{{end}}
  </div>
</div>
<section class="hero">
{{if .Cover}}<img class="banner" src="{{.Cover}}" alt="Pack cover">{{end}}
<h1><span class="i18n-zh">{{.TitleZH}}</span><span class="i18n-en">{{.TitleEN}}</span></h1>
{{if or .SummaryZH .SummaryEN}}<p class="summary"><span class="i18n-zh">{{.SummaryZH}}</span><span class="i18n-en">{{.SummaryEN}}</span></p>{{end}}
<div class="meta">
  <span class="pill price"><span class="i18n-zh">{{.PricingZH}}</span><span class="i18n-en">{{.PricingEN}}</span></span>
  <span class="pill"><span class="i18n-zh">格式：.weftpack</span><span class="i18n-en">Format: .weftpack</span></span>
</div>
{{if .Tags}}<div class="tags">{{range .Tags}}<span class="tag">#{{.}}</span>{{end}}</div>{{end}}
{{if .Checkout}}<a class="buy" href="{{.Checkout}}" target="_blank" rel="noopener noreferrer"><span class="i18n-zh">获取作品包</span><span class="i18n-en">Get Pack</span></a>{{end}}
{{if .Palette}}<div class="palette" aria-label="Pack colors">{{range .Palette}}<span class="swatch" title="{{.}}" style="background-color:{{.}}"></span>{{end}}</div>{{end}}
</section>
<h2><span class="i18n-zh">包含素材</span><span class="i18n-en">Included Assets</span></h2>
<div class="list">{{range .Assets}}<article class="card">{{if .Thumb}}<img class="thumb" src="{{.Thumb}}" alt="">{{end}}<div class="card-top"><span>{{.Kind}}</span><span>{{.Role}} · {{.SizeLabel}}</span></div><h3><span class="i18n-zh">{{.TitleZH}}</span><span class="i18n-en">{{.TitleEN}}</span></h3>{{if or .DescZH .DescEN}}<p><span class="i18n-zh">{{.DescZH}}</span><span class="i18n-en">{{.DescEN}}</span></p>{{end}}</article>{{else}}<p class="summary"><span class="i18n-zh">暂未关联公开素材。</span><span class="i18n-en">No assets linked yet.</span></p>{{end}}</div>
{{if or .NotesZH .NotesEN}}
<h2><span class="i18n-zh">作品说明</span><span class="i18n-en">Pack Notes</span></h2>
<div class="doc i18n-zh">{{range .NotesZH}}{{if eq .Kind "heading"}}<h3>{{md (index .Lines 0)}}</h3>{{else if eq .Kind "list"}}<ul>{{range .Lines}}<li>{{md .}}</li>{{end}}</ul>{{else if eq .Kind "table"}}<table><thead><tr>{{range (index .Table 0)}}<th>{{md .}}</th>{{end}}</tr></thead><tbody>{{range (tableRows .Table)}}<tr>{{range .}}<td>{{md .}}</td>{{end}}</tr>{{end}}</tbody></table>{{else if eq .Kind "callout"}}<div class="weft-callout {{.Tone}}"><strong>{{md .Title}}</strong>{{range .Lines}}<div>{{md .}}</div>{{end}}</div>{{else}}<p>{{range .Lines}}{{md .}} {{end}}</p>{{end}}{{end}}</div>
<div class="doc i18n-en">{{range .NotesEN}}{{if eq .Kind "heading"}}<h3>{{md (index .Lines 0)}}</h3>{{else if eq .Kind "list"}}<ul>{{range .Lines}}<li>{{md .}}</li>{{end}}</ul>{{else if eq .Kind "table"}}<table><thead><tr>{{range (index .Table 0)}}<th>{{md .}}</th>{{end}}</tr></thead><tbody>{{range (tableRows .Table)}}<tr>{{range .}}<td>{{md .}}</td>{{end}}</tr>{{end}}</tbody></table>{{else if eq .Kind "callout"}}<div class="weft-callout {{.Tone}}"><strong>{{md .Title}}</strong>{{range .Lines}}<div>{{md .}}</div>{{end}}</div>{{else}}<p>{{range .Lines}}{{md .}} {{end}}</p>{{end}}{{end}}</div>
{{end}}
<section class="install"><strong><span class="i18n-zh">导入到 Weft Studio 或命令行</span><span class="i18n-en">Import into Weft Studio or CLI</span></strong><pre>weft pack import {{.Slug}}.weftpack</pre></section>
<footer class="foot">{{if .HideBranding}}{{if .CustomFooter}}<span>{{.CustomFooter}}</span>{{end}}{{else}}<span><span class="i18n-zh">Built with Weft · 导入 .weftpack 一键复用</span><span class="i18n-en">Built with Weft — Import .weftpack in one click</span></span>{{end}}<span>{{.Slug}}</span></footer>
</main></body></html>`))

// Pure-CSS zero-script bilingual Swiss macOS Creator Portfolio Hub template.
var hubSiteTmpl = template.Must(template.New("deploy_hub_site").Parse(`<!doctype html>
<html lang="{{if .DefaultZH}}zh-CN{{else}}en{{end}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{.SiteName}} — Weft Creator Hub</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#F7F5F1;color:#171717;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;-webkit-font-smoothing:antialiased}
.ctrl-radio{position:absolute;opacity:0;pointer-events:none}
#weft-lang-zh:checked ~ .wrap .i18n-en{display:none}
#weft-lang-en:checked ~ .wrap .i18n-zh{display:none}
#hub-filter-monetized:checked ~ .wrap .pack-card:not([data-stage="monetized"]){display:none}
#hub-filter-realized:checked ~ .wrap .pack-card:not([data-stage="realized"]){display:none}
.pill-bar{display:inline-flex;align-items:center;border:1px solid #DDD8CE;border-radius:999px;background:#FFF;padding:3px;gap:2px}
.pill-bar label{cursor:pointer;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:500;color:#6E6A63;user-select:none}
#weft-lang-zh:checked ~ .wrap label[for="weft-lang-zh"],
#weft-lang-en:checked ~ .wrap label[for="weft-lang-en"],
#hub-filter-all:checked ~ .wrap label[for="hub-filter-all"],
#hub-filter-monetized:checked ~ .wrap label[for="hub-filter-monetized"],
#hub-filter-realized:checked ~ .wrap label[for="hub-filter-realized"]{background:#171717;color:#F7F5F1}
.wrap{max-width:1040px;margin:0 auto;padding:44px 24px 80px}
.topbar{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:1px solid #E3DFD7;padding-bottom:16px;font-size:12px;color:#6E6A63;letter-spacing:.04em}
.hero{padding:36px 0 32px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:20px;border-bottom:1px solid #E3DFD7}
.hero h1{margin:0 0 10px;font-size:38px;line-height:1.12;letter-spacing:-.03em}.hero p{margin:0;max-width:560px;font-size:16px;color:#4B4842}
.stats{display:flex;gap:18px;font-variant-numeric:tabular-nums}.stat{background:#FFF;border:1px solid #E3DFD7;border-radius:12px;padding:12px 18px;min-width:116px}
.stat b{display:block;font-size:22px;line-height:1.1;color:#171717}.stat span{font-size:12px;color:#6E6A63}
.controls{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin:24px 0 20px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px}
.pack-card{background:#FFF;border:1px solid #E3DFD7;border-radius:14px;overflow:hidden;display:flex;flex-direction:column}
.cover{display:block;width:100%;height:176px;object-fit:cover;border-bottom:1px solid #ECE8E0;background:#EFECE6}
.card-body{padding:18px;display:flex;flex-direction:column;flex:1;gap:10px}
.card-meta{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#6E6A63;letter-spacing:.04em;text-transform:uppercase}
.stage-badge{padding:2px 8px;border-radius:999px;background:#EFECE6;color:#3A3732;font-weight:600}
.pack-card h2{margin:0;font-size:19px;line-height:1.25;letter-spacing:-.015em;color:#171717}
.pack-card p{margin:0;font-size:13.5px;color:#57534C;flex:1}
.price-pill{display:inline-flex;align-self:flex-start;padding:4px 10px;border-radius:999px;background:#171717;color:#F7F5F1;font-size:12px;font-variant-numeric:tabular-nums}
.tags{display:flex;flex-wrap:wrap;gap:6px}.tag{font-size:11px;color:#66625B;background:#F3F0EA;padding:2px 7px;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.card-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;padding-top:10px;border-top:1px solid #EFECE6;margin-top:4px}
.cta{display:inline-flex;align-items:center;padding:7px 14px;border-radius:8px;background:#D95D39;color:#FFF;font-size:12.5px;font-weight:600;text-decoration:none}
.cli-hint{font:11.5px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:#6E6A63;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.foot{margin-top:48px;padding-top:18px;border-top:1px solid #E3DFD7;font-size:12px;color:#7D786F;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
</style></head><body>
<input class="ctrl-radio" type="radio" name="weft-lang" id="weft-lang-zh"{{if .DefaultZH}} checked{{end}}>
<input class="ctrl-radio" type="radio" name="weft-lang" id="weft-lang-en"{{if not .DefaultZH}} checked{{end}}>
<input class="ctrl-radio" type="radio" name="hub-filter" id="hub-filter-all" checked>
<input class="ctrl-radio" type="radio" name="hub-filter" id="hub-filter-monetized">
<input class="ctrl-radio" type="radio" name="hub-filter" id="hub-filter-realized">
<main class="wrap">
<header class="topbar">
  <span><span class="i18n-zh">Weft 创作者双语作品集</span><span class="i18n-en">Weft Creator Portfolio Hub</span></span>
  {{if .ShowToggle}}<span class="pill-bar" role="group" aria-label="Language"><label for="weft-lang-zh">中</label><label for="weft-lang-en">EN</label></span>{{end}}
</header>
<section class="hero">
  <div>
    <h1><span class="i18n-zh">精选创作作品包</span><span class="i18n-en">Curated Creator Packs</span></h1>
    <p><span class="i18n-zh">由本地优先工作台精选封装，支持双语浏览、内容寻址校验与 .weftpack 无损迁移。</span><span class="i18n-en">Hand-crafted packs compiled from a local-first workbench with bilingual docs and portable .weftpack archives.</span></p>
  </div>
  <div class="stats">
    <div class="stat"><b>{{.PackCount}}</b><span><span class="i18n-zh">精选作品包</span><span class="i18n-en">Published Packs</span></span></div>
    <div class="stat"><b>{{.TotalAssets}}</b><span><span class="i18n-zh">关联素材项</span><span class="i18n-en">Curated Assets</span></span></div>
  </div>
</section>
<div class="controls">
  <span class="pill-bar" role="group" aria-label="Filter packs">
    <label for="hub-filter-all"><span class="i18n-zh">全部</span><span class="i18n-en">All</span></label>
    <label for="hub-filter-monetized"><span class="i18n-zh">已上架</span><span class="i18n-en">Monetized</span></label>
    <label for="hub-filter-realized"><span class="i18n-zh">已落地</span><span class="i18n-en">Realized</span></label>
  </span>
</div>
<section class="grid">
{{range .Packs}}
<article class="pack-card" data-stage="{{.Stage}}">
  {{if .Cover}}<img class="cover" src="{{.Cover}}" alt="">{{end}}
  <div class="card-body">
    <div class="card-meta"><span class="stage-badge"><span class="i18n-zh">{{.StageZH}}</span><span class="i18n-en">{{.Stage}}</span></span><span>{{.AssetCount}} <span class="i18n-zh">项素材</span><span class="i18n-en">assets</span></span></div>
    <h2><span class="i18n-zh">{{.TitleZH}}</span><span class="i18n-en">{{.TitleEN}}</span></h2>
    {{if or .SummaryZH .SummaryEN}}<p><span class="i18n-zh">{{.SummaryZH}}</span><span class="i18n-en">{{.SummaryEN}}</span></p>{{end}}
    <span class="price-pill"><span class="i18n-zh">{{.PricingZH}}</span><span class="i18n-en">{{.PricingEN}}</span></span>
    {{if .Tags}}<div class="tags">{{range .Tags}}<span class="tag">#{{.}}</span>{{end}}</div>{{end}}
    <div class="card-foot">
      <code class="cli-hint">weft pack import {{.Slug}}.weftpack</code>
      {{if .URL}}<a class="cta" href="{{.URL}}" target="_blank" rel="noopener noreferrer"><span class="i18n-zh">查看作品</span><span class="i18n-en">View Pack</span></a>{{end}}
    </div>
  </div>
</article>
{{else}}
<p><span class="i18n-zh">暂无可展示的作品包，请在 Weft Studio 打包变现页面发布作品。</span><span class="i18n-en">No packs ready yet. Publish a pack from Weft Studio to populate this hub.</span></p>
{{end}}
</section>
<footer class="foot">{{if .HideBranding}}{{if .CustomFooter}}<span>{{.CustomFooter}}</span>{{end}}{{else}}<span><span class="i18n-zh">Built with Weft · 导入 .weftpack 一键复用</span><span class="i18n-en">Built with Weft — Import .weftpack in one click</span></span>{{end}}<span>{{.SiteName}}</span></footer>
</main></body></html>`))
