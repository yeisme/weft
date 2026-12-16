package share

import (
	"embed"
	"io/fs"
)

// ViewerDist contains the static share viewer staged by scripts/stage-ui.sh.
// Keeping the filesystem boundary in the share package lets writers copy the
// same artifact into directory exports and ZIP archives without reaching into
// Studio's source tree.
//
//go:embed viewerdist/*
var ViewerDist embed.FS

// ViewerFiles returns the staged viewer files rooted at their distribution
// directory. A missing staged build still contains the committed placeholder.
func ViewerFiles() (fs.FS, error) { return fs.Sub(ViewerDist, "viewerdist") }
