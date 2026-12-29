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
	tr, lookupErr := g.Store.GetTranslation(ctx, "project", p.ID, t.lang())
	if lookupErr != nil && !notFound(lookupErr) {
		return Document{}, lookupErr
	}
	if !currentTranslation(p, tr) {
		tr = domain.ContentTranslation{}
	}
	var err error
	d := Document{
		Title:   PublicText(g.either(tr.Title, p.Title)),
		Summary: PublicText(g.either(tr.Summary, p.Summary)),
		Doc:     withoutProperties(g.either(tr.MarkdownDoc, p.MarkdownDoc)),
		held:    map[string]held{},
	}
	d.Doc = commentRe.ReplaceAllString(d.Doc, "")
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
	if p.CoverAssetID != "" && resolve(p.CoverAssetID) {
		d.Cover = g.sharp(ctx, assets[p.CoverAssetID], 4)
	}
	d.Doc = publicFigures(d.Doc, resolve)
	rewriteRefs(d.Doc, func(id string) string { resolve(id); return "" })
	if err != nil {
		return Document{}, err
	}
	translations, err := g.Store.ListTranslationsForEntities(ctx, "asset", ids)
	if err != nil {
		return Document{}, err
	}
	titles := make(map[string]string)
	for _, tr := range translations {
		a := assets[tr.EntityID]
		if a != nil && tr.Locale == t.lang() && (tr.SourceHash == "" || tr.SourceHash == translate.ComputeSourceHash(a.Title, a.Summary, a.Note, "")) {
			titles[tr.EntityID] = tr.Title
		}
	}
	for _, id := range ids {
		a := assets[id]
		name := PublicText(g.either(titles[id], a.Title))
		kind := t.one(kindOf(a.Blob))
		if name == "" || name == id {
			name = kind
		}
		d.held[id] = held{name: name, kind: kind}
	}
	// Only standalone pictures need to be read. In particular a clipboard
	// fragment never opens the image store, even for a large document.
	lines := strings.Split(d.Doc, "\n")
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
			return Document{}, err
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
	d.Doc = rewriteRefs(strings.Join(lines, "\n"), func(id string) string {
		if h, ok := d.held[id]; ok {
			return h.name
		}
		return missingAsset(t.ZH)
	})
	return d, ctx.Err()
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
