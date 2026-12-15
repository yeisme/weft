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

type TrayStatus struct {
	Validating, IngestDone, IngestTotal, Conflicts int
	Paused                                         bool
}

type TrayActions struct {
	OpenStudio      func()
	Navigate        func(path string)
	ToggleCapsule   func()
	TogglePauseJobs func(paused bool)
	Quit            func()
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

type weftTray struct {
	mu     sync.Mutex
	tray   *mygo.Tray
	status TrayStatus
}

func newWeftTray(actions TrayActions) (*weftTray, error) {
	wt := &weftTray{}
	call := func(fn func()) func(*mygo.MenuItem, *mygo.Window) {
		return func(*mygo.MenuItem, *mygo.Window) {
			if fn != nil {
				fn()
			}
		}
	}
	menu := mygo.NewMenu([]*mygo.MenuItem{
		{ID: "open-studio", Label: "Open Studio", Click: call(actions.OpenStudio)},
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
		{ID: "toggle-capsule", Label: "Toggle Capsule", Click: call(actions.ToggleCapsule)},
		{
			ID: "pause-background-jobs", Label: "Pause Background Jobs", Type: mygo.MenuItemCheckbox,
			Click: func(item *mygo.MenuItem, _ *mygo.Window) {
				paused := item != nil && item.IsChecked()
				wt.mu.Lock()
				wt.status.Paused = paused
				tip, t := formatTrayTooltip(wt.status), wt.tray
				wt.mu.Unlock()
				if t != nil {
					t.SetToolTip(tip)
				}
				if actions.TogglePauseJobs != nil {
					go actions.TogglePauseJobs(paused)
				}
			},
		},
		mygo.Separator(),
		{ID: "quit", Label: "Quit", Click: call(actions.Quit)},
	})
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
