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
