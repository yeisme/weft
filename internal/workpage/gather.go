package workpage

import (
	"context"
	"encoding/base64"
	"fmt"
	"html/template"
	"io"
	"math"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/format"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
)

// The page is one file that somebody loads over whatever network they have.
const (
	maxPicture  = 160 << 10 // one picture as it is stored
	maxPictures = 8         // beside the cover
	maxAll      = 768 << 10 // all pictures as they stand in the page
	maxColours  = 8
)

var colourRe = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)

// Pictures opens what is stored of an asset.
type Pictures interface {
	OpenContent(ctx context.Context, id, variant string) (io.ReadSeekCloser, ingest.ContentMeta, error)
}

// Gatherer collects what a page may show. Private and sensitive things are left out here and nowhere else.
type Gatherer struct {
	Store    *store.Store
	Pictures Pictures
	Clean    func(string) string // whatever else the caller takes out, before what always goes
	each     int64               // the largest picture, as it is stored
	room     int                 // for all that are still to come, as they stand in the page
}

var controlRe = regexp.MustCompile(`[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]`)

// clean takes out what must not leave this computer: keys, places on its disk, and signs nobody can see.
func (g *Gatherer) clean(s string) string {
	if g.Clean != nil {
		s = g.Clean(s)
	}
	return strings.TrimSpace(controlRe.ReplaceAllString(domain.RedactSensitiveText(s), ""))
}

func (g *Gatherer) picture(ctx context.Context, a *domain.Asset, variant string, most int) template.URL {
	if g.Pictures == nil || a == nil || a.Blob == nil || a.Blob.MediaKind != "image" || variant == "original" && !cas.PublicOriginal(a.Blob) {
		return ""
	}
	f, meta, err := g.Pictures.OpenContent(ctx, a.ID, variant)
	if err != nil {
		return ""
	}
	defer f.Close()
	shows := meta.MIME == "image/png" || meta.MIME == "image/jpeg" || meta.MIME == "image/svg+xml"
	if !shows || meta.Size <= 0 || meta.Size > g.each || base64.StdEncoding.EncodedLen(int(meta.Size)) > min(most, g.room) {
		return ""
	}
	raw, err := io.ReadAll(io.LimitReader(f, g.each+1))
	if err != nil || int64(len(raw)) != meta.Size {
		return ""
	}
	uri := "data:" + meta.MIME + ";base64," + base64.StdEncoding.EncodeToString(raw)
	size := len(uri) + 4*strings.Count(uri, "+") // a plus is written as &#43; in the page
	if size > min(most, g.room) {
		return ""
	}
	g.room -= size
	return template.URL(uri)
}

// sharp takes the large picture while there is room for the ones that come after it, and a small one otherwise.
func (g *Gatherer) sharp(ctx context.Context, a *domain.Asset, waiting int) template.URL {
	if uri := g.picture(ctx, a, "preview1024", g.room/max(1, waiting)); uri != "" {
		return uri
	}
	for _, variant := range []string{"thumb256", "preview1024", "original"} {
		if uri := g.picture(ctx, a, variant, g.room); uri != "" {
			return uri
		}
	}
	return ""
}

func (g *Gatherer) either(translated, own string) string {
	return firstOf(g.clean(translated), g.clean(own))
}

func (g *Gatherer) translations(ctx context.Context, kind string, ids []string) map[string]map[string]domain.ContentTranslation {
	out := map[string]map[string]domain.ContentTranslation{}
	list, err := g.Store.ListTranslationsForEntities(ctx, kind, ids)
	if err != nil {
		return out
	}
	for _, t := range list {
		if out[t.EntityID] == nil {
			out[t.EntityID] = map[string]domain.ContentTranslation{}
		}
		out[t.EntityID][t.Locale] = t
	}
	return out
}

// A translation tied to a previous draft can still contain text the author removed.
func currentTranslation(p domain.CreatorProject, tr domain.ContentTranslation) bool {
	return tr.SourceHash == "" || tr.SourceHash == translate.ComputeSourceHash(p.Title, p.Summary, "", p.MarkdownDoc)
}

func (g *Gatherer) publicLabel(translated, original string) string {
	return PublicText(g.either(translated, original))
}

func given(a *domain.Asset) bool {
	return a != nil && a.Blob != nil && a.PackExclusionReason() == ""
}

// WithCover adds the cover of a project to its assets, once, as the exported pack does.
func (g *Gatherer) WithCover(ctx context.Context, p domain.CreatorProject) domain.CreatorProject {
	if p.CoverAssetID == "" || slices.ContainsFunc(p.Assets, func(link domain.ProjectAsset) bool { return link.AssetID == p.CoverAssetID }) {
		return p
	}
	if a, err := g.Store.GetAsset(ctx, p.CoverAssetID); err == nil {
		p.Assets = append(slices.Clone(p.Assets), domain.ProjectAsset{AssetID: a.ID, Asset: &a})
	}
	return p
}

// Work gathers one project. get is the address where it can be had, checked by the caller.
func (g Gatherer) Work(ctx context.Context, p domain.CreatorProject, slug, get string) Work {
	p, g.each, g.room = g.WithCover(ctx, p), maxPicture, maxAll
	own := g.translations(ctx, "project", []string{p.ID})[p.ID]
	zh, en := own["zh-CN"], own["en"]
	if !currentTranslation(p, zh) {
		zh = domain.ContentTranslation{}
	}
	if !currentTranslation(p, en) {
		en = domain.ContentTranslation{}
	}
	w := Work{
		Title:   Text{g.publicLabel(zh.Title, p.Title), g.publicLabel(en.Title, p.Title)},
		Summary: Text{g.publicLabel(zh.Summary, p.Summary), g.publicLabel(en.Summary, p.Summary)},
		Tags:    slices.Clone(p.Tags), Slug: slug, Get: get, Foot: footOf(p),
	}
	for i, tag := range w.Tags {
		w.Tags[i] = PublicText(g.clean(tag))
	}
	w.Prices, w.Licence = pricesOf(p)

	var ids []string
	waiting := 0
	for _, link := range p.Assets {
		if given(link.Asset) {
			ids = append(ids, link.AssetID)
			if link.AssetID == p.CoverAssetID {
				w.Cover = g.sharp(ctx, link.Asset, 4)
				ratio := ratioOf(link.Asset.Blob)
				w.Tall = w.Cover != "" && ratio > 0 && ratio < 1.25
			} else if link.Asset.Blob.MediaKind == "image" {
				waiting++
			}
		}
	}
	translated := g.translations(ctx, "asset", ids)
	names := map[string]Text{}
	var bytes int64
	for _, link := range p.Assets {
		a := link.Asset
		if !given(a) {
			continue
		}
		tz, te := translated[a.ID]["zh-CN"], translated[a.ID]["en"]
		name := Text{g.publicLabel(tz.Title, a.Title), g.publicLabel(te.Title, a.Title)}
		about := g.publicLabel(a.Summary, a.Note)
		names[a.ID] = name
		bytes += a.Blob.Size
		w.Files = append(w.Files, File{
			Name:  name,
			About: Text{firstOf(g.publicLabel(tz.Summary, tz.Note), about), firstOf(g.publicLabel(te.Summary, te.Note), about)},
			Kind:  kindOf(a.Blob), Size: Bytes(a.Blob.Size),
		})
		if a.Blob.MediaKind != "image" {
			continue
		}
		w.Colours = g.colours(ctx, a, w.Colours)
		if a.ID == p.CoverAssetID || len(w.Pictures) == maxPictures {
			continue
		}
		if src := g.sharp(ctx, a, min(waiting, maxPictures-len(w.Pictures))); src != "" {
			w.Pictures = append(w.Pictures, Picture{Src: src, Name: name, Ratio: ratioOf(a.Blob)})
		}
		waiting--
	}
	if n := len(w.Files); n > 0 {
		w.Inside = Text{fmt.Sprintf("%d 个文件，%s", n, Bytes(bytes)), fmt.Sprintf("%d files, %s", n, Bytes(bytes))}
		if n == 1 {
			w.Inside.EN = "1 file, " + Bytes(bytes)
		}
	}
	w.Doc = Text{
		named(g.either(zh.MarkdownDoc, p.MarkdownDoc), names, func(t Text) string { return t.ZH }, "（没有放进来的素材）"),
		named(g.either(en.MarkdownDoc, p.MarkdownDoc), names, func(t Text) string { return t.EN }, "(an asset that is not included)"),
	}
	return w
}

// Shelf gathers the works that are finished. address gives the place of each, or nothing.
func (g Gatherer) Shelf(ctx context.Context, name string, projects []domain.CreatorProject, address func(domain.CreatorProject) string) Shelf {
	g.each, g.room = maxPicture, maxAll
	ids := make([]string, len(projects))
	for i, p := range projects {
		ids[i] = p.ID
	}
	translated := g.translations(ctx, "project", ids)
	s := Shelf{Name: PublicText(g.clean(name))}
	for i, p := range projects {
		zh, en := translated[p.ID]["zh-CN"], translated[p.ID]["en"]
		if !currentTranslation(p, zh) {
			zh = domain.ContentTranslation{}
		}
		if !currentTranslation(p, en) {
			en = domain.ContentTranslation{}
		}
		on := OnShelf{
			Title:   Text{g.publicLabel(zh.Title, p.Title), g.publicLabel(en.Title, p.Title)},
			Summary: Text{g.publicLabel(zh.Summary, p.Summary), g.publicLabel(en.Summary, p.Summary)},
			Price:   startsAt(p), URL: address(p),
		}
		if p.CoverAssetID != "" {
			if a, err := g.Store.GetAsset(ctx, p.CoverAssetID); err == nil && given(&a) {
				on.Cover = g.sharp(ctx, &a, len(projects)-i)
			}
		}
		if foot := footOf(p); foot.Own != "" && s.Foot.Own == "" {
			s.Foot = foot
		} else if foot.Hide {
			s.Foot.Hide = true
		}
		s.Works = append(s.Works, on)
	}
	return s
}

func (g *Gatherer) colours(ctx context.Context, a *domain.Asset, have []string) []string {
	found := a.Blob.Palette
	if len(found) == 0 && a.Blob.AnalysisVersion == 0 && len(have) < maxColours && cas.IsRaster(a.Blob.MIME) {
		if blob, err := g.Store.GetBlob(ctx, a.BlobSHA256); err == nil {
			found = blob.Palette
		}
	}
	for _, colour := range found {
		colour = strings.ToUpper(colour)
		if len(have) < maxColours && colourRe.MatchString(colour) && !slices.Contains(have, colour) {
			have = append(have, colour)
		}
	}
	return have
}

func named(doc string, names map[string]Text, in func(Text) string, missing string) string {
	doc = publicFigures(withoutProperties(doc), func(id string) bool { _, ok := names[id]; return ok })
	return rewriteRefs(doc, func(id string) string {
		if name, ok := names[id]; ok {
			return in(name)
		}
		return missing
	})
}

func footOf(p domain.CreatorProject) Foot {
	return Foot{Hide: p.HideBranding, Own: PublicText(strings.TrimSpace(p.CustomFooter))}
}

func ratioOf(b *domain.BlobMeta) float64 {
	width, height := b.Width, b.Height
	if width <= 0 || height <= 0 {
		width, height = b.PreviewWidth, b.PreviewHeight
	}
	if width <= 0 || height <= 0 {
		return 0
	}
	// A very long strip would take the whole row, a very tall one would be a line.
	return math.Round(max(.5, min(3, float64(width)/float64(height)))*100) / 100
}

func kindOf(b *domain.BlobMeta) Text {
	if f, ok := format.ByID(b.Format); ok && f.ID != format.Unknown.ID {
		return Text{f.Label, f.Label}
	}
	switch b.MediaKind {
	case "image":
		return Text{"图片", "Picture"}
	case "video":
		return Text{"视频", "Video"}
	case "audio":
		return Text{"音频", "Audio"}
	case "interactive":
		return Text{"网页", "Web page"}
	}
	return Text{"文档", "Document"}
}

// Bytes says a size the way a file manager does.
func Bytes(n int64) string {
	switch {
	case n >= 1<<30:
		return fmt.Sprintf("%.1f GB", float64(n)/(1<<30))
	case n >= 1<<20:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	case n >= 1<<10:
		return fmt.Sprintf("%.0f KB", float64(n)/(1<<10))
	}
	return fmt.Sprintf("%d B", n)
}

func firstOf(texts ...string) string {
	for _, s := range texts {
		if s != "" {
			return s
		}
	}
	return ""
}

// money leaves out what is always the same: the cents of a round price. The currency has its sign.
func money(cents float64, currency string) string {
	sign := map[string]string{"EUR": "€", "CNY": "¥"}[strings.ToUpper(strings.TrimSpace(currency))]
	if sign == "" {
		sign = "$"
	}
	if math.Mod(cents, 100) == 0 {
		return fmt.Sprintf("%s%.0f", sign, cents/100)
	}
	return fmt.Sprintf("%s%.2f", sign, cents/100)
}

// tiers are the three prices of a work that is sold. Its own price is the one for its licence.
func tiers(p domain.CreatorProject) (personal, commercial, team float64) {
	base := float64(p.PriceCents)
	round := func(v float64) float64 { return max(100, math.Round(v/100)*100) }
	switch {
	case p.LicenseTier != domain.LicenseCommercial:
		return base, round(base * 2), round(base * 4)
	case p.PriceCents >= 9900:
		return round(base / 4), round(base / 2), base
	default:
		return round(base / 2), base, round(base * 2.5)
	}
}

func pricesOf(p domain.CreatorProject) ([]Price, Text) {
	switch {
	case p.LicenseTier == domain.LicensePrivate:
		return nil, Text{"不对外提供", "Not for release"}
	case p.LicenseTier == domain.LicenseFree || p.PriceCents == 0:
		return nil, Text{"免费，按 MIT 许可使用", "Free, under the MIT licence"}
	}
	personal, commercial, team := tiers(p)
	return []Price{
		{Text{"个人", "Personal"}, money(personal, p.Currency)},
		{Text{"商用", "Commercial"}, money(commercial, p.Currency)},
		{Text{"团队", "Team"}, money(team, p.Currency)},
	}, Text{}
}

func startsAt(p domain.CreatorProject) Text {
	switch {
	case p.LicenseTier == domain.LicensePrivate:
		return Text{}
	case p.LicenseTier == domain.LicenseFree || p.PriceCents == 0:
		return Text{"免费", "Free"}
	}
	personal, _, _ := tiers(p)
	from := money(personal, p.Currency)
	return Text{from + " 起", "From " + from}
}

// Chinese tells whether a page in both languages opens in Chinese.
func Chinese(texts ...string) bool {
	return slices.ContainsFunc(texts, func(s string) bool {
		return strings.ContainsFunc(s, func(r rune) bool { return unicode.Is(unicode.Han, r) })
	})
}
