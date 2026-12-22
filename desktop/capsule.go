package main

import (
	"context"
	"fmt"
	"log"
	"strings"
	"sync"

	"github.com/egoist/mygo"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	capsuleCompactWidth    = 360
	capsuleCompactHeight   = 64
	capsuleDropShelfHeight = 360
	capsuleExpandedHeight  = 420

	capsuleModeSearch     = "search"
	capsuleModeDrop       = "drop"
	capsuleModeRecent     = "recent"
	capsuleModeCloseLoupe = "close-loupe"

	defaultCapsuleHotkey       = "CmdOrCtrl+Shift+W"
	capsuleHotkeyEnvVar        = "WEFT_CAPSULE_HOTKEY"
	defaultCaptureRegionHotkey = "CmdOrCtrl+Shift+4"
	captureRegionHotkeyEnvVar  = "WEFT_CAPTURE_REGION_HOTKEY"
	defaultEyedropperHotkey    = "CmdOrCtrl+Shift+C"
	eyedropperHotkeyEnvVar     = "WEFT_EYEDROPPER_HOTKEY"
)

var EventCapsuleState = mygo.NewEvent[CapsuleStateEvent]("capsule.state")

type CapsuleStateEvent struct {
	Mode    string `json:"mode"`
	Pinned  bool   `json:"pinned"`
	Visible bool   `json:"visible"`
}

func capsuleStartURL(devOrigin string) string {
	if origin := strings.TrimRight(strings.TrimSpace(devOrigin), "/"); origin != "" {
		return origin + capsulePath
	}
	return appOrigin + capsulePath
}

func loupeStartURL(devOrigin string) string {
	return capsuleStartURL(devOrigin) + "?mode=loupe"
}

func capsuleWindowOptions(devOrigin string, dev bool) mygo.WindowOptions {
	devTools := mygo.DevToolsDisabled
	if dev {
		devTools = mygo.DevToolsEnabled
	}
	return mygo.WindowOptions{
		Title: "Weft Capsule", URL: capsuleStartURL(devOrigin), Width: capsuleCompactWidth, Height: capsuleCompactHeight,
		UseContentSize: true, MinWidth: capsuleCompactWidth, MinHeight: capsuleCompactHeight, MaxWidth: capsuleCompactWidth,
		MaxHeight: capsuleExpandedHeight, Hidden: true, Frameless: true, AlwaysOnTop: true, SkipTaskbar: true,
		DisableResize: true, DisableMaximize: true, DisableFullScreen: true, Panel: true, Page: mygo.PageOptions{DevTools: devTools},
	}
}

func loupeWindowOptions(devOrigin string, dev bool) mygo.WindowOptions {
	devTools := mygo.DevToolsDisabled
	if dev {
		devTools = mygo.DevToolsEnabled
	}
	return mygo.WindowOptions{
		Title: "Weft Screen Loupe", URL: loupeStartURL(devOrigin), Width: 1280, Height: 800,
		Hidden: true, Frameless: true, AlwaysOnTop: true, SkipTaskbar: true, Transparent: true,
		DisableResize: true, DisableMaximize: true, DisableFullScreen: true, Panel: true,
		Page: mygo.PageOptions{DevTools: devTools},
	}
}

func sanitizeMainRoute(route string) (string, error) {
	r := strings.TrimSpace(route)
	if r == "" {
		return "/", nil
	}
	if !strings.HasPrefix(r, "/") || strings.HasPrefix(r, "//") || strings.ContainsAny(r, "\\\r\n\x00") {
		return "", fmt.Errorf("invalid_route")
	}
	return r, nil
}

func normalizeCapsuleMode(raw string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case capsuleModeSearch:
		return capsuleModeSearch, nil
	case capsuleModeDrop:
		return capsuleModeDrop, nil
	case capsuleModeRecent:
		return capsuleModeRecent, nil
	case capsuleModeCloseLoupe:
		return capsuleModeCloseLoupe, nil
	default:
		return "", errInvalidArgument
	}
}

type capsuleController struct {
	mu                sync.Mutex
	visible, expanded bool
	mode              string
	pinned            bool
	show, hide        func()
	resize            func(w, h int)
	emitState         func(CapsuleStateEvent)
	emitCaptured      func(CapsuleCapturedEvent)
	emitDeepLink      func(DeepLinkCapturePayload)
	showLoupe         func(ScreenFreezeResult) bool
	hideLoupe         func()
	pendingFrame      *ScreenFreezeResult
}

func newCapsuleController(win *mygo.Window) *capsuleController {
	c := &capsuleController{mode: capsuleModeSearch}
	if win != nil {
		c.show, c.hide, c.resize = win.ShowInactive, win.Hide, win.SetSize
		c.emitState = func(st CapsuleStateEvent) {
			_ = EventCapsuleState.Emit(win, st)
		}
		c.emitCaptured = func(evt CapsuleCapturedEvent) {
			_ = EventCapsuleCaptured.Emit(win, evt)
		}
		c.emitDeepLink = func(payload DeepLinkCapturePayload) {
			_ = EventCapsuleDeepLinkCapture.Emit(win, payload)
		}
	}
	return c
}

func (c *capsuleController) attachLoupeWindow(loupeWin *mygo.Window) {
	if loupeWin == nil {
		return
	}
	c.mu.Lock()
	c.showLoupe = func(frame ScreenFreezeResult) bool {
		c.mu.Lock()
		cp := frame
		c.pendingFrame = &cp
		c.mu.Unlock()

		display := mygo.Screen.DisplayNearestPoint(mygo.Screen.CursorScreenPoint())
		if display.Bounds.Width <= 0 || display.Bounds.Height <= 0 {
			display = mygo.Screen.PrimaryDisplay()
		}
		if display.Bounds.Width > 0 && display.Bounds.Height > 0 {
			loupeWin.SetBounds(display.Bounds)
		}
		_ = EventLoupeReady.Emit(loupeWin, frame)
		loupeWin.Show()
		loupeWin.Focus()
		return true
	}
	c.hideLoupe = func() {
		c.mu.Lock()
		c.pendingFrame = nil
		c.mu.Unlock()
		loupeWin.Hide()
	}
	c.mu.Unlock()

	if page := loupeWin.Page(); page != nil {
		page.OnDidFinishLoad(func() {
			c.mu.Lock()
			pf := c.pendingFrame
			c.mu.Unlock()
			if pf != nil {
				_ = EventLoupeReady.Emit(loupeWin, *pf)
			}
		})
	}
}

func (c *capsuleController) currentStateLocked() CapsuleStateEvent {
	mode := c.mode
	if mode == "" {
		mode = capsuleModeSearch
	}
	return CapsuleStateEvent{
		Mode:    mode,
		Pinned:  c.pinned,
		Visible: c.visible,
	}
}

func (c *capsuleController) heightForModeLocked() int {
	switch c.mode {
	case capsuleModeDrop:
		return capsuleDropShelfHeight
	case capsuleModeRecent:
		return capsuleExpandedHeight
	default:
		if c.expanded {
			return capsuleExpandedHeight
		}
		return capsuleCompactHeight
	}
}

func (c *capsuleController) toggle() bool {
	c.mu.Lock()
	c.visible = !c.visible
	visible, showFn, hideFn, emitFn := c.visible, c.show, c.hide, c.emitState
	st := c.currentStateLocked()
	c.mu.Unlock()
	if visible && showFn != nil {
		showFn()
	} else if !visible && hideFn != nil {
		hideFn()
	}
	if emitFn != nil {
		emitFn(st)
	}
	return visible
}

func (c *capsuleController) toggleDropShelf() bool {
	c.mu.Lock()
	if c.visible && c.mode == capsuleModeDrop {
		c.visible = false
		hideFn, emitFn := c.hide, c.emitState
		st := c.currentStateLocked()
		c.mu.Unlock()
		if hideFn != nil {
			hideFn()
		}
		if emitFn != nil {
			emitFn(st)
		}
		return false
	}
	c.mode = capsuleModeDrop
	c.expanded = true
	c.visible = true
	showFn, resizeFn, emitFn := c.show, c.resize, c.emitState
	h := c.heightForModeLocked()
	st := c.currentStateLocked()
	c.mu.Unlock()
	if resizeFn != nil {
		resizeFn(capsuleCompactWidth, h)
	}
	if showFn != nil {
		showFn()
	}
	if emitFn != nil {
		emitFn(st)
	}
	return true
}

func (c *capsuleController) setMode(raw string) (CapsuleStateEvent, error) {
	mode, err := normalizeCapsuleMode(raw)
	if err != nil {
		return CapsuleStateEvent{}, err
	}
	if mode == capsuleModeCloseLoupe {
		c.mu.Lock()
		hideLoupeFn := c.hideLoupe
		st := c.currentStateLocked()
		c.mu.Unlock()
		if hideLoupeFn != nil {
			hideLoupeFn()
		}
		return st, nil
	}

	c.mu.Lock()
	c.mode = mode
	if mode == capsuleModeDrop || mode == capsuleModeRecent {
		c.expanded = true
	}
	h := c.heightForModeLocked()
	resizeFn, emitFn := c.resize, c.emitState
	st := c.currentStateLocked()
	c.mu.Unlock()
	if resizeFn != nil {
		resizeFn(capsuleCompactWidth, h)
	}
	if emitFn != nil {
		emitFn(st)
	}
	return st, nil
}

func (c *capsuleController) setPinned(pinned bool) bool {
	c.mu.Lock()
	c.pinned = pinned
	emitFn := c.emitState
	st := c.currentStateLocked()
	c.mu.Unlock()
	if emitFn != nil {
		emitFn(st)
	}
	return pinned
}

// handleBlur hides the Capsule when it loses focus UNLESS Corner Pin is active.
func (c *capsuleController) handleBlur() bool {
	c.mu.Lock()
	if c.pinned || !c.visible {
		c.mu.Unlock()
		return false
	}
	c.visible = false
	hideFn, emitFn := c.hide, c.emitState
	st := c.currentStateLocked()
	c.mu.Unlock()
	if hideFn != nil {
		hideFn()
	}
	if emitFn != nil {
		emitFn(st)
	}
	return true
}

func (c *capsuleController) setExpanded(expanded bool) {
	c.mu.Lock()
	c.expanded = expanded
	h := c.heightForModeLocked()
	resizeFn := c.resize
	c.mu.Unlock()
	if resizeFn == nil {
		return
	}
	resizeFn(capsuleCompactWidth, h)
}

func (c *capsuleController) presentLoupe(frame ScreenFreezeResult) bool {
	c.mu.Lock()
	fn := c.showLoupe
	c.mu.Unlock()
	if fn == nil {
		return false
	}
	return fn(frame)
}

func (c *capsuleController) dismissLoupe() {
	c.mu.Lock()
	fn := c.hideLoupe
	c.mu.Unlock()
	if fn != nil {
		fn()
	}
}

func (c *capsuleController) notifyCaptured(evt CapsuleCapturedEvent) {
	c.mu.Lock()
	fn := c.emitCaptured
	c.mu.Unlock()
	if fn != nil {
		fn(evt)
	}
}

func (c *capsuleController) presentDeepLinkCapture(payload DeepLinkCapturePayload) {
	c.mu.Lock()
	c.mode = capsuleModeSearch
	c.expanded = true
	c.visible = true
	showFn, resizeFn, emitStateFn, emitDLFn := c.show, c.resize, c.emitState, c.emitDeepLink
	h := c.heightForModeLocked()
	st := c.currentStateLocked()
	c.mu.Unlock()
	if resizeFn != nil {
		resizeFn(capsuleCompactWidth, h)
	}
	if showFn != nil {
		showFn()
	}
	if emitStateFn != nil {
		emitStateFn(st)
	}
	if emitDLFn != nil {
		emitDLFn(payload)
	}
}

func (c *capsuleController) isPinned() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.pinned
}

func (c *capsuleController) isVisible() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.visible
}

func (c *capsuleController) currentMode() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.mode == "" {
		return capsuleModeSearch
	}
	return c.mode
}

// shouldAutoIngestWindowDrop returns false while Drop Shelf mode is active so
// Finder drops are staged in CapsuleDropShelf with user-selected folder/tags
// instead of immediately auto-ingesting unfiled.
func (c *capsuleController) shouldAutoIngestWindowDrop() bool {
	return c.currentMode() != capsuleModeDrop
}

func wireCompanionDesktop(cfg desktopConfig, mainWin *mygo.Window, host *Host, deepLinks *deepLinkDispatcher, getenv func(string) string) {
	capsuleWin := mygo.NewWindow(capsuleWindowOptions(cfg.devOrigin, cfg.dev))
	wireWindowGuards(capsuleWin, cfg.devOrigin)
	capCtrl := newCapsuleController(capsuleWin)
	capsuleWin.OnBlur(func() { capCtrl.handleBlur() })
	capsuleWin.OnFileDrop(func(e *mygo.FileDropEvent) {
		if e == nil || len(e.Paths) == 0 || !capCtrl.shouldAutoIngestWindowDrop() {
			return
		}
		dropped := append([]string(nil), e.Paths...)
		go host.handleFileDrop(context.Background(), dropped)
	})

	loupeWin := mygo.NewWindow(loupeWindowOptions(cfg.devOrigin, cfg.dev))
	wireWindowGuards(loupeWin, cfg.devOrigin)
	capCtrl.attachLoupeWindow(loupeWin)
	host.setWindows(mainWin, capCtrl)

	triggerRegion := func() {
		go func() {
			if _, err := host.captureRegionInternal(context.Background(), CaptureRegionOptions{}); err != nil {
				log.Printf("region screenshot failed: %v", err)
			}
		}()
	}
	triggerEyedropper := func() {
		go func() {
			if _, err := host.startScreenEyedropperInternal(context.Background()); err != nil {
				log.Printf("screen eyedropper failed: %v", err)
			}
		}()
	}

	registerGlobalShortcut(resolveCapsuleHotkey(getenv), func() { capCtrl.toggle() }, mygo.GlobalShortcut.Register)
	if key := resolveCaptureRegionHotkey(getenv); key != "" {
		registerGlobalShortcut(key, triggerRegion, mygo.GlobalShortcut.Register)
	}
	if key := resolveEyedropperHotkey(getenv); key != "" {
		registerGlobalShortcut(key, triggerEyedropper, mygo.GlobalShortcut.Register)
	}

	tray, trayErr := newWeftTray(TrayActions{
		OpenStudio:       func() { mainWin.Show(); mainWin.Focus() },
		Navigate:         func(path string) { _ = host.focusMainInternal(path) },
		ToggleCapsule:    func() { capCtrl.toggle() },
		ToggleDropShelf:  func() { capCtrl.toggleDropShelf() },
		CaptureRegion:    triggerRegion,
		ScreenEyedropper: triggerEyedropper,
		PasteClipboard: func() {
			go func() {
				if _, err := host.pasteClipboardInternal(context.Background()); err != nil {
					log.Printf("tray paste clipboard failed: %v", err)
				}
			}()
		},
		CopyAssetRef: func(assetID string) {
			if safeAssetIDRe.MatchString(assetID) {
				_ = host.copyTextInternal("weft://asset/" + assetID)
			}
		},
		Quit: func() { mygo.App.Quit() },
	})
	if trayErr != nil {
		log.Printf("system tray unavailable: %v", trayErr)
	} else {
		refreshTray := func() {
			tray.updateRecentCaptures(host.listRecentTrayItems(context.Background(), maxTrayRecentCaptures))
		}
		host.setOnAssetCaptured(func(apitypes.AssetDTO) { refreshTray() })
		go refreshTray()
	}

	if deepLinks != nil {
		deepLinks.SetHandler(func(act DeepLinkAction) {
			switch act.Action {
			case DeepLinkOpen, DeepLinkSearch, DeepLinkPair:
				if act.StudioRoute != "" {
					_ = host.focusMainInternal(act.StudioRoute)
				}
			case DeepLinkCapture:
				if act.Capture != nil {
					capCtrl.presentDeepLinkCapture(*act.Capture)
				}
			}
		})
	}
}
