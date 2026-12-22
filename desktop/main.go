package main

import (
	"context"
	"embed"
	"io/fs"
	"log"
	"os"
	"strings"

	"github.com/egoist/mygo"

	"github.com/yeisme/weft/pkg/apitypes"
)

// renderer holds staged studio/dist assets (including index.html & capsule.html).
//
//go:embed all:renderer
var renderer embed.FS

var appVersion = apitypes.ReleaseVersion

func mainWindowOptions(dev bool) mygo.WindowOptions {
	devTools := mygo.DevToolsDisabled
	if dev {
		devTools = mygo.DevToolsEnabled
	}
	return mygo.WindowOptions{
		Title:                "Weft Studio",
		Width:                1440,
		Height:               900,
		MinWidth:             960,
		MinHeight:            620,
		Hidden:               true,
		TitleBarStyle:        mygo.TitleBarHiddenInset,
		TrafficLightPosition: &mygo.Point{X: 16, Y: 18},
		TitleBarHeight:       44,
		BackgroundColor:      "light-dark(#f3efe8, #141413)",
		Page:                 mygo.PageOptions{DevTools: devTools},
	}
}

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

	deepLinks := newDeepLinkDispatcher()
	mygo.App.OnOpenURL(func(rawURL string) {
		if err := deepLinks.HandleRawURL(rawURL); err != nil {
			log.Printf("rejected weft deep link: %v", err)
		}
	})

	var mainWin *mygo.Window
	mygo.App.OnSecondInstance(func(args []string, _ string) {
		for _, arg := range args {
			if strings.HasPrefix(strings.ToLower(strings.TrimSpace(arg)), weftDeepLinkScheme+"://") {
				_ = deepLinks.HandleRawURL(arg)
			}
		}
		if mainWin != nil {
			mainWin.Show()
			mainWin.Focus()
		}
	})

	mygo.App.WhenReady(func() {
		mygo.App.SetMenu(upCtrl.buildAppMenu())
		mainWin = mygo.NewWindow(mainWindowOptions(cfg.dev))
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

		wireCompanionDesktop(cfg, mainWin, host, deepLinks, os.Getenv)
	})

	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
