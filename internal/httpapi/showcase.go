package httpapi

import (
	"fmt"
	"net/http"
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
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", showcaseCSP)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	if download := r.URL.Query().Get("download"); download == "1" || download == "true" {
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-storefront.html"`, slug))
	}
	_, _ = w.Write(page)
}
