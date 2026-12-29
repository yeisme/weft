package workpage

import (
	"context"
	"html"
	"html/template"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/translate"
)

// A document that is saved as one file lies on a disk and is not loaded over a network, so its pictures may be larger.
const (
	pictureInDocument = 1 << 20
	allInDocument     = 24 << 20
)

// Document is one text as a page: its title, its words, and the pictures where the words put them. It says nothing of
// prices, of files or of Weft.
type Document struct {
	Title, Summary string
	Doc            string // Markdown, with a mark where something of the library stands on a line of its own
	Cover          template.URL
	Withheld       int // assets the words point at that are private and therefore not in it
	held           map[string]held
}

// held is what stands on such a line: a picture, or the name of something that is no picture.
type held struct {
	src        template.URL
	name, kind string
}

// aloneRe is a line that holds an asset and nothing else.
var aloneRe = regexp.MustCompile(`^[ \t]*(?:[!@]?\[[^\]\n]*\]\(` + domain.AssetRefPrefix + `([\w.-]+)\)|` + domain.AssetRefPrefix + `([\w-]+(?:\.[\w-]+)*))[ \t]*$`)

// mark cannot be written by anybody: what comes from the library is cleaned of such signs first.
const mark = "\x03"

// Document gathers only the language being exported. A value receiver keeps
// image budgets independent across requests, including concurrent exports.
func (g Gatherer) Document(ctx context.Context, p domain.CreatorProject, t Tongue) (Document, error) {
	g.each, g.room = pictureInDocument, allInDocument
	d, refs, err := g.documentPlan(ctx, p, t)
	if err != nil {
		return Document{}, err
	}
	if cover := refs.byID[p.CoverAssetID]; cover != nil {
		d.Cover = g.sharp(ctx, cover, 4)
	}
	if err := g.labelDocumentAssets(ctx, &d, refs, t); err != nil {
		return Document{}, err
	}
	lines := strings.Split(d.Doc, "\n")
	if err := g.embedDocumentPictures(ctx, &d, lines, refs.byID); err != nil {
		return Document{}, err
	}
	d.Doc = rewriteRefs(strings.Join(lines, "\n"), func(id string) string {
		if h, ok := d.held[id]; ok {
			return h.name
		}
		return missingAsset(t.ZH)
	})
	return d, ctx.Err()
}

// DocumentWithheld counts the same saved references as Document without opening
// the cover, reading image bytes or rendering the page.
func (g Gatherer) DocumentWithheld(ctx context.Context, p domain.CreatorProject, t Tongue) (int, error) {
	d, _, err := g.documentPlan(ctx, p, t)
	if err != nil {
		return 0, err
	}
	return d.Withheld, nil
}

func (g *Gatherer) documentPlan(ctx context.Context, p domain.CreatorProject, t Tongue) (Document, documentAssets, error) {
	d, err := g.documentText(ctx, p, t)
	if err != nil {
		return Document{}, documentAssets{}, err
	}
	refs, err := g.collectDocumentAssets(ctx, &d, p.CoverAssetID)
	if err != nil {
		return Document{}, documentAssets{}, err
	}
	return d, refs, ctx.Err()
}

func (g *Gatherer) documentText(ctx context.Context, p domain.CreatorProject, t Tongue) (Document, error) {
	tr, lookupErr := g.Store.GetTranslation(ctx, "project", p.ID, t.lang())
	if lookupErr != nil && !notFound(lookupErr) {
		return Document{}, lookupErr
	}
	if !currentTranslation(p, tr) {
		tr = domain.ContentTranslation{}
	}
	d := Document{
		Title:   g.publicLabel(tr.Title, p.Title),
		Summary: g.publicLabel(tr.Summary, p.Summary),
		Doc:     withoutProperties(g.either(tr.MarkdownDoc, p.MarkdownDoc)),
		held:    map[string]held{},
	}
	d.Doc = commentRe.ReplaceAllString(d.Doc, "")
	return d, nil
}

// A nil entry remembers a missing or withheld asset. Count each at most once,
// even when the same reference is in the cover, a comparison and the prose.
type documentAssets struct {
	byID  map[string]*domain.Asset
	order []string
}

func (g *Gatherer) collectDocumentAssets(ctx context.Context, d *Document, cover string) (documentAssets, error) {
	var err error
	assets := map[string]*domain.Asset{}
	var ids []string
	// Missing or trashed assets are unavailable. A store error must not be
	// reported as a successful export of an incomplete document.
	resolve := func(id string) bool {
		if a, seen := assets[id]; seen {
			return a != nil
		}
		if err != nil || !domain.ValidSlug(id) {
			return false
		}
		assets[id] = nil
		a, readErr := g.Store.GetAsset(ctx, id)
		if readErr != nil {
			if !notFound(readErr) {
				err = readErr
			}
			return false
		}
		if !given(&a) {
			d.Withheld++
			return false
		}
		assets[id] = &a
		ids = append(ids, id)
		return true
	}
	if cover != "" {
		resolve(cover)
	}
	d.Doc = publicFigures(d.Doc, resolve)
	rewriteRefs(d.Doc, func(id string) string { resolve(id); return "" })
	if err != nil {
		return documentAssets{}, err
	}
	return documentAssets{byID: assets, order: ids}, nil
}

func (g *Gatherer) labelDocumentAssets(ctx context.Context, d *Document, refs documentAssets, t Tongue) error {
	translations, err := g.Store.ListTranslationsForEntities(ctx, "asset", refs.order)
	if err != nil {
		return err
	}
	titles := make(map[string]string)
	for _, tr := range translations {
		a := refs.byID[tr.EntityID]
		if a != nil && tr.Locale == t.lang() && (tr.SourceHash == "" || tr.SourceHash == translate.ComputeSourceHash(a.Title, a.Summary, a.Note, "")) {
			titles[tr.EntityID] = tr.Title
		}
	}
	for _, id := range refs.order {
		a := refs.byID[id]
		name := g.publicLabel(titles[id], a.Title)
		kind := t.one(kindOf(a.Blob))
		if name == "" || name == id {
			name = kind
		}
		d.held[id] = held{name: name, kind: kind}
	}
	return nil
}

// Replace standalone lines before rewriting inline links. Repeated pictures
// share a read but each copy counts towards the size of the exported page.
func (g *Gatherer) embedDocumentPictures(ctx context.Context, d *Document, lines []string, assets map[string]*domain.Asset) error {
	counts := map[string]int{}
	var pictures []string
	eachOutside(lines, func(i int) {
		if m := aloneRe.FindStringSubmatch(lines[i]); m != nil {
			id := m[1] + m[2]
			if _, ok := d.held[id]; !ok {
				return
			}
			if counts[id] == 0 && assets[id].Blob.MediaKind == "image" {
				pictures = append(pictures, id)
			}
			counts[id]++
			lines[i] = "\n" + mark + id + "\n"
		}
	})
	for i, id := range pictures {
		if err := ctx.Err(); err != nil {
			return err
		}
		// The data URL is repeated in the file for every occurrence.
		available := g.room
		g.room = available / counts[id]
		before := g.room
		h := d.held[id]
		h.src = g.sharp(ctx, assets[id], len(pictures)-i)
		d.held[id] = h
		g.room = available - (before-g.room)*counts[id]
	}
	return nil
}

func notFound(err error) bool {
	api, ok := domain.AsAPIError(err)
	return ok && api.Code == domain.ErrNotFound
}

func (h held) html() string {
	name, kind := html.EscapeString(h.name), html.EscapeString(h.kind)
	if h.src == "" {
		return `<p class="named">` + name + ` <span>` + kind + `</span></p>`
	}
	return `<figure class="shown"><img src="` + html.EscapeString(string(h.src)) + `" alt=""><figcaption>` + name + `</figcaption></figure>`
}

// Page is the document as one file that opens in any browser.
func (d Document) Page(t Tongue) ([]byte, error) {
	return t.render("document.html", d.Title, map[string]any{"One": d, "About": d.Summary, "Text": d.text(t, d.held)})
}

// Fragment is the text alone, to be put into another document. Pictures are named there and not carried along.
func (d Document) Fragment(t Tongue) template.HTML {
	bare := map[string]held{}
	for id, h := range d.held {
		h.src = ""
		bare[id] = h
	}
	return d.text(t, bare)
}

func (d Document) text(t Tongue, with map[string]held) template.HTML {
	return setText(d.Doc, d.Title, t.ZH, with)
}
