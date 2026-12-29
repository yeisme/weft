package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/workpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) shareBaseURL(r *http.Request) string {
	if base := strings.TrimSpace(s.runtime.PublicURL); base != "" {
		return strings.TrimRight(base, "/")
	}
	host := strings.TrimSpace(r.Host)
	if host == "" {
		return ""
	}
	scheme := "http"
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	return scheme + "://" + host
}

func shareIsExpired(rec store.ProjectShareRecord, now time.Time) bool {
	if strings.TrimSpace(rec.ExpiresAt) == "" {
		return false
	}
	exp, err := time.Parse(time.RFC3339Nano, rec.ExpiresAt)
	// An invalid stored deadline cannot prove that a link is still active.
	return err != nil || !now.Before(exp)
}

func (s *Server) handleListProjectShares(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	items, err := st.ListProjectShares(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	base := s.shareBaseURL(r)
	dtos := make([]apitypes.ProjectShareDTO, 0, len(items))
	for _, item := range items {
		dtos = append(dtos, item.DTO(base))
	}
	WriteJSON(w, http.StatusOK, apitypes.ListProjectSharesResponse{Items: dtos, BaseURL: base})
}

func (s *Server) handleCreateProjectShare(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateProjectShareRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	rec, err := st.CreateProjectShare(r.Context(), r.PathValue("id"), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, rec.DTO(s.shareBaseURL(r)))
}

func (s *Server) handlePatchProjectShare(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchProjectShareRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	rec, err := st.PatchProjectShare(r.Context(), r.PathValue("id"), r.PathValue("share_id"), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, rec.DTO(s.shareBaseURL(r)))
}

func (s *Server) handleDeleteProjectShare(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeleteProjectShare(r.Context(), r.PathValue("id"), r.PathValue("share_id")); err != nil {
		WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) resolveActiveShare(w http.ResponseWriter, r *http.Request) (*store.Store, store.ProjectShareRecord, bool) {
	// Every request must recheck revocation, expiry and any passcode, even for a versioned preview.
	w.Header().Set("Cache-Control", "no-store")
	st, ok := s.storeOrErr(w)
	if !ok {
		return nil, store.ProjectShareRecord{}, false
	}
	rec, err := st.GetShareByToken(r.Context(), r.PathValue("token"))
	if err != nil {
		WriteError(w, err)
		return nil, store.ProjectShareRecord{}, false
	}
	if strings.TrimSpace(rec.RevokedAt) != "" || shareIsExpired(rec, time.Now().UTC()) {
		WriteJSON(w, http.StatusGone, map[string]any{
			"code":    "SHARE_GONE",
			"message": "share link has expired or been revoked",
		})
		return nil, store.ProjectShareRecord{}, false
	}
	return st, rec, true
}

func sharePasscodeHeader(r *http.Request) string {
	if v := strings.TrimSpace(r.Header.Get("X-Weft-Share-Passcode")); v != "" {
		return v
	}
	return strings.TrimSpace(r.URL.Query().Get("passcode"))
}

func sharedNames(p domain.CreatorProject) map[string]string {
	names := make(map[string]string)
	for _, link := range p.Assets {
		if a := link.Asset; a != nil && a.Blob != nil && a.PackExclusionReason() == "" {
			names[a.ID] = workpage.PublicText(SanitizeString(a.Title))
		}
	}
	return names
}

func (s *Server) handlePublicShareGet(w http.ResponseWriter, r *http.Request) {
	st, rec, ok := s.resolveActiveShare(w, r)
	if !ok {
		return
	}
	p, err := st.GetProject(r.Context(), rec.ProjectID)
	if err != nil {
		WriteError(w, err)
		return
	}
	base := s.shareBaseURL(r)
	shareDTO := rec.DTO(base)

	title := workpage.PublicText(SanitizeString(p.Title))
	if strings.TrimSpace(rec.TitleOverride) != "" {
		title = workpage.PublicText(SanitizeString(rec.TitleOverride))
		shareDTO.TitleOverride = title
	}

	if !store.VerifySharePasscode(rec.PasscodeHash, sharePasscodeHeader(r)) {
		WriteJSON(w, http.StatusUnauthorized, apitypes.PublicShareViewResponse{
			Share:            shareDTO,
			ProjectID:        p.ID,
			Slug:             p.Slug,
			Title:            title,
			Stage:            string(p.Stage),
			Tags:             []string{},
			Assets:           []apitypes.PublicShareAssetDTO{},
			PasscodeRequired: true,
		})
		return
	}

	trs, err := st.ListTranslations(r.Context(), "project", p.ID)
	if err != nil {
		WriteError(w, err)
		return
	}
	if err := st.IncrementShareViewCount(r.Context(), rec.ID); err == nil {
		shareDTO.ViewCount++
	}
	names := sharedNames(p)
	assets, coverURL := s.publicShareAssets(r.Context(), st, p, rec.Token, names)
	translations := publicShareTranslations(p, trs, names)
	tags := make([]string, 0, len(p.Tags))
	for _, tag := range p.Tags {
		tags = append(tags, workpage.PublicText(SanitizeString(tag)))
	}

	WriteJSON(w, http.StatusOK, apitypes.PublicShareViewResponse{
		Share:        shareDTO,
		ProjectID:    p.ID,
		Slug:         p.Slug,
		Title:        title,
		Summary:      workpage.PublicText(SanitizeString(p.Summary)),
		Stage:        string(p.Stage),
		MarkdownDoc:  workpage.PublicMarkdown(p.MarkdownDoc, names, workpage.Chinese(p.Title, p.MarkdownDoc), false),
		CoverURL:     coverURL,
		Tags:         tags,
		Assets:       assets,
		Translations: translations,
	})
}

func (s *Server) publicShareAssets(ctx context.Context, st *store.Store, p domain.CreatorProject, token string, names map[string]string) ([]apitypes.PublicShareAssetDTO, string) {
	assets := make([]apitypes.PublicShareAssetDTO, 0, len(p.Assets))
	coverURL := ""
	tokenPrefix := "/api/v1/public/shares/" + token + "/assets/"
	gatherer := s.pageGatherer(st)
	for _, pa := range gatherer.WithCover(ctx, p).Assets {
		a := pa.Asset
		if a == nil || a.Blob == nil || a.PackExclusionReason() != "" {
			continue
		}
		contentURL := tokenPrefix + a.ID + "/content"
		thumbURL := ""
		previewURL := ""
		if a.Blob.MediaKind == "image" && cas.HasPicture(a.Blob) {
			thumbURL = contentURL + store.DerivedQuery("thumb256")
			previewURL = contentURL + store.DerivedQuery("preview1024")
		}
		if !cas.PublicOriginal(a.Blob) {
			contentURL = previewURL
		}
		if a.ID == p.CoverAssetID {
			if previewURL != "" {
				coverURL = previewURL
			} else {
				coverURL = contentURL
			}
			// Choosing a cover grants its picture, not a second attachment
			// with the library title or notes.
			if _, attached := names[a.ID]; !attached {
				continue
			}
		}
		assets = append(assets, apitypes.PublicShareAssetDTO{
			AssetID:    a.ID,
			Title:      names[a.ID],
			Summary:    workpage.PublicText(SanitizeString(a.Summary)),
			MediaKind:  a.Blob.MediaKind,
			Role:       string(pa.Role),
			ContentURL: contentURL,
			ThumbURL:   thumbURL,
			PreviewURL: previewURL,
		})
	}
	return assets, coverURL
}

func publicShareTranslations(p domain.CreatorProject, trs []domain.ContentTranslation, names map[string]string) []apitypes.PublicShareTranslationDTO {
	var translations []apitypes.PublicShareTranslationDTO
	sourceHash := translate.ComputeSourceHash(p.Title, p.Summary, "", p.MarkdownDoc)
	for _, tr := range trs {
		if tr.SourceHash != "" && tr.SourceHash != sourceHash {
			continue
		}
		translations = append(translations, apitypes.PublicShareTranslationDTO{
			Locale: tr.Locale, Title: workpage.PublicText(SanitizeString(tr.Title)),
			Summary:     workpage.PublicText(SanitizeString(tr.Summary)),
			MarkdownDoc: workpage.PublicMarkdown(tr.MarkdownDoc, names, strings.HasPrefix(tr.Locale, "zh"), false),
		})
	}
	return translations
}

func (s *Server) handlePublicShareAssetContent(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	st, rec, ok := s.resolveActiveShare(w, r)
	if !ok {
		return
	}
	if !store.VerifySharePasscode(rec.PasscodeHash, sharePasscodeHeader(r)) {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "valid share passcode required", nil)
		return
	}
	p, err := st.GetProject(r.Context(), rec.ProjectID)
	if err != nil {
		WriteError(w, err)
		return
	}
	assetID := strings.TrimSpace(r.PathValue("asset_id"))
	allowed := false
	for _, pa := range p.Assets {
		if pa.AssetID == assetID && pa.Asset != nil && pa.Asset.PackExclusionReason() == "" {
			allowed = true
			break
		}
	}
	if !allowed && p.CoverAssetID == assetID {
		if cov, covErr := st.GetAsset(r.Context(), assetID); covErr == nil && cov.PackExclusionReason() == "" {
			allowed = true
		}
	}
	if !allowed {
		writeErrorCode(w, domain.ErrNotFound, "shared asset not found or restricted", nil)
		return
	}
	a, err := st.GetAsset(r.Context(), assetID)
	variant := r.URL.Query().Get("variant")
	if err != nil || a.PackExclusionReason() != "" || a.Blob == nil || a.Blob.MediaKind != "image" || variant != "" && variant != "original" && variant != "thumb256" && variant != "preview1024" {
		writeErrorCode(w, domain.ErrNotFound, "shared picture unavailable", nil)
		return
	}
	if !cas.PublicOriginal(a.Blob) && (variant == "" || variant == "original") {
		variant = "preview1024"
	}
	rsc, meta, err := s.vaultSvc.OpenContent(r.Context(), assetID, variant)
	if err != nil {
		WriteError(w, err)
		return
	}
	defer rsc.Close()
	meta.OriginalName = "" // A public download must not reveal the source filename.
	writeAssetContent(w, r, rsc, meta)
}

func (s *Server) handlePublicShareDownloadMD(w http.ResponseWriter, r *http.Request) {
	st, rec, ok := s.resolveActiveShare(w, r)
	if !ok {
		return
	}
	if !store.VerifySharePasscode(rec.PasscodeHash, sharePasscodeHeader(r)) {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "valid share passcode required", nil)
		return
	}
	if !rec.AllowDownload {
		writeErrorCode(w, domain.ErrPathDenied, "markdown download is disabled for this share link", nil)
		return
	}
	p, err := st.GetProject(r.Context(), rec.ProjectID)
	if err != nil {
		WriteError(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.md"`, workpage.FileName(p.Slug, "shared-document")))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write([]byte(workpage.PublicMarkdown(p.MarkdownDoc, sharedNames(p), workpage.Chinese(p.Title, p.MarkdownDoc), true)))
}
