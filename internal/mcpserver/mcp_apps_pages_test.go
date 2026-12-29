package mcpserver

import (
	"context"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
)

// A name can come from any page on the web. In an app it must stay a name: whoever can run a script there can speak to the
// other program as if they were the person in front of it.
func TestSmallAppsSetNamesAsText(t *testing.T) {
	for _, file := range []string{"kit.js", "picker.js", "compare.js", "playbook.js", "stage.js"} {
		for _, bad := range []string{"innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function"} {
			if strings.Contains(appFile(file), bad) {
				t.Errorf("%s makes markup out of data with %s", file, bad)
			}
		}
	}
	name := `</script><img src=x onerror="weftBridge.send('ui/message',{})"> {{app}}`
	page := renderApp("picker.js", "x", "ui://weft/library-picker", "n", map[string]any{"items": []pickerItem{{ID: "ast_1", Title: name}}})
	if strings.Contains(page, "<img") || strings.Count(page, "</script>") != 2 || strings.Count(page, "const chosen=new Set()") != 1 {
		t.Fatalf("a name got out of the data: %s", page[strings.Index(page, "const DATA"):][:300])
	}
	if left := regexp.MustCompile(`\{\{(?:title|look|bridge|kit|protocol|uri|nonce)\}\}`).FindString(page); left != "" {
		t.Fatalf("%s was not filled in", left)
	}
}

func TestSmallAppsShowWhatIsThere(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "weft.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	idx := index.New()
	srv, err := NewServer(Config{Store: st, Index: idx})
	if err != nil {
		t.Fatal(err)
	}
	// Nothing is made up where there is nothing.
	items, _ := srv.pickerData(ctx, true)
	pair, _ := srv.compareData(ctx, recently, true)
	if stage, spec := srv.stageData(ctx, recently), srv.specData(ctx, recently); len(items) != 0 || len(pair) != 0 || stage.ID != "" || len(stage.Screens) != 0 || spec.ID != "" || len(spec.Colors) != 0 {
		t.Fatalf("an empty library shows %v %v %+v %+v", items, pair, stage, spec)
	}

	var ids []string
	for i, a := range []domain.Asset{
		{Title: "Open", Rights: domain.RightsInternal, Sensitivity: domain.SensitivityNormal},
		{Title: "Mine alone", Rights: domain.RightsUserPrivate, Sensitivity: domain.SensitivityNormal},
		{Title: "Sealed", Rights: domain.RightsInternal, Sensitivity: domain.SensitivityRestricted},
	} {
		a.Stage = domain.StageCurated
		made, err := st.CreateAsset(ctx, a, domain.BlobMeta{SHA256: strings.Repeat(string(rune('a'+i)), 64), Size: 9, MIME: "image/png", MediaKind: "image", Width: 300, Height: 200, CreatedAt: time.Now().UTC()})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, made.ID)
	}
	if err := idx.Hydrate(ctx, st); err != nil {
		t.Fatal(err)
	}
	if items, _ = srv.pickerData(ctx, true); len(items) != 1 || items[0].Title != "Open" || items[0].Ratio != 1.5 {
		t.Fatalf("other programs are offered %+v", items)
	}
	if pair, _ = srv.compareData(ctx, strings.Join(ids, ","), true); len(pair) != 2 {
		t.Fatalf("a sealed asset is compared: %+v", pair)
	}
}
