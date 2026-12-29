package httpapi

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	sharecrypto "github.com/yeisme/weft/internal/share"
	"github.com/yeisme/weft/internal/vault/pack"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerShareRoutes() {
	s.mux.HandleFunc("POST /api/v1/shares:audit", s.handleAuditShare)
	s.mux.HandleFunc("POST /api/v1/shares:export", s.handleExportShare)
	s.mux.HandleFunc("GET /api/v1/shares", s.handleListShareSeries)
	s.mux.HandleFunc("POST /api/v1/shares", s.handleCreateShareSeries)
	s.mux.HandleFunc("GET /api/v1/shares/{id}", s.handleGetShareSeries)
	s.mux.HandleFunc("GET /api/v1/shares/{id}/versions", s.handleListShareVersions)
	s.mux.HandleFunc("GET /api/v1/shares/{id}/codes", s.handleListShareCodes)
	s.mux.HandleFunc("POST /api/v1/shares/{id}/codes", s.handleCreateShareCode)
	s.mux.HandleFunc("POST /api/v1/shares/{id}/codes/{code_id}/revoke", s.handleRevokeShareCode)
}

func (s *Server) handleAuditShare(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.ShareAuditRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.SourceKind) != "project" {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "share audit currently supports project sources"))
		return
	}
	if !validShareVisibility(req.Visibility) {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "invalid share visibility"))
		return
	}
	p, err := st.GetProject(r.Context(), req.SourceID)
	if err != nil {
		WriteError(w, err)
		return
	}
	out := apitypes.ShareAuditResponse{SourceKind: req.SourceKind, SourceID: p.ID, Visibility: req.Visibility, HasSummary: strings.TrimSpace(p.Summary) != "", Warnings: []string{}}
	for _, link := range p.Assets {
		if link.Asset == nil || link.Asset.Blob == nil || link.Asset.PackExclusionReason() != "" {
			out.ExcludedCount++
			continue
		}
		out.EligibleCount++
		out.TotalBytes += link.Asset.Blob.Size
	}
	if out.ExcludedCount > 0 {
		out.Warnings = append(out.Warnings, "private or restricted assets will be excluded")
	}
	if out.EligibleCount == 0 {
		out.Warnings = append(out.Warnings, "at least one eligible asset is required")
	}
	if !out.HasSummary {
		out.Warnings = append(out.Warnings, "a project summary is required")
	}
	out.Ready = out.HasSummary && out.EligibleCount > 0
	WriteJSON(w, http.StatusOK, out)
}

func (s *Server) handleExportShare(w http.ResponseWriter, r *http.Request) {
	// Version allocation is derived from the series ledger. Keep the complete
	// export and ledger write fenced so concurrent requests cannot reuse a
	// version number or publish keys from a stale recipient set.
	s.shareExportMu.Lock()
	defer s.shareExportMu.Unlock()
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.ShareExportRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if !validShareVisibility(req.Visibility) {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "invalid share visibility"))
		return
	}
	if req.SourceKind != "project" {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "share export currently supports project sources"))
		return
	}
	project, err := st.GetProject(r.Context(), req.SourceID)
	if err != nil {
		WriteError(w, err)
		return
	}
	series, err := resolveExportSeries(r.Context(), st, req, project)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventShareProgress, map[string]any{"phase": "started", "operation": "export", "series_id": series.ID, "visibility": req.Visibility})
	var buf bytes.Buffer
	packer, err := pack.NewPackerFromService(s.vaultSvc)
	if err != nil {
		WriteError(w, err)
		return
	}
	if _, err := packer.ExportToWriter(r.Context(), &buf, pack.ExportOptions{ProjectID: project.ID}); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventShareProgress, map[string]any{"phase": "packed", "operation": "export", "series_id": series.ID, "visibility": req.Visibility, "bytes": buf.Len()})
	payload := buf.Bytes()
	if req.Visibility == apitypes.ShareSealed {
		payload, err = buildSealedShareArchive(r.Context(), st, series, payload)
	} else {
		payload, err = buildPublicShareArchive(payload, string(req.Visibility), project.Title, project.Summary)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	hash := sha256.Sum256(payload)
	digest := hex.EncodeToString(hash[:])
	version := series.LatestVersion + 1
	if err := st.AddShareVersion(r.Context(), store.ShareVersionRecord{SeriesID: series.ID, Version: version, ContentSHA256: digest, AssetCount: len(project.Assets), Bytes: int64(len(payload))}); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventShareProgress, map[string]any{"phase": "completed", "operation": "export", "series_id": series.ID, "visibility": req.Visibility, "version": version, "bytes": len(payload)})
	series.LatestVersion = version
	response := apitypes.ShareExportResponse{Series: shareSeriesDTO(series), Version: apitypes.ShareVersionDTO{SeriesID: series.ID, Version: version, ContentSHA256: digest, AssetCount: len(project.Assets), Bytes: int64(len(payload))}}
	if strings.Contains(r.Header.Get("Accept"), "application/json") {
		WriteJSON(w, http.StatusOK, response)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-share-v%d.weftpack"`, project.Slug, version))
	w.Header().Set("X-Weft-Share-Series", series.ID)
	w.Header().Set("X-Weft-Share-Version", fmt.Sprintf("%d", version))
	w.Header().Set("X-Weft-Share-SHA256", digest)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(payload)
}

func resolveExportSeries(ctx context.Context, st *store.Store, req apitypes.ShareExportRequest, project domain.CreatorProject) (store.ShareSeriesRecord, error) {
	var err error
	var series store.ShareSeriesRecord
	if strings.TrimSpace(req.SeriesID) == "" {
		series, err = st.CreateShareSeries(ctx, req.SourceKind, project.ID, project.Title, string(req.Visibility), req.Locale)
	} else {
		series, err = st.GetShareSeries(ctx, req.SeriesID)
	}
	if err != nil {
		return store.ShareSeriesRecord{}, err
	}
	if series.SourceID != project.ID || series.Visibility != string(req.Visibility) {
		return store.ShareSeriesRecord{}, domain.NewError(domain.ErrInvalidArgument, "share series does not match the requested project or visibility")
	}
	return series, nil
}

func buildSealedShareArchive(ctx context.Context, st *store.Store, series store.ShareSeriesRecord, payload []byte) ([]byte, error) {
	codes, err := st.ListShareCodesForExport(ctx, series.ID)
	if err != nil {
		return nil, err
	}
	if len(codes) == 0 {
		return nil, domain.NewError(domain.ErrInvalidArgument, "sealed export requires at least one active share code")
	}
	var idBytes [16]byte
	if _, err := rand.Read(idBytes[:]); err != nil {
		return nil, err
	}
	packID := hex.EncodeToString(idBytes[:])
	cek := make([]byte, 32)
	if _, err := rand.Read(cek); err != nil {
		return nil, err
	}
	version := uint32(series.LatestVersion + 1)
	content, err := sharecrypto.EncryptContent(cek, packID, version, payload)
	if err != nil {
		return nil, err
	}
	type keyEntry struct {
		CodeID  string `json:"code_id"`
		Wrapped string `json:"wrapped"`
	}
	entries := make([]keyEntry, 0, len(codes))
	for _, code := range codes {
		wrapped, err := sharecrypto.WrapContentKey(code.Code, packID, version, cek)
		if err != nil {
			return nil, err
		}
		entries = append(entries, keyEntry{CodeID: code.CodeID, Wrapped: base64.RawURLEncoding.EncodeToString(wrapped)})
	}
	keys, _ := json.Marshal(map[string]any{"schema": "weft.keys.v3", "pack_id": packID, "version": version, "entries": entries})
	files := map[string][]byte{
		"weft/site.json":          []byte(fmt.Sprintf(`{"schema":"weft.site.v3","pack_id":"%s","visibility":"sealed","version":%d}`, packID, version)),
		"weft/sealed/content.enc": content,
		"weft/sealed/keys.json":   keys,
		"robots.txt":              []byte("User-agent: *\nDisallow: /\n"),
		"_headers":                []byte("/weft/objects/*\n  Content-Security-Policy: sandbox\n"),
		"UPLOAD.md":               []byte(shareUploadInstructions("sealed")),
	}
	if err := addShareViewer(files, "Weft Share", "noindex", true); err != nil {
		return nil, err
	}
	return zipShareFiles(files)
}

func validShareVisibility(value apitypes.ShareVisibility) bool {
	return value == apitypes.SharePublic || value == apitypes.ShareUnlisted || value == apitypes.ShareSealed
}

func buildPublicShareArchive(content []byte, visibility, title, summary string) ([]byte, error) {
	var id [16]byte
	if _, err := rand.Read(id[:]); err != nil {
		return nil, err
	}
	packID := hex.EncodeToString(id[:])
	site, err := json.Marshal(map[string]any{
		"schema": "weft.site.v3", "pack_id": packID, "visibility": visibility, "version": 1,
		"teaser":  map[string]any{"title": map[string]string{"en": title, "zh-CN": title}, "summary": map[string]string{"en": summary, "zh-CN": summary}},
		"content": map[string]any{"path": "weft/content.weftpack", "bytes": len(content)},
	})
	if err != nil {
		return nil, err
	}
	files := map[string][]byte{
		"robots.txt":            []byte("User-agent: *\n" + map[bool]string{true: "Disallow: /\n", false: "Allow: /\n"}[visibility == "unlisted"]),
		"_headers":              []byte("/weft/objects/*\n  Content-Security-Policy: sandbox\n"),
		"UPLOAD.md":             []byte(shareUploadInstructions(visibility)),
		"weft/site.json":        site,
		"weft/content.weftpack": content,
	}
	if err := addShareViewer(files, title, map[bool]string{true: "noindex", false: "index"}[visibility == "unlisted"], false); err != nil {
		return nil, err
	}
	return zipShareFiles(files)
}

func zipShareFiles(files map[string][]byte) ([]byte, error) {
	var out bytes.Buffer
	zw := zip.NewWriter(&out)
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		entry, createErr := zw.Create(name)
		if createErr != nil {
			return nil, createErr
		}
		if _, writeErr := entry.Write(files[name]); writeErr != nil {
			return nil, writeErr
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// addShareViewer puts the reader and the page that begins with it among the files of an export.
func addShareViewer(files map[string][]byte, title, robots string, sealed bool) error {
	viewer, err := sharecrypto.ReadViewer()
	if err != nil {
		return err
	}
	for name, data := range viewer.Files {
		files["weft/viewer/"+name] = data
	}
	files["index.html"] = shareIndexHTML(title, robots, viewer.Script, viewer.Style, sealed)
	return nil
}

func shareIndexHTML(title, robots, script, style string, sealed bool) []byte {
	connect := "'self'"
	img := "'self' blob: data:"
	if !sealed {
		img += " https:"
	}
	csp := fmt.Sprintf("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src %s; media-src 'self' blob:; font-src 'self'; connect-src %s; base-uri 'none'; form-action 'none'", img, connect)
	return []byte(fmt.Sprintf(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="%s"><meta http-equiv="Content-Security-Policy" content="%s"><title>%s</title><script type="module" src="./weft/viewer/%s"></script><link rel="stylesheet" href="./weft/viewer/%s"></head><body><div id="root"></div><script src="./weft/viewer/%s"></script></body></html>`, robots, htmlEscape(csp), htmlEscape(title), script, style, sharecrypto.LocalScript))
}

func shareUploadInstructions(visibility string) string {
	const look = "To look at it on this computer first, run `python3 -m http.server 8000` in this folder and open http://localhost:8000. A browser that opens `index.html` straight from the folder does not read the files beside it."
	const lookZH = "想先在这台电脑上看看，就在这个文件夹里运行 `python3 -m http.server 8000`，再打开 http://localhost:8000。直接双击 `index.html` 是不行的，浏览器不会去读旁边的文件。"
	if visibility == "sealed" {
		return "# Publish this sealed Weft share\n\nUpload everything in this folder to a website with https, and keep the names under `weft/` as they are. Whoever has the address and a code can read it.\n\n" + look + "\n\n# 发布加密 Weft 分享\n\n把这个文件夹里的东西全部传到一个 https 网站上，`weft/` 下面的文件名不要改。对方打开网址，输入访问码就能看。\n\n" + lookZH + "\n"
	}
	return "# Publish this Weft share\n\nUpload everything in this folder to any website, and keep the names under `weft/` as they are. Then open its address.\n\n" + look + "\n\n# 发布 Weft 分享\n\n把这个文件夹里的东西全部传到任意一个网站上，`weft/` 下面的文件名不要改，然后打开网址。\n\n" + lookZH + "\n"
}

func htmlEscape(value string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", "\"", "&quot;").Replace(value)
}

func shareSeriesDTO(r store.ShareSeriesRecord) apitypes.ShareSeriesDTO {
	return apitypes.ShareSeriesDTO{
		ID: r.ID, SourceKind: r.SourceKind, SourceID: r.SourceID, Title: r.Title,
		Visibility: apitypes.ShareVisibility(r.Visibility), Locale: r.Locale,
		SiteURL: r.SiteURL, LatestVersion: r.LatestVersion, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func (s *Server) handleListShareSeries(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	items, err := st.ListShareSeries(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	out := make([]apitypes.ShareSeriesDTO, 0, len(items))
	for _, item := range items {
		out = append(out, shareSeriesDTO(item))
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": out})
}

func (s *Server) handleGetShareSeries(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	item, err := st.GetShareSeries(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, shareSeriesDTO(item))
}

func shareVersionDTO(v store.ShareVersionRecord) apitypes.ShareVersionDTO {
	return apitypes.ShareVersionDTO{SeriesID: v.SeriesID, Version: v.Version, ExportedAt: v.ExportedAt, ContentSHA256: v.ContentSHA256, AssetCount: v.AssetCount, Bytes: v.Bytes}
}

func (s *Server) handleListShareVersions(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	items, err := st.ListShareVersions(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	out := make([]apitypes.ShareVersionDTO, 0, len(items))
	for _, item := range items {
		out = append(out, shareVersionDTO(item))
	}
	WriteJSON(w, http.StatusOK, apitypes.ListShareVersionsResponse{Items: out})
}

func (s *Server) handleCreateShareSeries(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.ShareExportRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.SourceKind) != "project" {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "share series currently supports project sources"))
		return
	}
	if _, err := st.GetProject(r.Context(), req.SourceID); err != nil {
		WriteError(w, err)
		return
	}
	if strings.TrimSpace(req.Title) == "" {
		req.Title = req.SourceID
	}
	item, err := st.CreateShareSeries(r.Context(), req.SourceKind, req.SourceID, req.Title, string(req.Visibility), req.Locale)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, shareSeriesDTO(item))
}

func shareCodeDTO(r store.ShareCodeRecord, includeSecret bool) apitypes.ShareCodeDTO {
	out := apitypes.ShareCodeDTO{ID: r.ID, SeriesID: r.SeriesID, Label: r.Label, CreatedAt: r.CreatedAt, RevokedAt: r.RevokedAt}
	if includeSecret {
		out.Code = shareCodeFormat(r.Code)
	}
	return out
}

func shareCodeFormat(raw []byte) string {
	if len(raw) == 0 {
		return ""
	}
	// Keep formatting in the share package. This local indirection avoids
	// exposing the stored byte slice through list responses.
	return sharecrypto.FormatCode(raw)
}

func (s *Server) handleListShareCodes(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	items, err := st.ListShareCodes(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	out := make([]apitypes.ShareCodeDTO, 0, len(items))
	for _, item := range items {
		out = append(out, shareCodeDTO(item, false))
	}
	WriteJSON(w, http.StatusOK, apitypes.ListShareCodesResponse{Items: out})
}

func (s *Server) handleCreateShareCode(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateShareCodeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	item, err := st.CreateShareCode(r.Context(), r.PathValue("id"), req.Label)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, shareCodeDTO(item, true))
}

func (s *Server) handleRevokeShareCode(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.RevokeShareCode(r.Context(), r.PathValue("id"), r.PathValue("code_id")); err != nil {
		WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
