package main

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"strings"
	"sync"

	"github.com/egoist/mygo"
)

const maxTrayRecentCaptures = 3

type TrayStatus struct {
	Validating, IngestDone, IngestTotal, Conflicts int
	Paused                                         bool
}

type TrayRecentItem struct {
	ID    string
	Title string
}

type TrayActions struct {
	OpenStudio       func()
	Navigate         func(path string)
	ToggleCapsule    func()
	ToggleDropShelf  func()
	CaptureRegion    func()
	ScreenEyedropper func()
	PasteClipboard   func()
	CopyAssetRef     func(assetID string)
	TogglePauseJobs  func(paused bool)
	Quit             func()
}

func formatTrayTooltip(st TrayStatus) string {
	var parts []string
	if st.Validating > 0 {
		parts = append(parts, fmt.Sprintf("校验中 %d", st.Validating))
	}
	if st.IngestTotal > 0 {
		done := min(max(st.IngestDone, 0), st.IngestTotal)
		parts = append(parts, fmt.Sprintf("入库 %d/%d", done, st.IngestTotal))
	}
	if st.Conflicts > 0 {
		parts = append(parts, fmt.Sprintf("冲突 %d", st.Conflicts))
	}
	if st.Paused {
		parts = append(parts, "已暂停")
	}
	if len(parts) == 0 {
		return "Weft · Idle"
	}
	return "Weft · " + strings.Join(parts, " · ")
}

func sanitizeTrayRecentLabel(item TrayRecentItem) string {
	raw := strings.TrimSpace(item.Title)
	if raw == "" {
		raw = strings.TrimSpace(item.ID)
	}
	raw = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return ' '
		}
		return r
	}, raw)
	raw = strings.Join(strings.Fields(raw), " ")
	runes := []rune(raw)
	if len(runes) > 36 {
		return string(runes[:35]) + "…"
	}
	if raw == "" {
		return "Untitled Asset"
	}
	return raw
}

func buildTrayRecentSubmenu(recent []TrayRecentItem, copyRef func(assetID string)) []*mygo.MenuItem {
	limit := min(len(recent), maxTrayRecentCaptures)
	if limit == 0 {
		return []*mygo.MenuItem{
			{ID: "recent-empty", Label: "No recent captures", Disabled: true},
		}
	}
	items := make([]*mygo.MenuItem, 0, limit)
	for i := 0; i < limit; i++ {
		rec := recent[i]
		id := strings.TrimSpace(rec.ID)
		if id == "" {
			continue
		}
		items = append(items, &mygo.MenuItem{
			ID:      "recent-" + id,
			Label:   sanitizeTrayRecentLabel(rec),
			ToolTip: "Copy weft://asset/" + id,
			Click: func(*mygo.MenuItem, *mygo.Window) {
				if copyRef != nil {
					copyRef(id)
				}
			},
		})
	}
	if len(items) == 0 {
		return []*mygo.MenuItem{
			{ID: "recent-empty", Label: "No recent captures", Disabled: true},
		}
	}
	return items
}

func buildTrayMenu(actions TrayActions, recent []TrayRecentItem, paused bool, onTogglePause func(*mygo.MenuItem, *mygo.Window)) *mygo.Menu {
	call := func(fn func()) func(*mygo.MenuItem, *mygo.Window) {
		return func(*mygo.MenuItem, *mygo.Window) {
			if fn != nil {
				fn()
			}
		}
	}
	return mygo.NewMenu([]*mygo.MenuItem{
		{ID: "open-studio", Label: "Open Studio", Click: call(actions.OpenStudio)},
		mygo.Separator(),
		{ID: "capture-region", Label: "Capture Region", Click: call(actions.CaptureRegion)},
		{ID: "screen-eyedropper", Label: "Screen Eyedropper", Click: call(actions.ScreenEyedropper)},
		{ID: "paste-clipboard", Label: "Paste Clipboard", Click: call(actions.PasteClipboard)},
		{ID: "toggle-drop-shelf", Label: "Toggle Drop Shelf", Click: call(actions.ToggleDropShelf)},
		{ID: "toggle-capsule", Label: "Toggle Capsule", Click: call(actions.ToggleCapsule)},
		{
			ID:      "recent-captures",
			Label:   "Recent Captures",
			Submenu: buildTrayRecentSubmenu(recent, actions.CopyAssetRef),
		},
		mygo.Separator(),
		{ID: "prototypes", Label: "Prototype Studio", Click: call(func() {
			if actions.Navigate != nil {
				actions.Navigate("/prototypes")
			}
		})},
		{ID: "playbook", Label: "Designer Playbook", Click: call(func() {
			if actions.Navigate != nil {
				actions.Navigate("/playbook")
			}
		})},
		{ID: "tasks", Label: "Spatial Canvas", Click: call(func() {
			if actions.Navigate != nil {
				actions.Navigate("/tasks")
			}
		})},
		{ID: "music", Label: "Music", Click: call(func() {
			if actions.Navigate != nil {
				actions.Navigate("/music")
			}
		})},
		{
			ID:      "pause-background-jobs",
			Label:   "Pause Background Jobs",
			Type:    mygo.MenuItemCheckbox,
			Checked: paused,
			Click:   onTogglePause,
		},
		mygo.Separator(),
		{ID: "quit", Label: "Quit", Click: call(actions.Quit)},
	})
}

type weftTray struct {
	mu      sync.Mutex
	tray    *mygo.Tray
	status  TrayStatus
	actions TrayActions
	recent  []TrayRecentItem
}

func newWeftTray(actions TrayActions) (*weftTray, error) {
	wt := &weftTray{actions: actions}
	menu := buildTrayMenu(actions, nil, false, wt.handlePauseToggle)
	tray, err := mygo.NewTray(mygo.TrayOptions{
		ID: "com.yeisme.weft.tray", Icon: weftTrayIconPNG(), IconIsTemplate: true,
		ToolTip: formatTrayTooltip(TrayStatus{}), Menu: menu,
	})
	if err != nil {
		return nil, err
	}
	wt.tray = tray
	return wt, nil
}

func (wt *weftTray) handlePauseToggle(item *mygo.MenuItem, _ *mygo.Window) {
	paused := item != nil && item.IsChecked()
	wt.mu.Lock()
	wt.status.Paused = paused
	tip, t, fn := formatTrayTooltip(wt.status), wt.tray, wt.actions.TogglePauseJobs
	wt.mu.Unlock()
	if t != nil {
		t.SetToolTip(tip)
	}
	if fn != nil {
		go fn(paused)
	}
}

func (wt *weftTray) updateStatus(st TrayStatus) string {
	wt.mu.Lock()
	wt.status = st
	tip, t := formatTrayTooltip(st), wt.tray
	wt.mu.Unlock()
	if t != nil {
		t.SetToolTip(tip)
	}
	return tip
}

func (wt *weftTray) updateRecentCaptures(items []TrayRecentItem) []TrayRecentItem {
	limit := min(len(items), maxTrayRecentCaptures)
	cp := make([]TrayRecentItem, 0, limit)
	for i := 0; i < limit; i++ {
		if strings.TrimSpace(items[i].ID) != "" {
			cp = append(cp, items[i])
		}
	}
	wt.mu.Lock()
	wt.recent = cp
	t, actions, paused := wt.tray, wt.actions, wt.status.Paused
	wt.mu.Unlock()
	if t != nil {
		t.SetMenu(buildTrayMenu(actions, cp, paused, wt.handlePauseToggle))
	}
	return cp
}

var (
	trayIconOnce sync.Once
	trayIconData []byte
)

func weftTrayIconPNG() []byte {
	trayIconOnce.Do(func() {
		const size = 32
		img := image.NewNRGBA(image.Rect(0, 0, size, size))
		ink := color.NRGBA{0, 0, 0, 255}
		for _, r := range [][4]int{{5, 7, 9, 25}, {14, 12, 18, 25}, {23, 7, 27, 25}, {5, 22, 18, 25}, {14, 22, 27, 25}, {5, 7, 13, 10}, {19, 7, 27, 10}} {
			for y := r[1]; y < r[3]; y++ {
				for x := r[0]; x < r[2]; x++ {
					img.SetNRGBA(x, y, ink)
				}
			}
		}
		var buf bytes.Buffer
		_ = png.Encode(&buf, img)
		trayIconData = buf.Bytes()
	})
	return trayIconData
}
