package httpapi

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/workpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

const showcaseCSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"

func (s *Server) pageGatherer(st *store.Store) *workpage.Gatherer {
	g := &workpage.Gatherer{Store: st, Clean: SanitizeString}
	if s.vaultSvc != nil {
		g.Pictures = s.vaultSvc
	}
	return g
}

func (s *Server) storefrontProject(w http.ResponseWriter, r *http.Request) (domain.CreatorProject, *workpage.Gatherer, bool) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return domain.CreatorProject{}, nil, false
	}
	p, err := st.GetProject(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return p, nil, false
	}
	g := s.pageGatherer(st)
	return g.WithCover(r.Context(), p), g, true
}

func (s *Server) handlePackAudit(w http.ResponseWriter, r *http.Request) {
	p, _, ok := s.storefrontProject(w, r)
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

// handleProjectShowcaseHTML gives the page of a work, to look at or to save as one file.
func (s *Server) handleProjectShowcaseHTML(w http.ResponseWriter, r *http.Request) {
	p, g, ok := s.storefrontProject(w, r)
	if !ok {
		return
	}
	slug := workpage.FileName(p.Slug, "pack")
	get := ""
	if validCheckout(p.ShowcaseURL) {
		get = p.ShowcaseURL
	}
	work := g.Work(r.Context(), p, slug, get)
	speaks := workpage.Tongue{}
	switch locale := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("locale"))); {
	case locale == "bilingual":
		speaks = workpage.Tongue{Both: true, ZH: workpage.Chinese(p.Title) || workpage.Chinese(work.Title.ZH)}
	case strings.HasPrefix(locale, "zh"):
		speaks.ZH = true
	}
	page, err := work.Page(speaks)
	if err != nil {
		WriteError(w, err)
		return
	}
	writePage(w, r, page, slug+"-storefront.html")
}

// handleProjectPageHTML gives a document as one file to read anywhere, or its text alone to be put into another document.
func (s *Server) handleProjectPageHTML(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	p, err := st.GetProject(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	speaks := workpage.Tongue{ZH: strings.HasPrefix(strings.ToLower(strings.TrimSpace(r.URL.Query().Get("locale"))), "zh")}
	gatherer := s.pageGatherer(st)
	name := workpage.FileName(p.Slug, "document") + ".html"
	if r.Method == http.MethodHead {
		count, err := gatherer.DocumentWithheld(r.Context(), p, speaks)
		if err != nil {
			WriteError(w, err)
			return
		}
		setWithheldHeader(w, count)
		setPageHeaders(w, r, name)
		return
	}
	fragment := r.URL.Query().Get("part") == "text"
	if fragment {
		gatherer.Pictures = nil
	}
	doc, err := gatherer.Document(r.Context(), p, speaks)
	if err != nil {
		WriteError(w, err)
		return
	}
	setWithheldHeader(w, doc.Withheld)
	var page []byte
	if fragment {
		page = []byte(doc.Fragment(speaks))
	} else if page, err = doc.Page(speaks); err != nil {
		WriteError(w, err)
		return
	}
	writePage(w, r, page, name)
}

func setWithheldHeader(w http.ResponseWriter, count int) {
	w.Header().Set("X-Weft-Withheld", strconv.Itoa(count))
	// A Studio on an allowed development origin needs the count as well.
	if w.Header().Get("Access-Control-Allow-Origin") != "" {
		w.Header().Add("Access-Control-Expose-Headers", "X-Weft-Withheld")
	}
}

// writePage sends a page that holds everything it needs, so it may ask for nothing and run nothing.
func writePage(w http.ResponseWriter, r *http.Request, page []byte, name string) {
	setPageHeaders(w, r, name)
	_, _ = w.Write(page)
}

func setPageHeaders(w http.ResponseWriter, r *http.Request, name string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", showcaseCSP)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	if download := r.URL.Query().Get("download"); download == "1" || download == "true" {
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, name))
	}
}
