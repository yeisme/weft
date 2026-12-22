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
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/transfer"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	maxClipboardImageBytes       = 64 << 20
	maxClipboardTextContentBytes = 16 << 10
)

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
	hexColorRe              = regexp.MustCompile(`^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$`)
	rgbColorRe              = regexp.MustCompile(`(?i)^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*[\d.]+%?)?\s*\)$`)
	oklchColorRe            = regexp.MustCompile(`(?i)^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?(?:\s*/\s*[\d.]+%?)?\s*\)$`)
	hslColorRe              = regexp.MustCompile(`(?i)^hsla?\(\s*([\d.]+)(?:deg)?\s*[,\s]\s*([\d.]+)%\s*[,\s]\s*([\d.]+)%(?:\s*[,/]\s*[\d.]+%?)?\s*\)$`)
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
	NativeDialogs    bool `json:"nativeDialogs"`
	ClipboardImage   bool `json:"clipboardImage"`
	DragOut          bool `json:"dragOut"`
	Reveal           bool `json:"reveal"`
	Capsule          bool `json:"capsule"`
	NativeCapture    bool `json:"nativeCapture"`
	ScreenEyedropper bool `json:"screenEyedropper"`
}

type ClipboardInspection struct {
	Kind       string `json:"kind"` // empty|files|image|color|url|code|text
	Preview    string `json:"preview,omitempty"`
	Content    string `json:"content,omitempty"`
	URL        string `json:"url,omitempty"`
	ColorHex   string `json:"color_hex,omitempty"`
	ColorRaw   string `json:"color_raw,omitempty"`
	Language   string `json:"language,omitempty"`
	FileCount  int    `json:"file_count,omitempty"`
	ByteLength int    `json:"byte_length,omitempty"`
}

type ImportOptions struct {
	Stage          string `json:"stage,omitempty"`
	Rights         string `json:"rights,omitempty"`
	Sensitivity    string `json:"sensitivity,omitempty"`
	CollectionID   string `json:"collection_id,omitempty"`
	CollectionIDJS string `json:"collectionId,omitempty"`
}

func (o ImportOptions) effectiveCollectionID() string {
	if s := strings.TrimSpace(o.CollectionID); s != "" {
		return s
	}
	return strings.TrimSpace(o.CollectionIDJS)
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

type recentAssetsDaemon interface {
	ListAssets(ctx context.Context, q client.ListAssetsOptions) (apitypes.ListAssetsResponse, error)
}

type clipboardBridge interface {
	ReadFiles() ([]string, error)
	ReadPNG() ([]byte, error)
	ReadText() (string, error)
	WriteText(text string) error
	WritePNG(data []byte) error
}

type mygoClipboard struct{}

func (mygoClipboard) ReadFiles() ([]string, error) { return mygo.Clipboard.ReadFiles() }
func (mygoClipboard) ReadPNG() ([]byte, error)     { return mygo.Clipboard.ReadFormat(transfer.PNG) }
func (mygoClipboard) ReadText() (string, error)    { return mygo.Clipboard.ReadText(), nil }
func (mygoClipboard) WriteText(text string) error {
	return mygo.Clipboard.Write(transfer.TextData(text))
}
func (mygoClipboard) WritePNG(data []byte) error {
	return mygo.Clipboard.Write(transfer.New(transfer.NewItem(transfer.Bytes(transfer.PNG, data))))
}

type Host struct {
	mu              sync.RWMutex
	dataDir         string
	authorizer      func(ctx context.Context, scope pageScope) bool
	daemon          daemonAPI
	openDialog      func(ctx context.Context, opts mygo.OpenDialogOptions) ([]string, error)
	clipboard       clipboardBridge
	capturer        screenCapturer
	revealFile      func(absPath string) error
	openExternal    func(rawURL string) error
	capsule         *capsuleController
	focusMain       func(route string) error
	onAssetCaptured func(asset apitypes.AssetDTO)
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
		capturer:     newNativeCapturer(),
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

func (h *Host) setOnAssetCaptured(fn func(asset apitypes.AssetDTO)) {
	h.mu.Lock()
	h.onAssetCaptured = fn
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

func (h *Host) currentCapturer() screenCapturer {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.capturer
}

func (h *Host) notifyAssetCaptured(asset apitypes.AssetDTO, sourceLabel string) {
	h.mu.RLock()
	capCtrl, cb := h.capsule, h.onAssetCaptured
	h.mu.RUnlock()
	if capCtrl != nil && asset.ID != "" {
		capCtrl.notifyCaptured(CapsuleCapturedEvent{AssetID: asset.ID, SourceLabel: sourceLabel})
	}
	if cb != nil && asset.ID != "" {
		go cb(asset)
	}
}

func (h *Host) Capabilities(ctx context.Context) (HostCaps, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return HostCaps{}, errForbidden
	}
	capImpl := h.currentCapturer()
	captureSupported := capImpl != nil && capImpl.Supported()
	return HostCaps{
		NativeDialogs:    true,
		ClipboardImage:   true,
		DragOut:          false,
		Reveal:           true,
		Capsule:          true,
		NativeCapture:    captureSupported,
		ScreenEyedropper: captureSupported,
	}, nil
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
	return h.pasteClipboardInternal(ctx)
}

func (h *Host) pasteClipboardInternal(ctx context.Context) (*apitypes.IngestAssetResponse, error) {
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
		var firstResp *apitypes.IngestAssetResponse
		for _, rawPath := range files {
			if resp, ingestErr := h.ingestOneLocalFile(ctx, d, rawPath, ImportOptions{}, "clipboard"); ingestErr == nil {
				h.notifyAssetCaptured(resp.Asset, "clipboard")
				if firstResp == nil {
					cp := resp
					firstResp = &cp
				}
			}
		}
		if firstResp != nil {
			return firstResp, nil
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
	h.notifyAssetCaptured(resp.Asset, "clipboard")
	return &resp, nil
}

func (h *Host) CaptureRegion(ctx context.Context, opts CaptureRegionOptions) (*CaptureRegionResult, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return nil, errForbidden
	}
	return h.captureRegionInternal(ctx, opts)
}

func (h *Host) captureRegionInternal(ctx context.Context, opts CaptureRegionOptions) (*CaptureRegionResult, error) {
	d := h.currentDaemon()
	if d == nil {
		return nil, errDaemonUnavailable
	}
	capImpl := h.currentCapturer()
	if capImpl == nil {
		return &CaptureRegionResult{Unsupported: true}, nil
	}
	pngBytes, err := capImpl.CaptureRegionPNG(ctx)
	if err != nil {
		if errors.Is(err, errCaptureCancelled) {
			return &CaptureRegionResult{Cancelled: true}, nil
		}
		if errors.Is(err, errCaptureUnsupported) {
			return &CaptureRegionResult{Unsupported: true}, nil
		}
		return nil, fmt.Errorf("capture_region_failed")
	}
	filename := fmt.Sprintf("screenshot-%s.png", time.Now().UTC().Format("20060102-150405"))
	resp, err := d.IngestAsset(ctx, bytes.NewReader(pngBytes), filename, client.IngestAssetOptions{
		Title:        strings.TrimSpace(opts.Title),
		Stage:        strings.TrimSpace(opts.Stage),
		SourceLabel:  "screenshot",
		CollectionID: opts.effectiveCollectionID(),
		Tags:         opts.Tags,
	})
	if err != nil {
		return nil, fmt.Errorf("ingest_failed")
	}
	h.notifyAssetCaptured(resp.Asset, "screenshot")
	return &CaptureRegionResult{Cancelled: false, Asset: &resp}, nil
}

func (h *Host) StartScreenEyedropper(ctx context.Context) (*ScreenFreezeResult, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return nil, errForbidden
	}
	return h.startScreenEyedropperInternal(ctx)
}

func (h *Host) startScreenEyedropperInternal(ctx context.Context) (*ScreenFreezeResult, error) {
	capImpl := h.currentCapturer()
	if capImpl == nil {
		return &ScreenFreezeResult{Unsupported: true}, nil
	}
	pngBytes, err := capImpl.CaptureFullscreenPNG(ctx)
	if err != nil {
		if errors.Is(err, errCaptureCancelled) {
			return &ScreenFreezeResult{Cancelled: true}, nil
		}
		if errors.Is(err, errCaptureUnsupported) {
			return &ScreenFreezeResult{Unsupported: true}, nil
		}
		return nil, fmt.Errorf("screen_eyedropper_failed")
	}
	frame, err := encodeScreenFreezeFrame(pngBytes)
	if err != nil {
		return nil, fmt.Errorf("screen_eyedropper_failed")
	}
	h.mu.RLock()
	capCtrl := h.capsule
	h.mu.RUnlock()
	if capCtrl != nil {
		frame.OverlayOpened = capCtrl.presentLoupe(frame)
	}
	return &frame, nil
}

func (h *Host) InspectClipboard(ctx context.Context) (ClipboardInspection, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return ClipboardInspection{}, errForbidden
	}
	h.mu.RLock()
	cb := h.clipboard
	h.mu.RUnlock()
	if cb == nil {
		return ClipboardInspection{Kind: "empty"}, nil
	}
	if files, err := cb.ReadFiles(); err == nil && len(files) > 0 {
		var names []string
		for _, rawPath := range files {
			resolved, evalErr := filepath.EvalSymlinks(strings.TrimSpace(rawPath))
			if evalErr != nil || isSensitivePath(resolved) || !isAllowedMediaExtension(resolved) {
				continue
			}
			names = append(names, filepath.Base(resolved))
		}
		if len(names) > 0 {
			preview := names[0]
			if len(names) > 1 {
				preview = fmt.Sprintf("%s +%d more", names[0], len(names)-1)
			}
			return ClipboardInspection{
				Kind:      "files",
				FileCount: len(names),
				Preview:   truncateRunes(preview, 100),
			}, nil
		}
	}
	if pngBytes, err := cb.ReadPNG(); err == nil && len(pngBytes) > 0 {
		kb := max(1, len(pngBytes)/1024)
		return ClipboardInspection{
			Kind:       "image",
			ByteLength: len(pngBytes),
			Preview:    fmt.Sprintf("PNG image (%d KB)", kb),
		}, nil
	}
	if text, err := cb.ReadText(); err == nil {
		return classifyClipboardText(text), nil
	}
	return ClipboardInspection{Kind: "empty"}, nil
}

func (h *Host) SetCapsuleMode(ctx context.Context, mode string) (CapsuleStateEvent, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return CapsuleStateEvent{}, errForbidden
	}
	norm, err := normalizeCapsuleMode(mode)
	if err != nil {
		return CapsuleStateEvent{}, err
	}
	h.mu.RLock()
	capCtrl := h.capsule
	h.mu.RUnlock()
	if capCtrl == nil {
		if norm == capsuleModeCloseLoupe {
			return CapsuleStateEvent{Mode: capsuleModeSearch}, nil
		}
		return CapsuleStateEvent{Mode: norm}, nil
	}
	return capCtrl.setMode(norm)
}

func (h *Host) SetCapsulePinned(ctx context.Context, pinned bool) (bool, error) {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return false, errForbidden
	}
	h.mu.RLock()
	capCtrl := h.capsule
	h.mu.RUnlock()
	if capCtrl == nil {
		return pinned, nil
	}
	return capCtrl.setPinned(pinned), nil
}

func (h *Host) CopyText(ctx context.Context, text string) error {
	if !h.authorize(ctx, scopeMainOrCapsule) {
		return errForbidden
	}
	return h.copyTextInternal(text)
}

func (h *Host) copyTextInternal(text string) error {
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
	h.mu.RLock()
	dataDir, revealFn := h.dataDir, h.revealFile
	h.mu.RUnlock()
	if dataDir == "" || revealFn == nil {
		return errNotFound
	}
	sha := strings.ToLower(strings.TrimSpace(asset.BlobSHA256))
	if sha256HexRe.MatchString(sha) {
		objectsRoot := filepath.Join(dataDir, "vault", "objects", "sha256")
		if realRoot, err := filepath.EvalSymlinks(objectsRoot); err == nil {
			if realCandidate, err := filepath.EvalSymlinks(filepath.Join(objectsRoot, sha[:2], sha[2:4], sha)); err == nil {
				rel, err := filepath.Rel(realRoot, realCandidate)
				if err != nil || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
					return errPathDenied
				}
				if err := revealFn(realCandidate); err != nil {
					return fmt.Errorf("reveal_failed")
				}
				return nil
			}
		}
	}
	// Graceful fallback: for metadata-only or missing-blob assets, reveal the local vault folder
	// instead of surfacing an opaque error.
	vaultDir := filepath.Join(dataDir, "vault")
	realDataDir, err := filepath.EvalSymlinks(dataDir)
	if err != nil {
		return errNotFound
	}
	realVault, err := filepath.EvalSymlinks(vaultDir)
	if err != nil {
		realVault = realDataDir
	}
	rel, err := filepath.Rel(realDataDir, realVault)
	if err != nil || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return errPathDenied
	}
	if err := revealFn(realVault); err != nil {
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
	return h.focusMainInternal(clean)
}

func (h *Host) focusMainInternal(route string) error {
	h.mu.RLock()
	focusFn := h.focusMain
	h.mu.RUnlock()
	if focusFn == nil {
		return nil
	}
	return focusFn(route)
}

func (h *Host) listRecentTrayItems(ctx context.Context, limit int) []TrayRecentItem {
	lister, ok := h.currentDaemon().(recentAssetsDaemon)
	if !ok || lister == nil {
		return nil
	}
	if limit <= 0 || limit > maxTrayRecentCaptures {
		limit = maxTrayRecentCaptures
	}
	listCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	resp, err := lister.ListAssets(listCtx, client.ListAssetsOptions{Limit: limit})
	if err != nil {
		return nil
	}
	out := make([]TrayRecentItem, 0, min(len(resp.Items), limit))
	for _, item := range resp.Items {
		if len(out) >= limit {
			break
		}
		if strings.TrimSpace(item.ID) == "" {
			continue
		}
		out = append(out, TrayRecentItem{ID: item.ID, Title: item.Title})
	}
	return out
}

func (h *Host) handleFileDrop(ctx context.Context, paths []string) {
	if d := h.currentDaemon(); d != nil && len(paths) > 0 {
		if ref, err := h.ingestLocalFiles(ctx, d, paths, ImportOptions{}, "drop"); err == nil && ref != nil && len(ref.AssetIDs) > 0 {
			h.notifyAssetCaptured(apitypes.AssetDTO{ID: ref.AssetIDs[len(ref.AssetIDs)-1]}, "drop")
		}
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
		Stage: opts.Stage, Rights: opts.Rights, Sensitivity: opts.Sensitivity, SourceLabel: sourceLabel, CollectionID: opts.effectiveCollectionID(),
	})
}

func classifyClipboardText(raw string) ClipboardInspection {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ClipboardInspection{Kind: "empty"}
	}
	byteLen := len(trimmed)

	// 1. Color literal (HEX / RGB / OKLCH / HSL)
	if len(trimmed) <= 64 && !strings.ContainsAny(trimmed, "\r\n") {
		if hexVal, ok := parseColorToHex(trimmed); ok {
			return ClipboardInspection{
				Kind:       "color",
				ColorHex:   hexVal,
				ColorRaw:   trimmed,
				Preview:    trimmed,
				ByteLength: byteLen,
			}
		}
	}

	// 2. Single-line HTTP(S) URL
	if len(trimmed) <= 2048 && !strings.ContainsAny(trimmed, " \t\r\n") {
		if u, err := url.Parse(trimmed); err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Hostname() != "" && u.User == nil && u.Opaque == "" {
			hostPreview := u.Hostname()
			if u.Path != "" && u.Path != "/" {
				hostPreview += u.Path
			}
			return ClipboardInspection{
				Kind:       "url",
				URL:        u.String(),
				Preview:    truncateRunes(hostPreview, 96),
				ByteLength: byteLen,
			}
		}
	}

	// 3. Code snippet detection
	if lang, isCode := detectCodeLanguage(trimmed); isCode {
		firstLine := firstNonEmptyLine(trimmed)
		return ClipboardInspection{
			Kind:       "code",
			Language:   lang,
			Preview:    truncateRunes(firstLine, 100),
			Content:    truncateUTF8Bytes(trimmed, maxClipboardTextContentBytes),
			ByteLength: byteLen,
		}
	}

	// 4. Plain text
	collapsed := strings.Join(strings.Fields(trimmed), " ")
	return ClipboardInspection{
		Kind:       "text",
		Preview:    truncateRunes(collapsed, 120),
		Content:    truncateUTF8Bytes(trimmed, maxClipboardTextContentBytes),
		ByteLength: byteLen,
	}
}

func truncateUTF8Bytes(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	n := maxBytes
	for n > 0 && (s[n]&0xc0) == 0x80 {
		n--
	}
	return s[:n]
}

func parseColorToHex(s string) (string, bool) {
	if m := hexColorRe.FindStringSubmatch(s); m != nil {
		digits := strings.ToLower(m[1])
		switch len(digits) {
		case 3, 4:
			return fmt.Sprintf("#%c%c%c%c%c%c", digits[0], digits[0], digits[1], digits[1], digits[2], digits[2]), true
		case 6, 8:
			return "#" + digits[:6], true
		}
	}
	if m := rgbColorRe.FindStringSubmatch(s); m != nil {
		r, errR := strconv.Atoi(m[1])
		g, errG := strconv.Atoi(m[2])
		b, errB := strconv.Atoi(m[3])
		if errR == nil && errG == nil && errB == nil && r <= 255 && g <= 255 && b <= 255 {
			return fmt.Sprintf("#%02x%02x%02x", r, g, b), true
		}
	}
	if m := oklchColorRe.FindStringSubmatch(s); m != nil {
		l, errL := strconv.ParseFloat(m[1], 64)
		c, errC := strconv.ParseFloat(m[3], 64)
		h, errH := strconv.ParseFloat(m[4], 64)
		if errL == nil && errC == nil && errH == nil {
			if m[2] == "%" {
				l /= 100.0
			}
			r, g, b := oklchToSRGB(l, c, h)
			return fmt.Sprintf("#%02x%02x%02x", r, g, b), true
		}
	}
	if m := hslColorRe.FindStringSubmatch(s); m != nil {
		h, errH := strconv.ParseFloat(m[1], 64)
		sat, errS := strconv.ParseFloat(m[2], 64)
		lig, errL := strconv.ParseFloat(m[3], 64)
		if errH == nil && errS == nil && errL == nil && sat <= 100 && lig <= 100 {
			r, g, b := hslToSRGB(h, sat/100.0, lig/100.0)
			return fmt.Sprintf("#%02x%02x%02x", r, g, b), true
		}
	}
	return "", false
}

func oklchToSRGB(L, C, H float64) (uint8, uint8, uint8) {
	rad := H * math.Pi / 180.0
	a := C * math.Cos(rad)
	b := C * math.Sin(rad)
	l_ := L + 0.3963377774*a + 0.2158037573*b
	m_ := L - 0.1055613458*a - 0.0638541728*b
	s_ := L - 0.0894841775*a - 1.2914855480*b
	l3, m3, s3 := l_*l_*l_, m_*m_*m_, s_*s_*s_
	lr := +4.0767416621*l3 - 3.3077115913*m3 + 0.2309699292*s3
	lg := -1.2684380046*l3 + 2.6097574011*m3 - 0.3413193965*s3
	lb := -0.0041960863*l3 - 0.7034186147*m3 + 1.7076147010*s3
	return linearToSRGBByte(lr), linearToSRGBByte(lg), linearToSRGBByte(lb)
}

func linearToSRGBByte(v float64) uint8 {
	if v <= 0 {
		return 0
	}
	if v >= 1 {
		return 255
	}
	var out float64
	if v <= 0.0031308 {
		out = 12.92 * v
	} else {
		out = 1.055*math.Pow(v, 1.0/2.4) - 0.055
	}
	return uint8(math.Round(min(max(out, 0), 1) * 255))
}

func hslToSRGB(h, s, l float64) (uint8, uint8, uint8) {
	h = math.Mod(math.Mod(h, 360)+360, 360)
	c := (1 - math.Abs(2*l-1)) * s
	x := c * (1 - math.Abs(math.Mod(h/60.0, 2)-1))
	m := l - c/2
	var r1, g1, b1 float64
	switch {
	case h < 60:
		r1, g1, b1 = c, x, 0
	case h < 120:
		r1, g1, b1 = x, c, 0
	case h < 180:
		r1, g1, b1 = 0, c, x
	case h < 240:
		r1, g1, b1 = 0, x, c
	case h < 300:
		r1, g1, b1 = x, 0, c
	default:
		r1, g1, b1 = c, 0, x
	}
	return uint8(math.Round((r1 + m) * 255)), uint8(math.Round((g1 + m) * 255)), uint8(math.Round((b1 + m) * 255))
}

func detectCodeLanguage(s string) (string, bool) {
	if strings.HasPrefix(s, "```") {
		first := strings.TrimPrefix(firstNonEmptyLine(s), "```")
		lang := strings.TrimSpace(first)
		if lang == "" {
			lang = "code"
		}
		return lang, true
	}
	if (strings.HasPrefix(s, "{") && strings.HasSuffix(s, "}")) || (strings.HasPrefix(s, "[") && strings.HasSuffix(s, "]")) {
		if json.Valid([]byte(s)) && (strings.Contains(s, ":") || strings.Contains(s, "\n")) {
			return "json", true
		}
	}
	multiline := strings.Contains(s, "\n")
	checks := []struct {
		lang   string
		tokens []string
	}{
		{"go", []string{"package ", "func ", ":= ", "go func("}},
		{"typescript", []string{"interface ", "export function ", "export const ", "import type ", "=> {"}},
		{"javascript", []string{"const ", "function ", "import ", "export default "}},
		{"python", []string{"def ", "from ", "if __name__ =="}},
		{"sql", []string{"SELECT ", "INSERT INTO ", "CREATE TABLE "}},
		{"html", []string{"<!doctype", "<div", "<section", "<svg"}},
		{"css", []string{"@media ", "backdrop-filter:", "display: flex", "grid-template"}},
	}
	for _, c := range checks {
		hits := 0
		for _, tok := range c.tokens {
			if strings.Contains(s, tok) {
				hits++
			}
		}
		if hits >= 2 || (hits >= 1 && (multiline || strings.ContainsAny(s, "{};()"))) {
			return c.lang, true
		}
	}
	if multiline && strings.ContainsAny(s, "{};") && strings.Contains(s, "  ") {
		return "code", true
	}
	return "", false
}

func firstNonEmptyLine(s string) string {
	for _, line := range strings.Split(s, "\n") {
		if t := strings.TrimSpace(line); t != "" {
			return t
		}
	}
	return strings.TrimSpace(s)
}

func truncateRunes(s string, maxLen int) string {
	runes := []rune(s)
	if len(runes) <= maxLen {
		return s
	}
	if maxLen <= 1 {
		return string(runes[:maxLen])
	}
	return string(runes[:maxLen-1]) + "…"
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
