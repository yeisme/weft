package httpapi

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io/fs"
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
	var series store.ShareSeriesRecord
	if strings.TrimSpace(req.SeriesID) == "" {
		series, err = st.CreateShareSeries(r.Context(), req.SourceKind, project.ID, project.Title, string(req.Visibility), req.Locale)
	} else {
		series, err = st.GetShareSeries(r.Context(), req.SeriesID)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	if series.SourceID != project.ID || series.Visibility != string(req.Visibility) {
		WriteError(w, domain.NewError(domain.ErrInvalidArgument, "share series does not match the requested project or visibility"))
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
		codes, err := st.ListShareCodesForExport(r.Context(), series.ID)
		if err != nil {
			WriteError(w, err)
			return
		}
		if len(codes) == 0 {
			WriteError(w, domain.NewError(domain.ErrInvalidArgument, "sealed export requires at least one active share code"))
			return
		}
		var idBytes [16]byte
		if _, err := rand.Read(idBytes[:]); err != nil {
			WriteError(w, err)
			return
		}
		packID := hex.EncodeToString(idBytes[:])
		cek := make([]byte, 32)
		if _, err := rand.Read(cek); err != nil {
			WriteError(w, err)
			return
		}
		version := uint32(series.LatestVersion + 1)
		content, err := sharecrypto.EncryptContent(cek, packID, version, payload)
		if err != nil {
			WriteError(w, err)
			return
		}
		type keyEntry struct {
			CodeID  string `json:"code_id"`
			Wrapped string `json:"wrapped"`
		}
		entries := make([]keyEntry, 0, len(codes))
		for _, code := range codes {
			wrapped, err := sharecrypto.WrapContentKey(code.Code, packID, version, cek)
			if err != nil {
				WriteError(w, err)
				return
			}
			entries = append(entries, keyEntry{CodeID: code.CodeID, Wrapped: base64.RawURLEncoding.EncodeToString(wrapped)})
		}
		keys, _ := json.Marshal(map[string]any{"schema": "weft.keys.v3", "pack_id": packID, "version": version, "entries": entries})
		var sealed bytes.Buffer
		zw := zip.NewWriter(&sealed)
		files := map[string][]byte{
			"weft/site.json":          []byte(fmt.Sprintf(`{"schema":"weft.site.v3","pack_id":"%s","visibility":"sealed","version":%d}`, packID, version)),
			"weft/sealed/content.enc": content,
			"weft/sealed/keys.json":   keys,
			"robots.txt":              []byte("User-agent: *\nDisallow: /\n"),
			"_headers":                []byte("/weft/objects/*\n  Content-Security-Policy: sandbox\n"),
			"UPLOAD.md":               []byte(shareUploadInstructions("sealed")),
		}
		viewerScript, viewerStyle := "", ""
		if viewer, viewerErr := sharecrypto.ViewerFiles(); viewerErr == nil {
			_ = fs.WalkDir(viewer, ".", func(name string, entry fs.DirEntry, walkErr error) error {
				if walkErr != nil || entry.IsDir() {
					return walkErr
				}
				data, readErr := fs.ReadFile(viewer, name)
				if readErr == nil {
					files["weft/viewer/"+name] = data
					if strings.HasSuffix(name, ".js") {
						viewerScript = name
					}
					if strings.HasSuffix(name, ".css") {
						viewerStyle = name
					}
				}
				return readErr
			})
		}
		if viewerScript != "" {
			files["index.html"] = shareIndexHTML("Weft Share", "noindex", viewerScript, viewerStyle, true)
		}
		for name, data := range files {
			entry, err := zw.Create(name)
			if err != nil {
				WriteError(w, err)
				return
			}
			if _, err := entry.Write(data); err != nil {
				WriteError(w, err)
				return
			}
		}
		if err := zw.Close(); err != nil {
			WriteError(w, err)
			return
		}
		payload = sealed.Bytes()
	} else {
		payload, err = buildPublicShareArchive(payload, string(req.Visibility), project.Title, project.Summary)
		if err != nil {
			WriteError(w, err)
			return
		}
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
		"index.html":            nil,
		"robots.txt":            []byte("User-agent: *\n" + map[bool]string{true: "Disallow: /\n", false: "Allow: /\n"}[visibility == "unlisted"]),
		"_headers":              []byte("/weft/objects/*\n  Content-Security-Policy: sandbox\n"),
		"UPLOAD.md":             []byte(shareUploadInstructions(visibility)),
		"weft/site.json":        site,
		"weft/content.weftpack": content,
	}
	viewer, err := sharecrypto.ViewerFiles()
	if err != nil {
		return nil, err
	}
	var script, style string
	err = fs.WalkDir(viewer, ".", func(name string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil || entry.IsDir() {
			return walkErr
		}
		data, readErr := fs.ReadFile(viewer, name)
		if readErr != nil {
			return readErr
		}
		if strings.HasSuffix(name, ".js") {
			script = name
		}
		if strings.HasSuffix(name, ".css") {
			style = name
		}
		files["weft/viewer/"+name] = data
		return nil
	})
	if err != nil {
		return nil, err
	}
	if script == "" || style == "" {
		return nil, fmt.Errorf("static share viewer bundle is missing")
	}
	files["index.html"] = shareIndexHTML(title, map[bool]string{true: "noindex", false: "index"}[visibility == "unlisted"], script, style, false)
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

func shareIndexHTML(title, robots, script, style string, sealed bool) []byte {
	connect := "'self'"
	img := "'self' blob: data:"
	if !sealed {
		img += " https:"
	}
	csp := fmt.Sprintf("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src %s; media-src 'self' blob:; font-src 'self'; connect-src %s; base-uri 'none'; form-action 'none'", img, connect)
	return []byte(fmt.Sprintf(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="%s"><meta http-equiv="Content-Security-Policy" content="%s"><title>%s</title><script type="module" src="./weft/viewer/%s"></script><link rel="stylesheet" href="./weft/viewer/%s"></head><body><div id="root"></div></body></html>`, robots, htmlEscape(csp), htmlEscape(title), script, style))
}

func shareUploadInstructions(visibility string) string {
	if visibility == "sealed" {
		return "# Publish this sealed Weft share\n\nUpload this directory to an HTTPS static host without renaming files under `weft/`. Recipients open `index.html` and enter their code.\n\n# 发布加密 Weft 分享\n\n请将整个目录上传到 HTTPS 静态托管，不要重命名 `weft/` 下的文件。接收者打开 `index.html` 后输入访问码。\n"
	}
	return "# Publish this Weft share\n\nUpload this directory to a static host without renaming files under `weft/`. Open `index.html` to read the share.\n\n# 发布 Weft 分享\n\n请将整个目录上传到静态托管，不要重命名 `weft/` 下的文件。打开 `index.html` 即可阅读分享。\n"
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
