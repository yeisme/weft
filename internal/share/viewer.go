package share

import (
	"embed"
	"fmt"
	"io/fs"
	"path"
	"strings"
)

// ViewerDist contains the static share viewer staged by scripts/stage-ui.sh.
// Keeping the filesystem boundary in the share package lets writers copy the
// same artifact into directory exports and ZIP archives without reaching into
// Studio's source tree.
//
//go:embed viewerdist/*
var ViewerDist embed.FS

// localScript is the one script of an export that runs when its page is opened from a folder.
//
//go:embed local.js
var localScript []byte

// LocalScript is the name localScript has beside the files of the viewer.
const LocalScript = "local.js"

// ViewerFiles returns the staged viewer files rooted at their distribution
// directory. A missing staged build still contains the committed placeholder.
func ViewerFiles() (fs.FS, error) { return fs.Sub(ViewerDist, "viewerdist") }

// Viewer is the reader as it goes along with an export: its files by name, and the script and style its page begins with.
type Viewer struct {
	Files         map[string][]byte
	Script, Style string
}

// ReadViewer reads what an export needs of the staged build. The page the build was made with stays here, because an
// export writes its own.
func ReadViewer() (Viewer, error) {
	v := Viewer{Files: map[string][]byte{LocalScript: localScript}}
	root, err := ViewerFiles()
	if err != nil {
		return v, err
	}
	err = fs.WalkDir(root, ".", func(name string, entry fs.DirEntry, walkErr error) error {
		kind := path.Ext(name)
		if walkErr != nil || entry.IsDir() || (kind != ".js" && kind != ".css") {
			return walkErr
		}
		data, readErr := fs.ReadFile(root, name)
		if readErr != nil {
			return readErr
		}
		v.Files[name] = data
		// What is only loaded when it is needed has another name.
		if strings.HasPrefix(name, "viewer-") {
			if kind == ".js" {
				v.Script = name
			} else {
				v.Style = name
			}
		}
		return nil
	})
	if err == nil && (v.Script == "" || v.Style == "") {
		err = fmt.Errorf("static share viewer bundle is missing")
	}
	return v, err
}
