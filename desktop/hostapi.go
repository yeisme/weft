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
	"net/http"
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

const maxClipboardImageBytes = 64 << 20

var (
	errForbidden            = errors.New("forbidden")
	errUnsupportedInWebView = errors.New("unsupported_in_webview")
	errClipboardEmpty       = errors.New("clipboard_empty")
	errDaemonUnavailable    = errors.New("daemon_unavailable")
	errInvalidArgument      = errors.New("invalid_argument")
	errPathDenied           = errors.New("path_denied")
	errNotFound             = errors.New("not_found")
	sha256HexRe             = regexp.MustCompile(`^[0-9a-f]{64}$`)
	pngMagic                = []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}
	EventCapsuleHandoff     = mygo.NewEvent[CapsuleHandoff]("capsule.handoff")
	EventHostState          = mygo.NewEvent[HostState]("host.state")
)

type CapsuleHandoff struct {
	Route string `json:"route"`
}
type HostState struct {
	Online   bool   `json:"online"`
	Mode     string `json:"mode"`
	ReadOnly bool   `json:"read_only"`
}
type HostCaps struct {
	NativeDialogs  bool `json:"nativeDialogs"`
	ClipboardImage bool `json:"clipboardImage"`
	DragOut        bool `json:"dragOut"`
	Reveal         bool `json:"reveal"`
	Capsule        bool `json:"capsule"`
}
type ImportOptions struct {
	Stage       string `json:"stage,omitempty"`
	Rights      string `json:"rights,omitempty"`
	Sensitivity string `json:"sensitivity,omitempty"`
}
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
		dataDir:    dataDir,
		authorizer: func(ctx context.Context, scope pageScope) bool { return trustedCall(ctx, devOrigin, scope) },
		openDialog: func(ctx context.Context, opts mygo.OpenDialogOptions) ([]string, error) {
			opts.Parent = mygo.CallerWindow(ctx)
			return mygo.Dialog.Open(opts)
		},
		clipboard:    mygoClipboard{},
		revealFile:   func(absPath string) error { mygo.Shell.ShowItemInFolder(absPath); return nil },
		openExternal: func(rawURL string) error { return mygo.Shell.OpenExternal(rawURL) },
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

func (h *Host) authorize(ctx context.Context, scope pageScope) bool {
	if h == nil || ctx == nil {
		return false
	}
	h.mu.RLock()
	auth := h.authorizer
	h.mu.RUnlock()
	return auth != nil && auth(ctx, scope)
}

func (h *Host) currentDaemon() daemonAPI {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.daemon
}

func (h *Host) Capabilities(ctx context.Context) (HostCaps, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return HostCaps{}, errForbidden
	}
	return HostCaps{NativeDialogs: true, ClipboardImage: true, DragOut: false, Reveal: true, Capsule: true}, nil
}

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
		Title: "Import Assets to Weft Vault", Multiple: true,
		Filters: []mygo.FileFilter{{Name: "Creator Media & Documents", Extensions: []string{"png", "jpg", "jpeg", "webp", "gif", "mp4", "webm", "mov", "wav", "mp3", "pdf", "md", "txt", "html", "svg"}}},
	})
	if err != nil {
		return nil, errInvalidArgument
	}
	if len(picked) == 0 {
		return nil, nil
	}
	return h.ingestLocalFiles(ctx, d, picked, opts, "Finder")
}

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
	if files, err := cb.ReadFiles(); err == nil && len(files) > 0 {
		for _, rawPath := range files {
			if resp, ingestErr := h.ingestOneLocalFile(ctx, d, rawPath, ImportOptions{}, "clipboard"); ingestErr == nil {
				return &resp, nil
			}
		}
	}
	pngBytes, err := cb.ReadPNG()
	if err != nil || len(pngBytes) == 0 {
		return nil, errClipboardEmpty
	}
	resp, err := d.IngestAsset(ctx, bytes.NewReader(pngBytes), "clipboard.png", client.IngestAssetOptions{SourceLabel: "clipboard"})
	if err != nil {
		return nil, fmt.Errorf("ingest_failed")
	}
	return &resp, nil
}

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

func (h *Host) DragAssetOut(ctx context.Context, assetID string) error {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return errForbidden
	}
	if !safeAssetIDRe.MatchString(strings.TrimSpace(assetID)) {
		return errInvalidArgument
	}
	return errUnsupportedInWebView
}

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
	dataDir, revealFn := h.dataDir, h.revealFile
	h.mu.RUnlock()
	if dataDir == "" || revealFn == nil {
		return errNotFound
	}
	objectsRoot := filepath.Join(dataDir, "vault", "objects", "sha256")
	realRoot, err := filepath.EvalSymlinks(objectsRoot)
	if err != nil {
		return errNotFound
	}
	realCandidate, err := filepath.EvalSymlinks(filepath.Join(objectsRoot, sha[:2], sha[2:4], sha))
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

func (h *Host) handleFileDrop(ctx context.Context, paths []string) {
	if d := h.currentDaemon(); d != nil && len(paths) > 0 {
		_, _ = h.ingestLocalFiles(ctx, d, paths, ImportOptions{}, "drop")
	}
}

func (h *Host) ingestLocalFiles(ctx context.Context, d daemonAPI, paths []string, opts ImportOptions, sourceLabel string) (*JobRef, error) {
	now := time.Now().UTC()
	ref := &JobRef{ID: fmt.Sprintf("ingest_%d", now.UnixNano()), Kind: "vault_ingest", State: "succeeded", Progress: 1.0, CreatedAt: now}
	for _, p := range paths {
		resp, err := h.ingestOneLocalFile(ctx, d, p, opts, sourceLabel)
		if err != nil {
			continue
		}
		ref.AssetIDs = append(ref.AssetIDs, resp.Asset.ID)
		ref.Imported++
		if resp.Deduplicated {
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
	if err != nil || isSensitivePath(resolved) || !isAllowedMediaExtension(resolved) {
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
		Stage: opts.Stage, Rights: opts.Rights, Sensitivity: opts.Sensitivity, SourceLabel: sourceLabel,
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
	return out.Bytes(), png.Encode(&out, img)
}

func isAllowedMediaExtension(p string) bool {
	switch strings.ToLower(filepath.Ext(p)) {
	case ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".webm", ".mov", ".wav", ".mp3", ".pdf", ".md", ".txt", ".html", ".svg":
		return true
	}
	return false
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

func (h *Host) GetRuntimeMode(ctx context.Context) (string, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return "", errForbidden
	}
	cli, ok := h.currentDaemon().(*client.Client)
	if !ok || cli == nil {
		return "", errDaemonUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, serverProbeWait)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", cli.BaseURL()+"/api/v1/runtime/info", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set(client.TokenHeaderName, cli.Token())
	resp, err := cli.Transport().RoundTrip(req)
	if err != nil {
		return "", errServerUnreachable
	}
	defer resp.Body.Close()
	var v apitypes.RuntimeInfoDTO
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 32768)).Decode(&v) != nil || v.Mode != "embedded" && v.Mode != "headless" {
		return "", errServerIncompatible
	}
	return v.Mode, nil
}
func (h *Host) SetServerTarget(ctx context.Context, mode, endpoint, label, token string) (ServerChoice, error) {
	if !h.authorize(ctx, scopeMainOnly) {
		return ServerChoice{}, errForbidden
	}
	s := desktopServer.Load()
	if s == nil {
		return ServerChoice{}, errDaemonUnavailable
	}
	return s.setAuthenticatedTarget(ctx, mode, endpoint, label, token)
}
