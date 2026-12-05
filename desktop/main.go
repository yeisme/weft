package main

import (
	"context"
	"embed"
	"io/fs"
	"log"
	"os"
	"time"

	"github.com/egoist/mygo"
)

// renderer holds staged studio/dist assets (including index.html & capsule.html).
//
//go:embed all:renderer
var renderer embed.FS

var appVersion = "0.2.0"

func main() {
	cfg, err := resolveConfig(os.Getenv, mygo.IsDev())
	if err != nil {
		log.Fatal(err)
	}
	mygo.App.SetName("Weft")
	mygo.App.SetVersion(appVersion)
	if !mygo.App.RequestSingleInstanceLock() {
		return
	}

	files, err := fs.Sub(renderer, "renderer")
	if err != nil {
		log.Fatal(err)
	}

	attached, attachErr := AttachOrSpawn(context.Background(), AttachConfig{
		DataDir:          cfg.dataDir,
		EndpointOverride: cfg.endpointOverride,
		ClientVersion:    appVersion,
	})
	if attachErr != nil {
		log.Printf("daemon attach deferred: %v", attachErr)
	}

	handler := newAppHandler(files, "", "")
	host := newHost(cfg.dataDir, cfg.devOrigin, nil)
	if attached != nil {
		host.setDaemon(attached.Client)
	}

	applyTarget := func(endpoint, token string) {
		if err := handler.setTarget(endpoint, token); err != nil {
			log.Printf("proxy target update failed: %v", err)
			return
		}
		_, cli := handler.snapshot()
		host.setDaemon(cli)
	}
	server := newServerState(cfg.dataDir, cfg, func() (string, string) {
		if attached == nil {
			return "", ""
		}
		return attached.Endpoint, attached.Token
	}, applyTarget)
	if ep, tok := server.currentTarget(); ep != "" {
		applyTarget(ep, tok)
	}

	if err := mygo.Protocol.Handle("mygo", handler); err != nil {
		log.Fatal(err)
	}
	mygo.Bind(host)
	upCtrl := configureUpdater(cfg, handler, os.Getenv)

	var mainWin *mygo.Window
	mygo.App.OnSecondInstance(func(_ []string, _ string) {
		if mainWin != nil {
			mainWin.Show()
			mainWin.Focus()
		}
	})

	mygo.App.WhenReady(func() {
		mygo.App.SetMenu(upCtrl.buildAppMenu())
		devTools := mygo.DevToolsDisabled
		if cfg.dev {
			devTools = mygo.DevToolsEnabled
		}
		mainWin = mygo.NewWindow(mygo.WindowOptions{
			Title: "Weft Studio", Width: 1440, Height: 900, Hidden: true,
			Page: mygo.PageOptions{DevTools: devTools},
		})
		wireWindowGuards(mainWin, cfg.devOrigin)
		mainWin.OnFileDrop(func(e *mygo.FileDropEvent) {
			if e == nil || len(e.Paths) == 0 {
				return
			}
			// Never block MyGo's main thread and never expose dropped paths to JS.
			dropped := append([]string(nil), e.Paths...)
			go host.handleFileDrop(context.Background(), dropped)
		})
		mainWin.OnReadyToShow(func() { mainWin.Show() })
		_ = mainWin.Page().LoadURL(cfg.startURL)

		capsuleWin := mygo.NewWindow(capsuleWindowOptions(cfg.devOrigin, cfg.dev))
		wireWindowGuards(capsuleWin, cfg.devOrigin)
		capCtrl := newCapsuleController(capsuleWin)
		host.setWindows(mainWin, capCtrl)

		registerGlobalShortcut(resolveCapsuleHotkey(os.Getenv), func() { capCtrl.toggle() }, mygo.GlobalShortcut.Register)

		if _, err := newWeftTray(TrayActions{
			OpenStudio:    func() { mainWin.Show(); mainWin.Focus() },
			ToggleCapsule: func() { capCtrl.toggle() },
			ValidateActiveRepo: func() {
				_, cli := handler.snapshot()
				if cli == nil {
					return
				}
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				defer cancel()
				if repos, err := cli.ListRepos(ctx); err == nil && len(repos) > 0 {
					_, _ = cli.Check(ctx, repos[0].ID)
				}
			},
			// Desktop quit intentionally leaves daemon alive for active MCP sessions.
			Quit: func() { mygo.App.Quit() },
		}); err != nil {
			log.Printf("system tray unavailable: %v", err)
		}
	})

	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
