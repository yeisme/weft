package format

import (
	"strings"
	"testing"
)

func TestListIsConsistent(t *testing.T) {
	kinds := map[string]bool{"image": true, "video": true, "audio": true, "document": true, "interactive": true}
	families := map[Family]bool{Photo: true, Raw: true, Vector: true, Design: true, Video: true, Audio: true, Font: true, Model: true,
		Book: true, Sheet: true, Slides: true, Doc: true, Code: true, Web: true, Archive: true}
	ids, exts := map[string]bool{}, map[string]string{}
	for _, f := range All() {
		if f.ID != strings.ToLower(f.ID) || ids[f.ID] || f.ID == Unknown.ID {
			t.Errorf("%q: IDs must be lower case and unique", f.ID)
		}
		ids[f.ID] = true
		if f.Label == "" || len([]rune(f.Label)) > 10 || !families[f.Family] || !kinds[f.Kind] || !strings.Contains(f.MIME, "/") {
			t.Errorf("%s: incomplete row %+v", f.ID, f)
		}
		for _, e := range f.Exts {
			if e != strings.ToLower(e) || !strings.HasPrefix(e, ".") {
				t.Errorf("%s: extension %q", f.ID, e)
			}
			if other, taken := exts[e]; taken {
				t.Errorf("%s is claimed by both %s and %s", e, other, f.ID)
			}
			exts[e] = f.ID
		}
		if f.Open && (f.Family == Code || f.Family == Web || f.Family == Archive || f.ID == "svg") {
			t.Errorf("%s must never be handed to another app", f.ID)
		}
	}
}

func TestNames(t *testing.T) {
	for name, want := range map[string]string{
		"Photo.HEIC": "heic", `C:\work\deck.PPTX`: "pptx", "dir/a.tar.gz": "gz", "shot.nrw": "nef", "noext": "", "mystery.xyz": "",
	} {
		f, ok := ForName(name)
		if (want != "") != ok || ok && f.ID != want {
			t.Errorf("ForName(%q) = %q, %v; want %q", name, f.ID, ok, want)
		}
	}
	for name, want := range map[string]bool{".DS_Store": false, "~$notes.docx": false, "a.psd": true, "a.xyz": false, ".hidden.png": false} {
		if Known(name) != want {
			t.Errorf("Known(%q) = %v", name, !want)
		}
	}
}
