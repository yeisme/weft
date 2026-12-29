package share

import (
	"io/fs"
	"strings"
	"testing"
)

func TestViewerDistIsStaticAndSelfContained(t *testing.T) {
	root, err := ViewerFiles()
	if err != nil {
		t.Fatal(err)
	}
	var found bool
	err = fs.WalkDir(root, ".", func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		found = true
		body, readErr := fs.ReadFile(root, path)
		if readErr != nil {
			return readErr
		}
		if strings.Contains(string(body), "/api/v1") {
			t.Errorf("viewer asset %s contains server API path", path)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if !found {
		t.Fatal("viewer distribution is empty")
	}
}

func TestReadViewerIsWhatAnExportNeeds(t *testing.T) {
	v, err := ReadViewer()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(v.Script, "viewer-") || !strings.HasSuffix(v.Script, ".js") || !strings.HasPrefix(v.Style, "viewer-") || !strings.HasSuffix(v.Style, ".css") {
		t.Fatalf("the page would begin with %q and %q", v.Script, v.Style)
	}
	for name, data := range v.Files {
		if len(data) == 0 || !(strings.HasSuffix(name, ".js") || strings.HasSuffix(name, ".css")) {
			t.Errorf("%s (%d bytes) goes along with every export", name, len(data))
		}
	}
	// Opened from a folder only a plain script runs, so nothing in it may be a module.
	local := string(v.Files[LocalScript])
	if !strings.Contains(local, "location.protocol === 'file:'") || strings.Contains(local, "\nimport ") || strings.Contains(local, "\nexport ") {
		t.Errorf("%s does not say what to do when the page is opened from a folder", LocalScript)
	}
}
