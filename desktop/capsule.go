package main

import (
	"fmt"
	"strings"
	"sync"

	"github.com/egoist/mygo"
)

const (
	capsuleCompactWidth   = 360
	capsuleCompactHeight  = 64
	capsuleExpandedHeight = 420
	defaultCapsuleHotkey  = "CmdOrCtrl+Shift+W"
	capsuleHotkeyEnvVar   = "WEFT_CAPSULE_HOTKEY"
)

func capsuleStartURL(devOrigin string) string {
	if origin := strings.TrimRight(strings.TrimSpace(devOrigin), "/"); origin != "" {
		return origin + capsulePath
	}
	return appOrigin + capsulePath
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

type capsuleController struct {
	mu                sync.Mutex
	visible, expanded bool
	show, hide        func()
	resize            func(w, h int)
}

func newCapsuleController(win *mygo.Window) *capsuleController {
	c := &capsuleController{}
	if win != nil {
		c.show, c.hide, c.resize = win.ShowInactive, win.Hide, win.SetSize
	}
	return c
}

func (c *capsuleController) toggle() bool {
	c.mu.Lock()
	c.visible = !c.visible
	visible, showFn, hideFn := c.visible, c.show, c.hide
	c.mu.Unlock()
	if visible && showFn != nil {
		showFn()
	} else if !visible && hideFn != nil {
		hideFn()
	}
	return visible
}

func (c *capsuleController) setExpanded(expanded bool) {
	c.mu.Lock()
	c.expanded = expanded
	resizeFn := c.resize
	c.mu.Unlock()
	if resizeFn == nil {
		return
	}
	if expanded {
		resizeFn(capsuleCompactWidth, capsuleExpandedHeight)
		return
	}
	resizeFn(capsuleCompactWidth, capsuleCompactHeight)
}
