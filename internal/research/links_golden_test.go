package research_test

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

var update = flag.Bool("update", false, "write the golden files from what a run sends now; read them before keeping them")

// One complete run, the way the owner does it: a page, a question, a library. The golden files hold every prompt and the
// report that comes out, in the two languages Weft speaks.
func TestThePromptsOfOneRun(t *testing.T) {
	for _, c := range []struct{ locale, question string }{
		{"en", "Which of these would help me plan storyboards?"},
		{"zh-CN", "哪些适合拿来做分镜？"},
	} {
		t.Run(c.locale, func(t *testing.T) {
			l := newLab(t)
			folder, err := l.st.CreateCollection(l.ctx, domain.Collection{Name: "References", Kind: domain.CollectionFolder})
			if err != nil {
				t.Fatal(err)
			}
			l.addAsset("Storyboard notes", "Panel layouts for short films.", "storyboard", "video")
			l.addAsset("Color study", "Color script thumbnails from a short.", "color")
			l.addAsset("Grocery list", "Eggs and flour.", "home")
			if err := l.st.UpsertCollectionItem(l.ctx, domain.CollectionItem{CollectionID: folder.ID, AssetID: l.addAsset("Film grain", "A grain overlay for a short film.", "video").ID}); err != nil {
				t.Fatal(err)
			}
			run := l.done(l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome, membersPage}, Question: c.question, Locale: c.locale}).ID)
			if run.Status != domain.ResearchRunPartial {
				t.Fatalf("%s %v", run.Status, labels(run))
			}
			var b strings.Builder
			fmt.Fprintf(&b, "===== system =====\n%s\n", l.model.all()[0].System)
			for i, call := range l.model.all() {
				fmt.Fprintf(&b, "\n===== prompt %d (%s) =====\n%s\n", i+1, call.Step, call.Prompt)
			}
			fmt.Fprintf(&b, "\n===== report =====\n%s\n===== suggestions =====\n", run.Report.Markdown)
			for _, s := range run.Suggestions {
				fmt.Fprintf(&b, "%s: %s (%s)\n", s.Kind, s.Title, s.Detail)
			}
			fmt.Fprintf(&b, "\n===== steps =====\n")
			for _, s := range run.Steps {
				fmt.Fprintf(&b, "%s [%s] %s %s\n", s.Kind, s.Status, s.Label, s.Note)
			}
			got := stableIDs(b.String())
			golden := filepath.Join("testdata", "run_"+c.locale+".golden.txt")
			if *update {
				if err := os.MkdirAll("testdata", 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(golden, []byte(got), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			want, err := os.ReadFile(golden)
			if err != nil {
				t.Fatal(err)
			}
			if got != string(want) {
				t.Fatalf("the prompts changed; read them and run with -update:\n%s", got)
			}
		})
	}
}

var ids = regexp.MustCompile(`\b(ast|col|ses|rrn)_[0-9A-Z]{26}\b`)

// stableIDs numbers the random ids in the order they appear.
func stableIDs(s string) string {
	seen := map[string]string{}
	count := map[string]int{}
	return ids.ReplaceAllStringFunc(s, func(id string) string {
		if _, ok := seen[id]; !ok {
			kind := id[:3]
			count[kind]++
			seen[id] = fmt.Sprintf("%s_%d", kind, count[kind])
		}
		return seen[id]
	})
}
