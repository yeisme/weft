package main

import (
	"embed"
	"fmt"

	"github.com/egoist/mygo"
	"github.com/yeisme/weft/pkg/apitypes"
)

// renderer holds the staged studio/dist assets (populated in M2 by build.mjs --prepare).
//
//go:embed all:renderer
var renderer embed.FS

var appVersion = "0.1.0"

func main() {
	// M0 compiling stub: M2 wires the MyGo protocol handler, daemon attach/spawn,
	// minimal Bind facade, tray, and Weft Capsule.
	_ = renderer
	_ = mygo.App
	fmt.Printf("weft-desktop stub v%s (api v%d)\n", appVersion, apitypes.APIVersion)
}
