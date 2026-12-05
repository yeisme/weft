package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	"image/png"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/transfer"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	maxClipboardImageBytes = 64 << 20 // 64 MiB safety cap for CopyAsset clipboard writes
)

var (
	errForbidden            = errors.New("forbidden")
	errUnsupportedInWebView = errors.New("unsupported_in_webview")
	errClipboardEmpty       = errors.New("clipboard_empty")
	errDaemonUnavailable    = errors.New("daemon_unavailable")
	errInvalidArgument      = errors.New("invalid_argument")
	errPathDenied           = errors.New("path_denied")
	errNotFound             = errors.New("not_found")

	sha256HexRe = regexp.MustCompile(`^[0-9a-f]{64}$`)
	pngMagic    = []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}
)

// CapsuleHandoff is emitted to the main Studio window when OpenMain hands off a route.
type CapsuleHandoff struct {
	Route string `json:"route"`
}

// HostState is emitted to renderer pages when the desktop host connectivity changes.
type HostState struct {
	Online   bool   `json:"online"`
	Mode     string `json:"mode"`
	ReadOnly bool   `json:"read_only"`
}

// Package-level typed MyGo events emitted from Go to WebView pages.
var (
	EventCapsuleHandoff = mygo.NewEvent[CapsuleHandoff]("capsule.handoff")
	EventHostState      = mygo.NewEvent[HostState]("host.state")
)

// HostCaps describes progressive native desktop capabilities exposed to studio/.
// Per mygo@v0.6.3 verification, Window.StartDataDrag requires native UI, so
// WebView windows cleanly advertise DragOut: false and use CopyAsset/RevealAsset.
type HostCaps struct {
	NativeDialogs  bool `json:"nativeDialogs"`
	ClipboardImage bool `json:"clipboardImage"`
	DragOut        bool `json:"dragOut"`
	Reveal         bool `json:"reveal"`
	Capsule        bool `json:"capsule"`
}

// ImportOptions carries optional Vault metadata for ImportFiles.
type ImportOptions struct {
	Kind        string `json:"kind,omitempty"`
	Slot        string `json:"slot,omitempty"`
	ViewID      string `json:"view_id,omitempty"`
	Rights      string `json:"rights,omitempty"`
	Sensitivity string `json:"sensitivity,omitempty"`
}

// JobRef summarizes a native batch import without exposing any host paths.
type JobRef struct {
	ID        string    `json:"id"`
	Kind      string    `json:"kind"`
	State     string    `json:"state"`
	Progress  float64   `json:"progress"`
	CreatedAt time.Time `json:"created_at"`
	AssetIDs  []string  `json:"asset_ids,omitempty"`
	Imported  int       `json:"imported"`
	DedupeHit int       `json:"dedupe_hit,omitempty"`
}

type daemonAPI interface {
	RegisterRepoByPath(ctx context.Context, req client.RegisterRepoByPathRequest) (apitypes.RepoDTO, error)
	IngestAsset(ctx context.Context, reader io.Reader, filename string, opts client.IngestAssetOptions) (apitypes.IngestAssetResponse, error)
	GetAsset(ctx context.Context, assetID string) (apitypes.AssetDTO, string, error)
	OpenAssetContent(ctx context.Context, assetID, variant string) (*client.AssetContentStream, error)
}

type clipboardBridge interface {
	ReadFiles() ([]string, error)
	ReadPNG() ([]byte, error)
	WriteText(text string) error
	WritePNG(data []byte) error
}

type mygoClipboard struct{}

func (mygoClipboard) ReadFiles() ([]string, error) { return mygo.Clipboard.ReadFiles() }
func (mygoClipboard) ReadPNG() ([]byte, error)     { return mygo.Clipboard.ReadFormat(transfer.PNG) }
func (mygoClipboard) WriteText(text string) error {
	return mygo.Clipboard.Write(transfer.TextData(text))
}
func (mygoClipboard) WritePNG(data []byte) error {
	return mygo.Clipboard.Write(transfer.New(transfer.NewItem(transfer.Bytes(transfer.PNG, data))))
}

// Host is the minimal MyGo Bind facade exposing ONLY the 11 vetted native
// desktop capabilities. Every exported method takes context.Context first,
// enforces trustedCall(ctx, scope) as its first check (fail-closed), and never
// returns host filesystem paths.
type Host struct {
	mu           sync.RWMutex
	dataDir      string
	authorizer   func(ctx context.Context, scope pageScope) bool
	daemon       daemonAPI
	openDialog   func(ctx context.Context, opts mygo.OpenDialogOptions) ([]string, error)
	clipboard    clipboardBridge
	revealFile   func(absPath string) error
	openExternal func(rawURL string) error
	capsule      *capsuleController
	focusMain    func(route string) error
}

func newHost(dataDir, devOrigin string, cli *client.Client) *Host {
	h := &Host{
		dataDir: dataDir,
		authorizer: func(ctx context.Context, scope pageScope) bool {
			return trustedCall(ctx, devOrigin, scope)
		},
		openDialog: func(ctx context.Context, opts mygo.OpenDialogOptions) ([]string, error) {
			opts.Parent = mygo.CallerWindow(ctx)
			return mygo.Dialog.Open(opts)
		},
		clipboard: mygoClipboard{},
		revealFile: func(absPath string) error {
			mygo.Shell.ShowItemInFolder(absPath)
			return nil
		},
		openExternal: func(rawURL string) error {
			return mygo.Shell.OpenExternal(rawURL)
		},
	}
	if cli != nil {
		h.daemon = cli
	}
	return h
}

func (h *Host) setDaemon(cli daemonAPI) {
	h.mu.Lock()
	h.daemon = cli
	h.mu.Unlock()
}

func (h *Host) setWindows(mainWin *mygo.Window, capCtrl *capsuleController) {
	h.mu.Lock()
	h.capsule = capCtrl
	if mainWin != nil {
		h.focusMain = func(route string) error {
			mainWin.Show()
			mainWin.Focus()
			_ = EventCapsuleHandoff.Emit(mainWin, CapsuleHandoff{Route: route})
			return nil
		}
	}
	h.mu.Unlock()
}

// authorize fails CLOSED whenever authorizer is nil or rejects the caller.
func (h *Host) authorize(ctx context.Context, scope pageScope) bool {
	if h == nil || ctx == nil {
		return false
	}
	h.mu.RLock()
	auth := h.authorizer
	h.mu.RUnlock()
	if auth == nil {
		return false
	}
	return auth(ctx, scope)
}

func (h *Host) currentDaemon() daemonAPI {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.daemon
}

// 1. Capabilities reports native desktop capabilities to Studio & Capsule.
func (h *Host) Capabilities(ctx context.Context) (HostCaps, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return HostCaps{}, errForbidden
	}
	return HostCaps{
		NativeDialogs:  true,
		ClipboardImage: true,
		DragOut:        false, // Window.StartDataDrag requires native UI; WebView uses CopyAsset/RevealAsset.
		Reveal:         true,
		Capsule:        true,
	}, nil
}

// 2. PickRepository opens a native directory picker (main window only),
// verifies repository.json after EvalSymlinks, registers with the daemon, and
// returns ONLY {repo_id, display_label}.
func (h *Host) PickRepository(ctx context.Context) (*apitypes.RepoGrantDTO, error) {
	if !h.authorize(ctx, scopeMainOnly) {
		return nil, errForbidden
	}
	d := h.currentDaemon()
	if d == nil {
		return nil, errDaemonUnavailable
	}
	h.mu.RLock()
	openDlg := h.openDialog
	h.mu.RUnlock()
	if openDlg == nil {
		return nil, errInvalidArgument
	}

	picked, err := openDlg(ctx, mygo.OpenDialogOptions{
		Title:     "Select Weft Template Repository",
		Directory: true,
	})
	if err != nil {
		return nil, errInvalidArgument
	}
	if len(picked) == 0 {
		return nil, nil
	}

	resolved, err := filepath.EvalSymlinks(picked[0])
	if err != nil {
		return nil, errPathDenied
	}
	info, err := os.Stat(resolved)
	if err != nil || !info.IsDir() || isSensitivePath(resolved) {
		return nil, errPathDenied
	}

	repoMetaPath := filepath.Join(resolved, "repository.json")
	metaBytes, err := os.ReadFile(repoMetaPath)
	if err != nil {
		return nil, fmt.Errorf("repository_json_missing")
	}
	var meta struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	_ = json.Unmarshal(metaBytes, &meta)
	label := strings.TrimSpace(meta.Name)
	if label == "" {
		label = sanitizeLabel(filepath.Base(resolved), "Repository")
	}

	repoDTO, err := d.RegisterRepoByPath(ctx, client.RegisterRepoByPathRequest{
		Path:         resolved,
		ID:           strings.TrimSpace(meta.ID),
		DisplayLabel: label,
	})
	if err != nil {
		return nil, fmt.Errorf("register_repo_failed")
	}
	return &apitypes.RepoGrantDTO{
		RepoID:       repoDTO.ID,
		DisplayLabel: repoDTO.DisplayLabel,
	}, nil
}

// 3. ImportFiles opens a native multi-file media picker (main window only) and
// streams selected files directly from Go to the daemon Vault ingest endpoint.
func (h *Host) ImportFiles(ctx context.Context, opts ImportOptions) (*JobRef, error) {
	if !h.authorize(ctx, scopeMainOnly) {
		return nil, errForbidden
	}
	d := h.currentDaemon()
	if d == nil {
		return nil, errDaemonUnavailable
	}
	h.mu.RLock()
	openDlg := h.openDialog
	h.mu.RUnlock()
	if openDlg == nil {
		return nil, errInvalidArgument
	}

	picked, err := openDlg(ctx, mygo.OpenDialogOptions{
		Title:    "Import Media Assets to Weft Vault",
		Multiple: true,
		Filters: []mygo.FileFilter{{
			Name:       "Visual & Audio Assets",
			Extensions: []string{"png", "jpg", "jpeg", "webp", "gif", "mp4", "wav", "mp3"},
		}},
	})
	if err != nil {
		return nil, errInvalidArgument
	}
	if len(picked) == 0 {
		return nil, nil
	}

	return h.ingestLocalFiles(ctx, d, picked, opts, "Finder")
}

// 4. PasteClipboardToVault reads files or PNG image bytes from the OS clipboard
// purely in Go and streams them straight into the daemon Vault (bytes NEVER touch JS).
func (h *Host) PasteClipboardToVault(ctx context.Context) (*apitypes.IngestAssetResponse, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return nil, errForbidden
	}
	d := h.currentDaemon()
	if d == nil {
		return nil, errDaemonUnavailable
	}
	h.mu.RLock()
	cb := h.clipboard
	h.mu.RUnlock()
	if cb == nil {
		return nil, errClipboardEmpty
	}

	// Prefer Finder/Explorer copied files when available.
	if files, err := cb.ReadFiles(); err == nil && len(files) > 0 {
		for _, rawPath := range files {
			resp, ingestErr := h.ingestOneLocalFile(ctx, d, rawPath, ImportOptions{}, "clipboard")
			if ingestErr == nil {
				return &resp, nil
			}
		}
	}

	// Otherwise read PNG image bytes directly via transfer.PNG.
	pngBytes, err := cb.ReadPNG()
	if err != nil || len(pngBytes) == 0 {
		return nil, errClipboardEmpty
	}
	resp, err := d.IngestAsset(ctx, bytes.NewReader(pngBytes), "clipboard.png", client.IngestAssetOptions{
		SourceLabel: "clipboard",
	})
	if err != nil {
		return nil, fmt.Errorf("ingest_failed")
	}
	return &resp, nil
}

// 5. CopyText writes plain UTF-8 text to the OS clipboard via mygo.Clipboard.Write.
func (h *Host) CopyText(ctx context.Context, text string) error {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return errForbidden
	}
	h.mu.RLock()
	cb := h.clipboard
	h.mu.RUnlock()
	if cb == nil {
		return errInvalidArgument
	}
	if err := cb.WriteText(text); err != nil {
		return fmt.Errorf("clipboard_write_failed")
	}
	return nil
}

// 6. CopyAsset fetches asset bytes from the daemon and writes PNG image data to
// the OS clipboard via mygo.Clipboard.Write(transfer.PNG).
func (h *Host) CopyAsset(ctx context.Context, assetID string) error {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return errForbidden
	}
	if !safeAssetIDRe.MatchString(strings.TrimSpace(assetID)) {
		return errInvalidArgument
	}
	d := h.currentDaemon()
	if d == nil {
		return errDaemonUnavailable
	}
	h.mu.RLock()
	cb := h.clipboard
	h.mu.RUnlock()
	if cb == nil {
		return errInvalidArgument
	}

	stream, err := d.OpenAssetContent(ctx, strings.TrimSpace(assetID), "original")
	if err != nil {
		return fmt.Errorf("asset_fetch_failed")
	}
	defer func() { _ = stream.Close() }()

	raw, err := io.ReadAll(io.LimitReader(stream.Body, maxClipboardImageBytes+1))
	if err != nil || len(raw) == 0 || len(raw) > maxClipboardImageBytes {
		return fmt.Errorf("asset_too_large")
	}

	pngBytes, err := ensurePNGBytes(raw)
	if err != nil {
		return fmt.Errorf("unsupported_clipboard_image")
	}
	if err := cb.WritePNG(pngBytes); err != nil {
		return fmt.Errorf("clipboard_write_failed")
	}
	return nil
}

// 7. DragAssetOut returns a typed unsupported_in_webview error without panicking:
// per mygo@v0.6.3 verification, Window.StartDataDrag requires native UI, so
// WebView surfaces use CopyAsset and RevealAsset instead.
func (h *Host) DragAssetOut(ctx context.Context, assetID string) error {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return errForbidden
	}
	if !safeAssetIDRe.MatchString(strings.TrimSpace(assetID)) {
		return errInvalidArgument
	}
	return errUnsupportedInWebView
}

// 8. RevealAsset locates the content-addressed blob in Finder/Explorer purely
// on the Go side (main window only) without ever returning a path to JS.
func (h *Host) RevealAsset(ctx context.Context, assetID string) error {
	if !h.authorize(ctx, scopeMainOnly) {
		return errForbidden
	}
	if !safeAssetIDRe.MatchString(strings.TrimSpace(assetID)) {
		return errInvalidArgument
	}
	d := h.currentDaemon()
	if d == nil {
		return errDaemonUnavailable
	}
	asset, _, err := d.GetAsset(ctx, strings.TrimSpace(assetID))
	if err != nil {
		return errNotFound
	}
	sha := strings.ToLower(strings.TrimSpace(asset.BlobSHA256))
	if !sha256HexRe.MatchString(sha) {
		return errNotFound
	}

	h.mu.RLock()
	dataDir := h.dataDir
	revealFn := h.revealFile
	h.mu.RUnlock()
	if dataDir == "" || revealFn == nil {
		return errNotFound
	}

	objectsRoot := filepath.Join(dataDir, "vault", "objects", "sha256")
	candidate := filepath.Join(objectsRoot, sha[:2], sha[2:4], sha)
	realRoot, err := filepath.EvalSymlinks(objectsRoot)
	if err != nil {
		return errNotFound
	}
	realCandidate, err := filepath.EvalSymlinks(candidate)
	if err != nil {
		return errNotFound
	}
	rel, err := filepath.Rel(realRoot, realCandidate)
	if err != nil || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return errPathDenied
	}
	if err := revealFn(realCandidate); err != nil {
		return fmt.Errorf("reveal_failed")
	}
	return nil
}

// 9. OpenExternal opens strictly validated https:// URLs only (main window only).
func (h *Host) OpenExternal(ctx context.Context, rawURL string) error {
	if !h.authorize(ctx, scopeMainOnly) {
		return errForbidden
	}
	clean, err := validateExternalHTTPS(rawURL)
	if err != nil {
		return err
	}
	h.mu.RLock()
	openFn := h.openExternal
	h.mu.RUnlock()
	if openFn == nil {
		return errInvalidArgument
	}
	if err := openFn(clean); err != nil {
		return fmt.Errorf("open_external_failed")
	}
	return nil
}

// 10. ToggleCapsule shows (via ShowInactive) or hides the Weft Capsule window.
func (h *Host) ToggleCapsule(ctx context.Context) (bool, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return false, errForbidden
	}
	h.mu.RLock()
	capCtrl := h.capsule
	h.mu.RUnlock()
	if capCtrl == nil {
		return false, nil
	}
	return capCtrl.toggle(), nil
}

// 11. OpenMain sanitizes route, focuses the main Studio window, and emits
// EventCapsuleHandoff so the SPA navigates without trusting raw external URLs.
func (h *Host) OpenMain(ctx context.Context, route string) error {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return errForbidden
	}
	clean, err := sanitizeMainRoute(route)
	if err != nil {
		return err
	}
	h.mu.RLock()
	focusFn := h.focusMain
	h.mu.RUnlock()
	if focusFn == nil {
		return nil
	}
	return focusFn(clean)
}

// handleFileDrop processes OS file drops purely in Go (streaming bytes straight
// into the daemon Vault without ever exposing host paths to JS).
func (h *Host) handleFileDrop(ctx context.Context, paths []string) {
	d := h.currentDaemon()
	if d == nil || len(paths) == 0 {
		return
	}
	_, _ = h.ingestLocalFiles(ctx, d, paths, ImportOptions{}, "drop")
}

func (h *Host) ingestLocalFiles(ctx context.Context, d daemonAPI, paths []string, opts ImportOptions, sourceLabel string) (*JobRef, error) {
	now := time.Now().UTC()
	ref := &JobRef{
		ID:        fmt.Sprintf("ingest_%d", now.UnixNano()),
		Kind:      "vault_ingest",
		State:     "succeeded",
		Progress:  1.0,
		CreatedAt: now,
	}
	for _, p := range paths {
		resp, err := h.ingestOneLocalFile(ctx, d, p, opts, sourceLabel)
		if err != nil {
			continue
		}
		ref.AssetIDs = append(ref.AssetIDs, resp.Asset.ID)
		ref.Imported++
		if resp.DedupeHit {
			ref.DedupeHit++
		}
	}
	if ref.Imported == 0 {
		return nil, errPathDenied
	}
	return ref, nil
}

func (h *Host) ingestOneLocalFile(ctx context.Context, d daemonAPI, rawPath string, opts ImportOptions, sourceLabel string) (apitypes.IngestAssetResponse, error) {
	resolved, err := filepath.EvalSymlinks(strings.TrimSpace(rawPath))
	if err != nil {
		return apitypes.IngestAssetResponse{}, errPathDenied
	}
	if isSensitivePath(resolved) || !isAllowedMediaExtension(resolved) {
		return apitypes.IngestAssetResponse{}, errPathDenied
	}
	info, err := os.Stat(resolved)
	if err != nil || info.IsDir() || !info.Mode().IsRegular() {
		return apitypes.IngestAssetResponse{}, errPathDenied
	}

	f, err := os.Open(resolved)
	if err != nil {
		return apitypes.IngestAssetResponse{}, errPathDenied
	}
	defer func() { _ = f.Close() }()

	return d.IngestAsset(ctx, f, filepath.Base(resolved), client.IngestAssetOptions{
		Kind:        opts.Kind,
		Slot:        opts.Slot,
		ViewID:      opts.ViewID,
		Rights:      opts.Rights,
		Sensitivity: opts.Sensitivity,
		SourceLabel: sourceLabel,
	})
}

func validateExternalHTTPS(rawURL string) (string, error) {
	s := strings.TrimSpace(rawURL)
	if s == "" || strings.ContainsAny(s, "\r\n\x00") {
		return "", errInvalidArgument
	}
	u, err := url.Parse(s)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Opaque != "" {
		return "", errInvalidArgument
	}
	return u.String(), nil
}

func ensurePNGBytes(raw []byte) ([]byte, error) {
	if bytes.HasPrefix(raw, pngMagic) {
		return raw, nil
	}
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func isAllowedMediaExtension(p string) bool {
	switch strings.ToLower(filepath.Ext(p)) {
	case ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".wav", ".mp3":
		return true
	default:
		return false
	}
}

func isSensitivePath(p string) bool {
	cleaned := strings.ToLower(filepath.ToSlash(filepath.Clean(p)))
	for _, seg := range strings.Split(cleaned, "/") {
		switch seg {
		case ".ssh", ".aws", ".gnupg", ".kube", ".docker", ".npmrc", ".netrc", ".git-credentials", "keychains":
			return true
		}
		if strings.HasPrefix(seg, ".env") {
			return true
		}
	}
	for _, prefix := range []string{"/etc/", "/private/etc/", "/system/", "/proc/", "/sys/", "c:/windows/"} {
		if strings.HasPrefix(cleaned, prefix) {
			return true
		}
	}
	return false
}
