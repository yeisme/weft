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

// TrayStatus holds strictly anonymous job/validation counts displayed in the
// system tray tooltip. It intentionally omits repository names, titles, and paths.
type TrayStatus struct {
	Validating  int
	IngestDone  int
	IngestTotal int
	Conflicts   int
	Paused      bool
}

// TrayActions wires the system tray menu entries back to desktop controllers.
type TrayActions struct {
	OpenStudio         func()
	ToggleCapsule      func()
	ValidateActiveRepo func()
	TogglePauseJobs    func(paused bool)
	Quit               func()
}

// formatTrayTooltip builds a strictly path-free, anonymous status line:
// "Weft · Idle" or "Weft · 校验中 N · 入库 x/y · 冲突 N".
func formatTrayTooltip(st TrayStatus) string {
	var parts []string
	if st.Validating > 0 {
		parts = append(parts, fmt.Sprintf("校验中 %d", st.Validating))
	}
	if st.IngestTotal > 0 {
		done := st.IngestDone
		if done < 0 {
			done = 0
		}
		if done > st.IngestTotal {
			done = st.IngestTotal
		}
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
	menu := mygo.NewMenu([]*mygo.MenuItem{
		{
			ID:    "open-studio",
			Label: "Open Studio",
			Click: func(*mygo.MenuItem, *mygo.Window) {
				if actions.OpenStudio != nil {
					actions.OpenStudio()
				}
			},
		},
		{
			ID:    "toggle-capsule",
			Label: "Toggle Capsule",
			Click: func(*mygo.MenuItem, *mygo.Window) {
				if actions.ToggleCapsule != nil {
					actions.ToggleCapsule()
				}
			},
		},
		{
			ID:    "validate-active-repo",
			Label: "Validate Active Repo",
			Click: func(*mygo.MenuItem, *mygo.Window) {
				if actions.ValidateActiveRepo != nil {
					go actions.ValidateActiveRepo()
				}
			},
		},
		{
			ID:    "pause-background-jobs",
			Label: "Pause Background Jobs",
			Type:  mygo.MenuItemCheckbox,
			Click: func(item *mygo.MenuItem, _ *mygo.Window) {
				paused := item != nil && item.IsChecked()
				wt.mu.Lock()
				wt.status.Paused = paused
				tip := formatTrayTooltip(wt.status)
				t := wt.tray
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
		{
			ID:    "quit",
			Label: "Quit",
			Click: func(*mygo.MenuItem, *mygo.Window) {
				if actions.Quit != nil {
					actions.Quit()
				}
			},
		},
	})

	tray, err := mygo.NewTray(mygo.TrayOptions{
		ID:             "com.yeisme.weft.tray",
		Icon:           weftTrayIconPNG(),
		IconIsTemplate: true,
		ToolTip:        formatTrayTooltip(TrayStatus{}),
		Menu:           menu,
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
	tip := formatTrayTooltip(st)
	t := wt.tray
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

// weftTrayIconPNG generates an embedded 32x32 monochrome template PNG icon
// (pure black strokes on transparent canvas so macOS/Windows tint natively).
func weftTrayIconPNG() []byte {
	trayIconOnce.Do(func() {
		const size = 32
		img := image.NewNRGBA(image.Rect(0, 0, size, size))
		ink := color.NRGBA{R: 0, G: 0, B: 0, A: 255}
		fillRect := func(x0, y0, x1, y1 int) {
			for y := y0; y < y1; y++ {
				for x := x0; x < x1; x++ {
					if x >= 0 && x < size && y >= 0 && y < size {
						img.SetNRGBA(x, y, ink)
					}
				}
			}
		}
		// Geometric woven "W" emblem centered within 32x32 Retina template bounds.
		fillRect(5, 7, 9, 25)
		fillRect(14, 12, 18, 25)
		fillRect(23, 7, 27, 25)
		fillRect(5, 22, 18, 25)
		fillRect(14, 22, 27, 25)
		// Subtle horizontal warp bar across the top weave.
		fillRect(5, 7, 13, 10)
		fillRect(19, 7, 27, 10)

		var buf bytes.Buffer
		_ = png.Encode(&buf, img)
		trayIconData = buf.Bytes()
	})
	return trayIconData
}
