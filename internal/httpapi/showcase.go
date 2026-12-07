package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"html/template"
	"io"
	"math"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/pkg/apitypes"
)

const showcaseCSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"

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
.doc{margin-top:24px;background:#FFF;border:1px solid #E3DFD7;border-radius:8px;padding:16px;font-size:13.5px;color:#3A3732}.foot{margin-top:36px;padding-top:16px;border-top:1px solid #E3DFD7;font-size:12px;color:#7D786F;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
.banner,.thumb{display:block;width:100%;object-fit:cover}.banner{max-height:210px;margin:0 0 18px;border-radius:6px;border:1px solid #E3DFD7}.thumb{height:140px;margin-bottom:10px;border-radius:5px;border:1px solid #ECE8E0}.palette{display:flex;margin:14px 0;border-radius:4px;overflow:hidden;border:1px solid #E3DFD7}.swatch{height:10px;flex:1}.buy{display:inline-flex;align-items:center;margin-top:16px;padding:9px 18px;background:#171717;color:#F7F5F1;font-size:13px;font-weight:500;text-decoration:none;border-radius:6px}
</style></head><body><main class="wrap">
<div class="top"><span>Weft Creator Pack</span><span>{{.Stage}} · {{.AssetCount}} curated items</span></div>
<section class="hero">
{{if .Cover}}<img class="banner" src="{{.Cover}}" alt="Pack cover">{{end}}
<h1>{{.Title}}</h1>
{{if .Summary}}<p class="summary">{{.Summary}}</p>{{end}}
<div class="meta"><span class="pill price">{{.Pricing}}</span><span class="pill">Format: .weftpack (portable CAS archive)</span></div>
{{if .Tags}}<div class="tags">{{range .Tags}}<span class="tag">#{{.}}</span>{{end}}</div>{{end}}
{{if .Checkout}}<a class="buy" href="{{.Checkout}}" target="_blank" rel="noopener noreferrer">Get Pack</a>{{end}}
{{if .Palette}}<div class="palette" aria-label="Pack colors">{{range .Palette}}<span class="swatch" title="{{.}}" style="background-color:{{.}}"></span>{{end}}</div>{{end}}
</section>
<h2>Included Assets</h2>
<div class="list">{{range .Assets}}<article class="card">{{if .Thumb}}<img class="thumb" src="{{.Thumb}}" alt="">{{end}}<div class="card-top"><span>{{.Kind}}</span><span>{{.Role}} · {{.SizeLabel}}</span></div><h3>{{.Title}}</h3>{{if .Desc}}<p>{{.Desc}}</p>{{end}}</article>{{else}}<p class="summary">No assets linked yet.</p>{{end}}</div>
{{if .Notes}}<h2>Pack Notes</h2><div class="doc">{{range .Notes}}{{if eq .Kind "heading"}}<h3>{{index .Lines 0}}</h3>{{else if eq .Kind "list"}}<ul>{{range .Lines}}<li>{{.}}</li>{{end}}</ul>{{else}}<p>{{range .Lines}}{{.}} {{end}}</p>{{end}}{{end}}</div>{{end}}
<section class="install"><strong>Import into Weft Studio or CLI</strong><pre>weft pack import {{.Slug}}.weftpack</pre></section>
<footer class="foot"><span>Packaged with Weft — Local-first Creator Workbench</span><span>Slug: {{.Slug}}</span></footer>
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
}

func storefrontNotes(doc string, titles map[string]string) []noteBlock {
	doc = domain.ReplaceAssetRefs(doc, func(id string) string {
		if t, ok := titles[id]; ok {
			return t
		}
		return "Unavailable asset"
	})
	var blocks []noteBlock
	prev := ""
	for line := range strings.SplitSeq(doc, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			prev = ""
			continue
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

func pricing(p domain.CreatorProject) string {
	if p.LicenseTier == domain.LicensePrivate {
		return "Private"
	}
	if p.LicenseTier == domain.LicenseFree || p.PriceCents == 0 {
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
		// In a quoted src, html/template expands each base64 "+" to "&#43;".
		size := len(uri) + 4*strings.Count(uri, "+")
		if size <= *budget {
			*budget -= size
			// Only fixed image MIME types and base64-encoded CAS bytes reach the URL context.
			return template.URL(uri)
		}
	}
	return ""
}

var swatchColor = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
var unsafeFilename = regexp.MustCompile(`[^\pL\pN._-]+`)

func (s *Server) handleProjectShowcaseHTML(w http.ResponseWriter, r *http.Request) {
	p, ok := s.storefrontProject(w, r)
	if !ok {
		return
	}
	type item struct {
		Title, Desc, Kind, Role, SizeLabel string
		Thumb                              template.URL
	}
	var items []item
	var cover template.URL
	var palette []string
	titles := map[string]string{}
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
		v := item{Title: SanitizeString(a.Title), Desc: SanitizeString(a.Summary), Kind: a.Blob.MediaKind, Role: string(pa.Role), SizeLabel: fmtBytes(a.Blob.Size)}
		titles[a.ID] = v.Title
		if v.Desc == "" {
			v.Desc = SanitizeString(a.Note)
		}
		if v.Kind == "image" {
			if thumbs < 8 {
				v.Thumb = s.embedImage(r.Context(), a, &budget, "thumb256", "original")
				if v.Thumb != "" {
					thumbs++
				}
			}
			colors := a.Blob.Palette
			if len(palette) < 8 && len(colors) == 0 && a.Blob.AnalysisVersion == 0 && v.Thumb != "" && cas.IsRaster(a.Blob.MIME) {
				// The thumbnail read may have waited for analysis after the project was loaded.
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
		items = append(items, v)
	}
	checkout := ""
	if validCheckout(p.ShowcaseURL) {
		checkout = p.ShowcaseURL
	}
	slug := strings.Trim(unsafeFilename.ReplaceAllString(p.Slug, "-"), ".")
	if slug == "" {
		slug = "pack"
	}
	var buf bytes.Buffer
	err := showcaseTmpl.Execute(&buf, map[string]any{
		"Title": SanitizeString(p.Title), "Summary": SanitizeString(p.Summary), "Stage": p.Stage, "Pricing": pricing(p), "Checkout": checkout,
		"Cover": cover, "Palette": palette, "Slug": slug, "Tags": p.Tags, "Assets": items, "AssetCount": len(items), "Notes": storefrontNotes(SanitizeString(p.MarkdownDoc), titles),
	})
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
