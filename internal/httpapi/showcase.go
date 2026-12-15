package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"html"
	"html/template"
	"io"
	"math"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/pkg/apitypes"
)

const showcaseCSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"

type showcaseLabels struct {
	LangAttr    string
	TopBrand    string
	ItemsUnit   string
	FormatLabel string
	BuyLabel    string
	AssetsTitle string
	NoAssets    string
	NotesTitle  string
	InstallHead string
	FooterBrand string
	SlugLabel   string
	StageLabel  string
}

func labelsForLocale(loc string, stage domain.ProjectStage, count int) showcaseLabels {
	if loc == "zh-CN" {
		stageZH := map[domain.ProjectStage]string{
			domain.ProjectIdea: "构思中", domain.ProjectBuilding: "构筑中",
			domain.ProjectRealized: "已落地", domain.ProjectMonetized: "已上架",
		}[stage]
		if stageZH == "" {
			stageZH = string(stage)
		}
		return showcaseLabels{
			LangAttr:    "zh-CN",
			TopBrand:    "Weft 创作作品包",
			ItemsUnit:   fmt.Sprintf("%s · 共 %d 项精选素材", stageZH, count),
			FormatLabel: "格式：.weftpack（可迁移内容寻址封装包）",
			BuyLabel:    "获取作品包",
			AssetsTitle: "包含素材",
			NoAssets:    "暂未关联公开素材。",
			NotesTitle:  "作品说明",
			InstallHead: "导入到 Weft Studio 或命令行",
			FooterBrand: "Built with Weft · 导入 .weftpack 一键复用",
			SlugLabel:   "标识",
			StageLabel:  stageZH,
		}
	}
	return showcaseLabels{
		LangAttr:    "en",
		TopBrand:    "Weft Creator Pack",
		ItemsUnit:   fmt.Sprintf("%s · %d curated items", stage, count),
		FormatLabel: "Format: .weftpack (portable CAS archive)",
		BuyLabel:    "Get Pack",
		AssetsTitle: "Included Assets",
		NoAssets:    "No assets linked yet.",
		NotesTitle:  "Pack Notes",
		InstallHead: "Import into Weft Studio or CLI",
		FooterBrand: "Built with Weft — Import .weftpack in one click",
		SlugLabel:   "Slug",
		StageLabel:  string(stage),
	}
}

var showcaseTmpl = template.Must(template.New("showcase").Funcs(template.FuncMap{"showcaseInline": showcaseInline, "tableRows": tableRowsHTTP}).Parse(`<!doctype html>
<html lang="{{.Labels.LangAttr}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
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
.doc{margin-top:24px;background:#FFF;border:1px solid #E3DFD7;border-radius:8px;padding:16px;font-size:13.5px;color:#3A3732}.foot{margin-top:36px;padding-top:16px;border-top:1px solid #E3DFD7;font-size:12px;color:#7D786F;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
.doc table{width:100%;border-collapse:collapse;margin:10px 0}.doc th,.doc td{border:1px solid #E3DFD7;padding:7px 9px;text-align:left}.doc th{background:#F7F5F1;font-weight:600}.doc mark{background:#F5D98B;color:inherit;padding:0 .18em;border-radius:3px}.weft-callout{margin:12px 0;padding:12px 14px;border-left:3px solid #C98245;border-radius:6px;background:#FFF4DF}.weft-callout.note{border-color:#6B8FB3;background:#EDF5FC}.weft-callout.warning,.weft-callout.caution{border-color:#C98245;background:#FFF4DF}.weft-callout.important{border-color:#A54845;background:#FFF0EF}.weft-callout strong{display:block;margin-bottom:3px}
.banner,.thumb{display:block;width:100%;object-fit:cover}.banner{max-height:210px;margin:0 0 18px;border-radius:6px;border:1px solid #E3DFD7}.thumb{height:140px;margin-bottom:10px;border-radius:5px;border:1px solid #ECE8E0}.palette{display:flex;margin:14px 0;border-radius:4px;overflow:hidden;border:1px solid #E3DFD7}.swatch{height:10px;flex:1}.buy{display:inline-flex;align-items:center;margin-top:16px;padding:9px 18px;background:#171717;color:#F7F5F1;font-size:13px;font-weight:500;text-decoration:none;border-radius:6px}
</style></head><body><main class="wrap">
<div class="top"><span>{{.Labels.TopBrand}}</span><span>{{.Labels.ItemsUnit}}</span></div>
<section class="hero">
{{if .Cover}}<img class="banner" src="{{.Cover}}" alt="Pack cover">{{end}}
<h1>{{.Title}}</h1>
{{if .Summary}}<p class="summary">{{.Summary}}</p>{{end}}
<div class="meta"><span class="pill price">{{.Pricing}}</span><span class="pill">{{.Labels.FormatLabel}}</span></div>
{{if .Tags}}<div class="tags">{{range .Tags}}<span class="tag">#{{.}}</span>{{end}}</div>{{end}}
{{if .Checkout}}<a class="buy" href="{{.Checkout}}" target="_blank" rel="noopener noreferrer">{{.Labels.BuyLabel}}</a>{{end}}
{{if .Palette}}<div class="palette" aria-label="Pack colors">{{range .Palette}}<span class="swatch" title="{{.}}" style="background-color:{{.}}"></span>{{end}}</div>{{end}}
</section>
<h2>{{.Labels.AssetsTitle}}</h2>
<div class="list">{{range .Assets}}<article class="card">{{if .Thumb}}<img class="thumb" src="{{.Thumb}}" alt="">{{end}}<div class="card-top"><span>{{.Kind}}</span><span>{{.Role}} · {{.SizeLabel}}</span></div><h3>{{.Title}}</h3>{{if .Desc}}<p>{{.Desc}}</p>{{end}}</article>{{else}}<p class="summary">{{.Labels.NoAssets}}</p>{{end}}</div>
{{if .Notes}}<h2>{{.Labels.NotesTitle}}</h2><div class="doc">{{range .Notes}}{{if eq .Kind "heading"}}<h3>{{index .Lines 0}}</h3>{{else if eq .Kind "list"}}<ul>{{range .Lines}}<li>{{showcaseInline .}}</li>{{end}}</ul>{{else if eq .Kind "table"}}<table><thead><tr>{{range (index .Table 0)}}<th>{{showcaseInline .}}</th>{{end}}</tr></thead><tbody>{{range (tableRows .Table)}}<tr>{{range .}}<td>{{showcaseInline .}}</td>{{end}}</tr>{{end}}</tbody></table>{{else if eq .Kind "callout"}}<div class="weft-callout {{.Tone}}"><strong>{{.Title}}</strong>{{range .Lines}}<div>{{showcaseInline .}}</div>{{end}}</div>{{else}}<p>{{range .Lines}}{{showcaseInline .}} {{end}}</p>{{end}}{{end}}</div>{{end}}
<section class="install"><strong>{{.Labels.InstallHead}}</strong><pre>weft pack import {{.Slug}}.weftpack</pre></section>
<footer class="foot">{{if .HideBranding}}{{if .CustomFooter}}<span>{{.CustomFooter}}</span>{{end}}{{else}}<span>{{.Labels.FooterBrand}}</span>{{end}}<span>{{.Labels.SlugLabel}}: {{.Slug}}</span></footer>
</main></body></html>`))

// Pure-CSS zero-script self-contained bilingual storefront HTML using :checked radio inputs,
// fully compatible with strict `sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:` CSP.
var bilingualShowcaseTmpl = template.Must(template.New("bilingual_showcase").Funcs(template.FuncMap{"showcaseInline": showcaseInline, "tableRows": tableRowsHTTP}).Parse(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{.TitleZH}} / {{.TitleEN}} — Weft Pack Showcase</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#F7F5F1;color:#171717;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;-webkit-font-smoothing:antialiased}
.lang-radio{position:absolute;opacity:0;pointer-events:none}
#weft-lang-zh:checked ~ .wrap .i18n-en{display:none}
#weft-lang-en:checked ~ .wrap .i18n-zh{display:none}
.lang-switch{display:inline-flex;align-items:center;border:1px solid #DDD8CE;border-radius:999px;background:#FFF;padding:2px;gap:2px}
.lang-switch label{cursor:pointer;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:600;color:#6E6A63;user-select:none;letter-spacing:.02em}
#weft-lang-zh:checked ~ .wrap label[for="weft-lang-zh"]{background:#171717;color:#F7F5F1}
#weft-lang-en:checked ~ .wrap label[for="weft-lang-en"]{background:#171717;color:#F7F5F1}
.wrap{max-width:860px;margin:0 auto;padding:40px 24px 64px}.top{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:1px solid #E3DFD7;padding-bottom:14px;font-size:12px;color:#6E6A63;letter-spacing:.04em}
.top-right{display:flex;align-items:center;gap:10px}
.hero{padding:32px 0 28px;border-bottom:1px solid #E3DFD7}.hero h1{margin:0 0 10px;font-size:34px;line-height:1.15;letter-spacing:-.025em}.summary{margin:0 0 20px;font-size:16px;color:#4B4842;max-width:680px}
.meta{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.pill{display:inline-flex;align-items:center;padding:5px 11px;border-radius:999px;border:1px solid #DDD8CE;background:#FFF;font-size:12px;font-weight:500}.price{background:#171717;color:#F7F5F1;border-color:#171717;font-variant-numeric:tabular-nums}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}.tag{font-size:12px;color:#66625B;background:#EFECE6;padding:2px 8px;border-radius:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
h2{margin:28px 0 12px;font-size:14px;text-transform:uppercase;letter-spacing:.08em;color:#6E6A63}.list{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.card{background:#FFF;border:1px solid #E3DFD7;border-radius:8px;padding:14px}.card-top{display:flex;justify-content:space-between;gap:8px;font-size:11px;color:#78736A;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px}
.card h3{margin:0 0 6px;font-size:15px;line-height:1.3}.card p{margin:0;font-size:13px;color:#57534C}
.install{margin-top:28px;background:#FFF;border:1px solid #E3DFD7;border-radius:8px;padding:18px}pre{margin:10px 0 0;padding:12px 14px;border-radius:6px;background:#171717;color:#F3F1EC;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-x:auto}
.doc{margin-top:24px;background:#FFF;border:1px solid #E3DFD7;border-radius:8px;padding:16px;font-size:13.5px;color:#3A3732}.doc table{width:100%;border-collapse:collapse;margin:10px 0}.doc th,.doc td{border:1px solid #E3DFD7;padding:7px 9px;text-align:left}.doc th{background:#F7F5F1;font-weight:600}.doc mark{background:#F5D98B;color:inherit;padding:0 .18em;border-radius:3px}.weft-callout{margin:12px 0;padding:12px 14px;border-left:3px solid #C98245;border-radius:6px;background:#FFF4DF}.weft-callout.note{border-color:#6B8FB3;background:#EDF5FC}.weft-callout.warning,.weft-callout.caution{border-color:#C98245;background:#FFF4DF}.weft-callout.important{border-color:#A54845;background:#FFF0EF}.weft-callout strong{display:block;margin-bottom:3px}.foot{margin-top:36px;padding-top:16px;border-top:1px solid #E3DFD7;font-size:12px;color:#7D786F;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
.banner,.thumb{display:block;width:100%;object-fit:cover}.banner{max-height:210px;margin:0 0 18px;border-radius:6px;border:1px solid #E3DFD7}.thumb{height:140px;margin-bottom:10px;border-radius:5px;border:1px solid #ECE8E0}.palette{display:flex;margin:14px 0;border-radius:4px;overflow:hidden;border:1px solid #E3DFD7}.swatch{height:10px;flex:1}.buy{display:inline-flex;align-items:center;margin-top:16px;padding:9px 18px;background:#171717;color:#F7F5F1;font-size:13px;font-weight:500;text-decoration:none;border-radius:6px}
</style></head><body>
<input class="lang-radio" type="radio" name="weft-lang" id="weft-lang-zh"{{if .DefaultZH}} checked{{end}}>
<input class="lang-radio" type="radio" name="weft-lang" id="weft-lang-en"{{if not .DefaultZH}} checked{{end}}>
<main class="wrap">
<div class="top">
  <span><span class="i18n-zh">{{.LabelsZH.TopBrand}}</span><span class="i18n-en">{{.LabelsEN.TopBrand}}</span></span>
  <div class="top-right">
    <span><span class="i18n-zh">{{.LabelsZH.ItemsUnit}}</span><span class="i18n-en">{{.LabelsEN.ItemsUnit}}</span></span>
    <span class="lang-switch" role="group" aria-label="Language toggle">
      <label for="weft-lang-zh">中</label>
      <label for="weft-lang-en">EN</label>
    </span>
  </div>
</div>
<section class="hero">
{{if .Cover}}<img class="banner" src="{{.Cover}}" alt="Pack cover">{{end}}
<h1><span class="i18n-zh">{{.TitleZH}}</span><span class="i18n-en">{{.TitleEN}}</span></h1>
{{if or .SummaryZH .SummaryEN}}<p class="summary"><span class="i18n-zh">{{.SummaryZH}}</span><span class="i18n-en">{{.SummaryEN}}</span></p>{{end}}
<div class="meta">
  <span class="pill price"><span class="i18n-zh">{{.PricingZH}}</span><span class="i18n-en">{{.PricingEN}}</span></span>
  <span class="pill"><span class="i18n-zh">{{.LabelsZH.FormatLabel}}</span><span class="i18n-en">{{.LabelsEN.FormatLabel}}</span></span>
</div>
{{if .Tags}}<div class="tags">{{range .Tags}}<span class="tag">#{{.}}</span>{{end}}</div>{{end}}
{{if .Checkout}}<a class="buy" href="{{.Checkout}}" target="_blank" rel="noopener noreferrer"><span class="i18n-zh">{{.LabelsZH.BuyLabel}}</span><span class="i18n-en">{{.LabelsEN.BuyLabel}}</span></a>{{end}}
{{if .Palette}}<div class="palette" aria-label="Pack colors">{{range .Palette}}<span class="swatch" title="{{.}}" style="background-color:{{.}}"></span>{{end}}</div>{{end}}
</section>
<h2><span class="i18n-zh">{{.LabelsZH.AssetsTitle}}</span><span class="i18n-en">{{.LabelsEN.AssetsTitle}}</span></h2>
<div class="list">{{range .Assets}}<article class="card">{{if .Thumb}}<img class="thumb" src="{{.Thumb}}" alt="">{{end}}<div class="card-top"><span>{{.Kind}}</span><span>{{.Role}} · {{.SizeLabel}}</span></div><h3><span class="i18n-zh">{{.TitleZH}}</span><span class="i18n-en">{{.TitleEN}}</span></h3>{{if or .DescZH .DescEN}}<p><span class="i18n-zh">{{.DescZH}}</span><span class="i18n-en">{{.DescEN}}</span></p>{{end}}</article>{{else}}<p class="summary"><span class="i18n-zh">{{.LabelsZH.NoAssets}}</span><span class="i18n-en">{{.LabelsEN.NoAssets}}</span></p>{{end}}</div>
{{if or .NotesZH .NotesEN}}
<h2><span class="i18n-zh">{{.LabelsZH.NotesTitle}}</span><span class="i18n-en">{{.LabelsEN.NotesTitle}}</span></h2>
<div class="doc i18n-zh">{{range .NotesZH}}{{if eq .Kind "heading"}}<h3>{{index .Lines 0}}</h3>{{else if eq .Kind "list"}}<ul>{{range .Lines}}<li>{{showcaseInline .}}</li>{{end}}</ul>{{else if eq .Kind "table"}}<table><thead><tr>{{range (index .Table 0)}}<th>{{showcaseInline .}}</th>{{end}}</tr></thead><tbody>{{range (tableRows .Table)}}<tr>{{range .}}<td>{{showcaseInline .}}</td>{{end}}</tr>{{end}}</tbody></table>{{else if eq .Kind "callout"}}<div class="weft-callout {{.Tone}}"><strong>{{.Title}}</strong>{{range .Lines}}<div>{{showcaseInline .}}</div>{{end}}</div>{{else}}<p>{{range .Lines}}{{showcaseInline .}} {{end}}</p>{{end}}{{end}}</div>
<div class="doc i18n-en">{{range .NotesEN}}{{if eq .Kind "heading"}}<h3>{{index .Lines 0}}</h3>{{else if eq .Kind "list"}}<ul>{{range .Lines}}<li>{{showcaseInline .}}</li>{{end}}</ul>{{else if eq .Kind "table"}}<table><thead><tr>{{range (index .Table 0)}}<th>{{showcaseInline .}}</th>{{end}}</tr></thead><tbody>{{range (tableRows .Table)}}<tr>{{range .}}<td>{{showcaseInline .}}</td>{{end}}</tr>{{end}}</tbody></table>{{else if eq .Kind "callout"}}<div class="weft-callout {{.Tone}}"><strong>{{.Title}}</strong>{{range .Lines}}<div>{{showcaseInline .}}</div>{{end}}</div>{{else}}<p>{{range .Lines}}{{showcaseInline .}} {{end}}</p>{{end}}{{end}}</div>
{{end}}
<section class="install"><strong><span class="i18n-zh">{{.LabelsZH.InstallHead}}</span><span class="i18n-en">{{.LabelsEN.InstallHead}}</span></strong><pre>weft pack import {{.Slug}}.weftpack</pre></section>
<footer class="foot">{{if .HideBranding}}{{if .CustomFooter}}<span>{{.CustomFooter}}</span>{{end}}{{else}}<span><span class="i18n-zh">{{.LabelsZH.FooterBrand}}</span><span class="i18n-en">{{.LabelsEN.FooterBrand}}</span></span>{{end}}<span>{{.LabelsEN.SlugLabel}}: {{.Slug}}</span></footer>
</main></body></html>`))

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

func containsCJK(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

// Include a separately selected cover exactly once, as the pack exporter does.
func (s *Server) storefrontProject(w http.ResponseWriter, r *http.Request) (domain.CreatorProject, bool) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return domain.CreatorProject{}, false
	}
	p, err := st.GetProject(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return p, false
	}
	if p.CoverAssetID != "" && !slices.ContainsFunc(p.Assets, func(link domain.ProjectAsset) bool { return link.AssetID == p.CoverAssetID }) {
		if a, err := st.GetAsset(r.Context(), p.CoverAssetID); err == nil {
			p.Assets = append(p.Assets, domain.ProjectAsset{AssetID: a.ID, Asset: &a})
		}
	}
	return p, true
}

func (s *Server) handlePackAudit(w http.ResponseWriter, r *http.Request) {
	p, ok := s.storefrontProject(w, r)
	if !ok {
		return
	}
	audit := apitypes.PackAuditResponse{
		ProjectID: p.ID, HasSummary: strings.TrimSpace(p.Summary) != "", HasCheckoutURL: validCheckout(p.ShowcaseURL),
		Warnings: []string{}, Items: []apitypes.PackAuditItemDTO{},
	}
	for _, pa := range p.Assets {
		a := pa.Asset
		if a == nil || a.Blob == nil {
			continue
		}
		reason := a.PackExclusionReason()
		audit.Items = append(audit.Items, apitypes.PackAuditItemDTO{
			AssetID: a.ID, Title: SanitizeString(a.Title), Role: string(pa.Role),
			MediaKind: a.Blob.MediaKind, SizeBytes: a.Blob.Size, Excluded: reason != "", Reason: reason,
		})
		if reason != "" {
			audit.SkippedPrivateCount++
			continue
		}
		audit.EligibleCount++
		audit.TotalBytes += a.Blob.Size
		if a.ID == p.CoverAssetID {
			audit.HasCover = true
		}
	}
	audit.ReadyToShip = audit.HasSummary && audit.EligibleCount > 0
	if n := audit.SkippedPrivateCount; n > 0 {
		noun := "asset"
		if n > 1 {
			noun = "assets"
		}
		audit.Warnings = append(audit.Warnings, fmt.Sprintf("%d private/restricted %s will be excluded from public .weftpack exports", n, noun))
	}
	WriteJSON(w, http.StatusOK, audit)
}

type noteBlock struct {
	Kind  string
	Lines []string
	Tone  string
	Title string
	Table [][]string
}

func storefrontNotes(doc string, titles map[string]string, unavailLabel string) []noteBlock {
	if unavailLabel == "" {
		unavailLabel = "Unavailable asset"
	}
	doc = domain.ReplaceAssetRefs(doc, func(id string) string {
		if t, ok := titles[id]; ok {
			return t
		}
		return unavailLabel
	})
	doc = domain.ReplaceNonAssetEntityLabels(doc)
	var blocks []noteBlock
	prev := ""
	calloutRe := regexp.MustCompile(`^>\s*\[!(tip|note|warning|important|caution)\][+-]?\s*(.*)$`)
	for line := range strings.SplitSeq(doc, "\n") {
		line = strings.TrimSpace(line)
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
			line = renderShowcaseInline(strings.TrimSpace(strings.TrimPrefix(line, ">")))
			blocks[len(blocks)-1].Lines = append(blocks[len(blocks)-1].Lines, line)
			continue
		}
		if strings.HasPrefix(line, "|") {
			if prev == "table" && markdownTableSeparatorHTTP(line) {
				continue
			}
			cells := markdownTableCellsHTTP(line)
			if len(cells) > 0 && prev == "table" {
				blocks[len(blocks)-1].Table = append(blocks[len(blocks)-1].Table, cells)
				continue
			}
			if len(cells) > 0 {
				blocks = append(blocks, noteBlock{Kind: "table", Table: [][]string{cells}})
				prev = "table"
				continue
			}
		}
		if strings.HasPrefix(line, ">") {
			line = strings.TrimSpace(strings.TrimPrefix(line, ">"))
		}
		line = renderShowcaseInline(line)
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

func markdownTableCellsHTTP(line string) []string {
	parts := strings.Split(strings.Trim(strings.TrimSpace(line), "|"), "|")
	if len(parts) < 2 {
		return nil
	}
	allSep := true
	for i := range parts {
		parts[i] = strings.TrimSpace(parts[i])
		if !regexp.MustCompile(`^:?-{3,}:?$`).MatchString(parts[i]) {
			allSep = false
		}
	}
	if allSep {
		return nil
	}
	return parts
}

func markdownTableSeparatorHTTP(line string) bool {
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

var showcaseHighlightRe = regexp.MustCompile(`==([^=]+)==`)

func tableRowsHTTP(table [][]string) [][]string {
	if len(table) < 2 {
		return nil
	}
	return table[1:]
}

func showcaseInline(line string) template.HTML {
	escaped := html.EscapeString(line)
	return template.HTML(showcaseHighlightRe.ReplaceAllString(escaped, `<mark>$1</mark>`))
}

func renderShowcaseInline(line string) string {
	return line
}

func pricingForLocale(p domain.CreatorProject, loc string) string {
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
	cur := projectCurrency(p.Currency)
	price := func(cents float64) string {
		symbol := map[string]string{"USD": "$", "EUR": "€", "CNY": "¥"}[cur]
		return fmt.Sprintf("%s%.2f %s", symbol, cents/100, cur)
	}
	base := float64(p.PriceCents)
	rounded := func(v float64) float64 { return max(100, math.Round(v/100)*100) }
	personal, commercial, team := base, rounded(base*2), rounded(base*4)
	if p.LicenseTier == domain.LicenseCommercial {
		if p.PriceCents >= 9900 {
			personal, commercial, team = rounded(base/4), rounded(base/2), base
		} else {
			personal, commercial, team = rounded(base/2), base, rounded(base*2.5)
		}
	}
	if isZH {
		return fmt.Sprintf("个人版 %s · 商用版 %s · 团队版 %s", price(personal), price(commercial), price(team))
	}
	return fmt.Sprintf("Personal %s · Commercial %s · Team %s", price(personal), price(commercial), price(team))
}

const maxStorefrontImage = 160 << 10

func (s *Server) embedImage(ctx context.Context, asset *domain.Asset, budget *int, variants ...string) template.URL {
	if asset.Blob.MediaKind != "image" {
		return ""
	}
	for _, variant := range variants {
		f, meta, err := s.vaultSvc.OpenContent(ctx, asset.ID, variant)
		if err != nil {
			continue
		}
		allowed := meta.MIME == "image/png" || meta.MIME == "image/jpeg" || meta.MIME == "image/svg+xml"
		if !allowed || meta.Size <= 0 || meta.Size > maxStorefrontImage || base64.StdEncoding.EncodedLen(int(meta.Size)) > *budget {
			f.Close()
			continue
		}
		raw, err := io.ReadAll(io.LimitReader(f, maxStorefrontImage+1))
		f.Close()
		if err != nil || int64(len(raw)) != meta.Size {
			continue
		}
		uri := "data:" + meta.MIME + ";base64," + base64.StdEncoding.EncodeToString(raw)
		size := len(uri) + 4*strings.Count(uri, "+")
		if size <= *budget {
			*budget -= size
			return template.URL(uri)
		}
	}
	return ""
}

var swatchColor = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
var unsafeFilename = regexp.MustCompile(`[^\pL\pN._-]+`)

func firstStrLocal(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}

func (s *Server) handleProjectShowcaseHTML(w http.ResponseWriter, r *http.Request) {
	p, ok := s.storefrontProject(w, r)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}

	rawLoc := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("locale")))
	mode := "en"
	switch {
	case rawLoc == "bilingual":
		mode = "bilingual"
	case strings.HasPrefix(rawLoc, "zh"):
		mode = "zh-CN"
	default:
		mode = "en"
	}

	// Load optional translations for project + eligible assets in 2 small queries.
	projTrans := map[string]domain.ContentTranslation{}
	if trs, err := st.ListTranslations(r.Context(), "project", p.ID); err == nil {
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
	if trs, err := st.ListTranslationsForEntities(r.Context(), "asset", eligibleIDs); err == nil {
		for _, tr := range trs {
			if assetTrans[tr.EntityID] == nil {
				assetTrans[tr.EntityID] = map[string]domain.ContentTranslation{}
			}
			assetTrans[tr.EntityID][tr.Locale] = tr
		}
	}

	type singleItem struct {
		Title, Desc, Kind, Role, SizeLabel string
		Thumb                              template.URL
	}
	type biItem struct {
		TitleZH, TitleEN, DescZH, DescEN, Kind, Role, SizeLabel string
		Thumb                                                   template.URL
	}
	var items []singleItem
	var biItems []biItem
	var cover template.URL
	var palette []string
	titlesSingle := map[string]string{}
	titlesZH := map[string]string{}
	titlesEN := map[string]string{}
	budget, thumbs := 768<<10, 0
	for _, pa := range p.Assets {
		if a := pa.Asset; pa.AssetID == p.CoverAssetID && a != nil && a.Blob != nil && a.PackExclusionReason() == "" {
			cover = s.embedImage(r.Context(), a, &budget, "preview1024", "thumb256", "original")
		}
	}
	for _, pa := range p.Assets {
		a := pa.Asset
		if a == nil || a.Blob == nil || a.PackExclusionReason() != "" {
			continue
		}
		baseTitle := SanitizeString(a.Title)
		baseDesc := firstStrLocal(SanitizeString(a.Summary), SanitizeString(a.Note))
		trZH := assetTrans[a.ID]["zh-CN"]
		trEN := assetTrans[a.ID]["en"]
		tZH := firstStrLocal(SanitizeString(trZH.Title), baseTitle)
		dZH := firstStrLocal(SanitizeString(trZH.Summary), SanitizeString(trZH.Note), baseDesc)
		tEN := firstStrLocal(SanitizeString(trEN.Title), baseTitle)
		dEN := firstStrLocal(SanitizeString(trEN.Summary), SanitizeString(trEN.Note), baseDesc)

		var thumb template.URL
		if a.Blob.MediaKind == "image" {
			if thumbs < 8 {
				thumb = s.embedImage(r.Context(), a, &budget, "thumb256", "original")
				if thumb != "" {
					thumbs++
				}
			}
			colors := a.Blob.Palette
			if len(palette) < 8 && len(colors) == 0 && a.Blob.AnalysisVersion == 0 && thumb != "" && cas.IsRaster(a.Blob.MIME) {
				if blob, err := s.vaultSvc.Store().GetBlob(r.Context(), a.BlobSHA256); err == nil {
					colors = blob.Palette
				}
			}
			for _, color := range colors {
				if len(palette) < 8 && swatchColor.MatchString(color) && !slices.Contains(palette, color) {
					palette = append(palette, color)
				}
			}
		}

		titlesZH[a.ID] = tZH
		titlesEN[a.ID] = tEN
		if mode == "zh-CN" {
			titlesSingle[a.ID] = tZH
			items = append(items, singleItem{Title: tZH, Desc: dZH, Kind: a.Blob.MediaKind, Role: string(pa.Role), SizeLabel: fmtBytes(a.Blob.Size), Thumb: thumb})
		} else {
			titlesSingle[a.ID] = tEN
			items = append(items, singleItem{Title: tEN, Desc: dEN, Kind: a.Blob.MediaKind, Role: string(pa.Role), SizeLabel: fmtBytes(a.Blob.Size), Thumb: thumb})
		}
		biItems = append(biItems, biItem{
			TitleZH: tZH, TitleEN: tEN, DescZH: dZH, DescEN: dEN,
			Kind: a.Blob.MediaKind, Role: string(pa.Role), SizeLabel: fmtBytes(a.Blob.Size), Thumb: thumb,
		})
	}

	checkout := ""
	if validCheckout(p.ShowcaseURL) {
		checkout = p.ShowcaseURL
	}
	slug := strings.Trim(unsafeFilename.ReplaceAllString(p.Slug, "-"), ".")
	if slug == "" {
		slug = "pack"
	}

	basePTitle := SanitizeString(p.Title)
	basePSum := SanitizeString(p.Summary)
	basePDoc := SanitizeString(p.MarkdownDoc)
	pZH := projTrans["zh-CN"]
	pEN := projTrans["en"]
	titleZH := firstStrLocal(SanitizeString(pZH.Title), basePTitle)
	sumZH := firstStrLocal(SanitizeString(pZH.Summary), basePSum)
	docZH := firstStrLocal(SanitizeString(pZH.MarkdownDoc), basePDoc)
	titleEN := firstStrLocal(SanitizeString(pEN.Title), basePTitle)
	sumEN := firstStrLocal(SanitizeString(pEN.Summary), basePSum)
	docEN := firstStrLocal(SanitizeString(pEN.MarkdownDoc), basePDoc)
	proActive := false
	if ent, entErr := s.entitlement(r.Context()); entErr == nil {
		proActive = ent.ProActive
	}
	hideBranding := proActive && p.HideBranding
	customFooter := ""
	if proActive {
		customFooter = strings.TrimSpace(p.CustomFooter)
	}

	var buf bytes.Buffer
	var err error
	if mode == "bilingual" {
		err = bilingualShowcaseTmpl.Execute(&buf, map[string]any{
			"DefaultZH": containsCJK(basePTitle) || pZH.Title != "",
			"TitleZH":   titleZH, "TitleEN": titleEN,
			"SummaryZH": sumZH, "SummaryEN": sumEN,
			"PricingZH": pricingForLocale(p, "zh-CN"), "PricingEN": pricingForLocale(p, "en"),
			"LabelsZH": labelsForLocale("zh-CN", p.Stage, len(biItems)),
			"LabelsEN": labelsForLocale("en", p.Stage, len(biItems)),
			"Checkout": checkout, "Cover": cover, "Palette": palette, "Slug": slug, "Tags": p.Tags,
			"Assets":       biItems,
			"NotesZH":      storefrontNotes(docZH, titlesZH, "未包含素材"),
			"NotesEN":      storefrontNotes(docEN, titlesEN, "Unavailable asset"),
			"HideBranding": hideBranding, "CustomFooter": customFooter,
		})
	} else {
		pTitle, pSum, pDoc, unavail := titleEN, sumEN, docEN, "Unavailable asset"
		if mode == "zh-CN" {
			pTitle, pSum, pDoc, unavail = titleZH, sumZH, docZH, "未包含素材"
		}
		err = showcaseTmpl.Execute(&buf, map[string]any{
			"Labels": labelsForLocale(mode, p.Stage, len(items)),
			"Title":  pTitle, "Summary": pSum, "Stage": p.Stage, "Pricing": pricingForLocale(p, mode), "Checkout": checkout,
			"Cover": cover, "Palette": palette, "Slug": slug, "Tags": p.Tags, "Assets": items, "AssetCount": len(items),
			"Notes":        storefrontNotes(pDoc, titlesSingle, unavail),
			"HideBranding": hideBranding, "CustomFooter": customFooter,
		})
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", showcaseCSP)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	if download := r.URL.Query().Get("download"); download == "1" || download == "true" {
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-storefront.html"`, slug))
	}
	_, _ = w.Write(buf.Bytes())
}
