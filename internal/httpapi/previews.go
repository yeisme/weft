package httpapi

import (
	"encoding/json"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/format"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) assetDTO(a domain.Asset) apitypes.AssetDTO {
	dto := toAssetDTO(a)
	if b := a.Blob; b != nil && b.MediaKind == "audio" && s.vaultSvc != nil {
		if f, ok := format.ByID(b.Format); ok && f.Browser != format.Yes {
			if file, _, _, err := s.vaultSvc.CAS().OpenDerived(b.SHA256, "play.m4a"); err == nil {
				file.Close()
				dto.DisplayURL = dto.ContentURL + store.DerivedQuery("display")
			}
		}
	}
	return dto
}

func contentDisposition(w http.ResponseWriter, r *http.Request, variant, id, name, m string) {
	f, known := format.ByID(id)
	inline := strings.HasPrefix(m, "text/") || strings.HasPrefix(m, "audio/") || strings.HasPrefix(m, "video/") || strings.HasPrefix(m, "font/") || m == "application/pdf" || m == "application/json" || strings.HasPrefix(m, "image/") && (!known || f.Browser != format.No)
	if id == "other" && variant == "original" {
		w.Header().Set("Content-Type", "application/octet-stream")
		inline = false
	}
	if r.URL.Query().Get("download") != "1" && (variant != "original" || inline) {
		return
	}
	if name == "" {
		name = "download"
		if len(f.Exts) > 0 {
			name += f.Exts[0]
		}
	}
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
}

func (s *Server) pendingPreviews(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	n, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if n <= 0 {
		n = 8
	}
	filter := ""
	args := []any{}
	if wanted := strings.FieldsFunc(r.URL.Query().Get("for"), func(r rune) bool { return r == ',' }); len(wanted) > 0 {
		marks := strings.Repeat("?,", len(wanted)-1) + "?"
		filter = " AND (f.family IN (" + marks + ") OR f.format IN (" + marks + "))"
		for range 2 {
			for _, id := range wanted {
				args = append(args, strings.TrimSpace(id))
			}
		}
	}
	args = append(args, min(n, 20))
	rows, err := s.vaultSvc.Store().DB().QueryContext(r.Context(), `SELECT a.id FROM blob_facts f JOIN assets a ON a.blob_sha256=f.blob_sha256 WHERE f.preview='client' AND a.deleted_at IS NULL`+filter+` ORDER BY a.created_at DESC,a.id DESC LIMIT ?`, args...)
	if err != nil {
		WriteError(w, err)
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			break
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err == nil {
		err = rows.Err()
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.AssetDTO, 0, len(ids))
	for _, id := range ids {
		if a, e := s.vaultSvc.GetAsset(r.Context(), id); e == nil {
			items = append(items, s.assetDTO(a))
		}
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) putPreview(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 9<<20)
	if err := r.ParseMultipartForm(9 << 20); err != nil {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid preview upload", nil)
		return
	}
	defer r.MultipartForm.RemoveAll()
	file, h, err := r.FormFile("image")
	if err != nil {
		writeErrorCode(w, domain.ErrInvalidArgument, "image required", nil)
		return
	}
	defer file.Close()
	if h.Size > 8<<20 {
		writeErrorCode(w, domain.ErrPayloadTooLarge, "preview exceeds 8 MiB", nil)
		return
	}
	var facts ingest.ClientFacts
	if raw := r.FormValue("facts"); raw != "" && json.Unmarshal([]byte(raw), &facts) != nil {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid preview facts", nil)
		return
	}
	if err = s.vaultSvc.AcceptPreview(r.Context(), r.PathValue("id"), file, facts); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type desktopOpener interface{ Open(string) error }
type systemOpener struct{}

func (systemOpener) Open(path string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", path).Run()
	case "windows":
		return exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", path).Run()
	default:
		return exec.Command("xdg-open", path).Run()
	}
}

func (s *Server) openAsset(w http.ResponseWriter, r *http.Request, a domain.Asset) {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	desktop := runtime.GOOS == "darwin" || runtime.GOOS == "windows" || runtime.GOOS == "linux" && (os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != "")
	name := store.OriginalName(a.OriginalName)
	ext := format.Ext(name)
	hint, _ := format.ForName(name)
	// The OS selects the app by extension, even when the bytes say otherwise.
	matches := a.Blob != nil && (hint.ID == a.Blob.Format || hint.ID == "m4a" && a.Blob.Format == "alac")
	macro := ext == ".docm" || ext == ".xlsm" || ext == ".pptm"
	proxied := r.Header.Values("Forwarded") != nil || r.Header.Values("X-Forwarded-For") != nil || r.Header.Values("X-Real-IP") != nil
	if proxied || !net.ParseIP(host).IsLoopback() || !desktop || !hint.Open || !matches || macro || !filepath.IsLocal(name) || strings.Contains(name, ":") {
		writeErrorCode(w, domain.ErrPathDenied, "cannot open this file here", nil)
		return
	}
	src, err := s.vaultSvc.CAS().OpenObject(a.BlobSHA256)
	if err != nil {
		WriteError(w, err)
		return
	}
	defer src.Close()
	dir, err := os.MkdirTemp(filepath.Join(s.vaultSvc.CAS().Root(), "tmp"), "open-*")
	if err != nil {
		WriteError(w, err)
		return
	}
	path := filepath.Join(dir, name)
	dst, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0400)
	if err == nil {
		_, err = io.Copy(dst, src)
		if e := dst.Close(); err == nil {
			err = e
		}
	}
	if err == nil {
		opener := s.opener
		if opener == nil {
			opener = systemOpener{}
		}
		err = opener.Open(path)
	}
	if err != nil {
		os.RemoveAll(dir)
		writeErrorCode(w, domain.ErrInternal, "could not open file", nil)
		return
	}
	time.AfterFunc(24*time.Hour, func() { os.RemoveAll(dir) })
	WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
