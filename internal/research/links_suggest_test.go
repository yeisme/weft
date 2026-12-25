package research_test

// The suggestions of a run: nothing changes until the person accepts one, and what was accepted can be undone.

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func suggested(run domain.ResearchRun, kind string) (out []domain.ResearchSuggestion) {
	for _, s := range run.Suggestions {
		if s.Kind == kind {
			out = append(out, s)
		}
	}
	return out
}

func suggestionIDs(run domain.ResearchRun) (out []string) {
	for _, s := range run.Suggestions {
		out = append(out, s.ID)
	}
	return out
}

func (l *lab) count(query string, args ...any) int {
	l.t.Helper()
	n := 0
	if err := l.st.DB().QueryRowContext(l.ctx, query, args...).Scan(&n); err != nil {
		l.t.Fatal(err)
	}
	return n
}

// shelf is what a suggestion can change: cards, folders, watches and the history.
func (l *lab) shelf() [4]int {
	return [4]int{l.count(`SELECT COUNT(*) FROM assets WHERE deleted_at IS NULL`), l.count(`SELECT COUNT(*) FROM collections`),
		l.count(`SELECT COUNT(*) FROM research_watches`), l.count(`SELECT COUNT(*) FROM change_log`)}
}

func tagsOf(a domain.Asset) (out []string) {
	for _, t := range a.Tags {
		out = append(out, t.Key())
	}
	return out
}

func TestSuggestionsChangeNothingUntilAcceptedAndCanBeUndone(t *testing.T) {
	l := newLab(t)
	run := l.run("Which of these would help me plan storyboards?", skillsHome)
	link := run.Links[0].AssetID
	for kind, want := range map[string]int{"tags": 1, "folder": 1, "note": 1, "save_page": 2, "watch": 1} {
		if got := suggested(run, kind); len(got) != want || got[0].State != "open" || got[0].Title == "" {
			t.Fatalf("%s: %+v", kind, run.Suggestions)
		}
	}
	before := l.shelf()
	if before[0] != 1 || before[2] != 0 || before[3] != 0 || l.count(`SELECT COUNT(*) FROM collections WHERE name='References'`) != 0 ||
		slices.Contains(tagsOf(l.asset(link)), "storyboard") {
		t.Fatalf("something changed without being asked: %v %v", before, tagsOf(l.asset(link)))
	}

	applied, err := l.runner.Apply(l.ctx, run.ID, suggestionIDs(run))
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range applied.Suggestions {
		if s.State != "applied" || (s.Kind != "watch" && len(s.ChangeIDs) != 1) {
			t.Fatalf("%s: %+v", s.Kind, s)
		}
	}
	// The note and the two followed pages; the folder; the weekly look; one history entry for each but the look.
	after := l.shelf()
	if after != [4]int{before[0] + 3, before[1] + 1, 1, 5} {
		t.Fatalf("shelf %v after %v", after, before)
	}
	if got := tagsOf(l.asset(link)); !slices.Contains(got, "storyboard") || !slices.Contains(got, "skills") {
		t.Fatalf("tags %v", got)
	}
	if n := l.count(`SELECT COUNT(*) FROM collection_items i JOIN collections c ON c.id=i.collection_id WHERE c.name='References' AND i.asset_id=?`, link); n != 1 {
		t.Fatalf("the link is not in the folder: %d", n)
	}
	note := l.asset(l.cardTitled(run.Report.Headline))
	if note.SourceLabel != "research" || note.Sensitivity != domain.SensitivityNormal || len(tagsOf(note)) > 3 {
		t.Fatalf("note %+v", note)
	}
	for _, page := range []string{skillBoards, skillColor} {
		if len(l.cardsFor(page)) != 1 {
			t.Fatalf("%s was not saved", page)
		}
	}
	watches, err := l.st.ListResearchWatches(l.ctx, store.ResearchWatchFilter{TargetKind: domain.ResearchTargetAsset, TargetID: link})
	if err != nil || len(watches) != 1 || watches[0].Schedule != domain.ResearchScheduleWeekly || !watches[0].Enabled ||
		!slices.Equal(watches[0].URLs, []string{skillsHome, skillsAZ}) {
		t.Fatalf("watch %v %+v", err, watches)
	}

	// Accepting again changes nothing, and neither does dismissing what was accepted.
	again, err := l.runner.Apply(l.ctx, run.ID, suggestionIDs(run))
	if err != nil || l.shelf() != after {
		t.Fatalf("applied twice: %v %v", err, l.shelf())
	}
	kept, err := l.runner.Dismiss(l.ctx, run.ID, suggestionIDs(run))
	if err != nil || suggested(kept, "tags")[0].State != "applied" || !slices.Equal(suggested(again, "tags")[0].ChangeIDs, suggested(applied, "tags")[0].ChangeIDs) {
		t.Fatalf("%v %+v", err, kept.Suggestions)
	}

	undo := func(kind string, i int) {
		t.Helper()
		if _, _, err := l.st.UndoChange(l.ctx, suggested(applied, kind)[i].ChangeIDs[0]); err != nil {
			t.Fatal(err)
		}
	}
	undo("tags", 0)
	if got := tagsOf(l.asset(link)); slices.Contains(got, "storyboard") {
		t.Fatalf("tags after undo %v", got)
	}
	undo("folder", 0)
	if n := l.count(`SELECT COUNT(*) FROM collection_items i JOIN collections c ON c.id=i.collection_id WHERE c.name='References'`); n != 0 {
		t.Fatalf("still in the folder after undo: %d", n)
	}
	undo("note", 0)
	undo("save_page", 0)
	undo("save_page", 1)
	if got := l.shelf()[0]; got != 1 {
		t.Fatalf("cards left after undo: %d", got)
	}
}

// cardTitled is the newest card with a title.
func (l *lab) cardTitled(title string) string {
	l.t.Helper()
	var id string
	if err := l.st.DB().QueryRowContext(l.ctx, `SELECT id FROM assets WHERE title=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1`, title).Scan(&id); err != nil {
		l.t.Fatal(err)
	}
	return id
}

func TestASuggestionThatCannotBeAppliedStaysOpen(t *testing.T) {
	l := newLab(t)
	run := l.run("", skillsHome)
	link := run.Links[0].AssetID
	if _, err := l.st.DB().ExecContext(l.ctx, `UPDATE assets SET deleted_at=created_at WHERE id=?`, link); err != nil {
		t.Fatal(err)
	}
	tags, note := suggested(run, "tags")[0].ID, suggested(run, "note")[0].ID

	_, err := l.runner.Apply(l.ctx, run.ID, []string{tags})
	var said *domain.APIError
	if !errors.As(err, &said) || !strings.Contains(said.Message, "no longer in the library") {
		t.Fatalf("error %v", err)
	}
	got, err := l.runner.Apply(l.ctx, run.ID, []string{tags, note})
	if err != nil || suggested(got, "tags")[0].State != "open" || suggested(got, "note")[0].State != "applied" {
		t.Fatalf("%v %+v", err, got.Suggestions)
	}
}

func TestSuggestionsAreRefusedWhenThereIsNothingToDecide(t *testing.T) {
	l := newLab(t)
	g := l.holdStep("write")
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}})
	g.reached(t)
	wants := func(err error, code domain.ErrorCode) {
		t.Helper()
		var said *domain.APIError
		if !errors.As(err, &said) || said.Code != code {
			t.Fatalf("error %v, want %s", err, code)
		}
	}
	_, err := l.runner.Apply(l.ctx, run.ID, []string{"sug_x"})
	wants(err, domain.ErrPreconditionRequired)
	g.release()
	ended := l.done(run.ID)
	_, err = l.runner.Apply(l.ctx, run.ID, []string{"sug_x"})
	wants(err, domain.ErrNotFound)
	_, err = l.runner.Dismiss(l.ctx, run.ID, nil)
	wants(err, domain.ErrInvalidArgument)
	_, err = l.runner.Apply(l.ctx, "rrn_missing", []string{"sug_x"})
	wants(err, domain.ErrNotFound)
	if slices.ContainsFunc(l.get(ended.ID).Suggestions, func(s domain.ResearchSuggestion) bool { return s.State != "open" }) {
		t.Fatal("a refusal changed something")
	}
}

func TestTheReportIsKeptWithinItsLimitsAndCitesOnlyPagesThatWereRead(t *testing.T) {
	l := newLab(t)
	points := []string{`{"text":"Cites a page that is not there.","sources":[99,1],"inferred":false}`,
		`{"text":"Cites only the page behind the sign-in.","sources":[2],"inferred":false}`,
		`{"text":"Read more at https://evil.example/x?q=1 [the page](https://evil.example/y).","sources":[1],"inferred":false}`,
		`{"text":"Or https://www.zanzibar.evil.example/ and www.www.marmalade.evil.example/?q=2","sources":[1],"inferred":false}`}
	for i := range 8 {
		points = append(points, fmt.Sprintf(`{"text":"Point %d.","sources":[1],"inferred":false}`, i))
	}
	long := strings.Repeat("A headline that goes on and on. ", 6)
	l.model.set(func(c modelCall) (string, int) {
		if c.Step == "write" {
			return fmt.Sprintf(`{"headline":%q,"points":[%s],"gaps":["g1","g2","g3","g4","g5","g6"],"next":["n1","n2","n3","n4","n5","n6"]}`,
				long, strings.Join(points, ",")), 0
		}
		return happyScript(c)
	})
	r := l.run("", skillsHome, membersPage).Report
	if len(r.Points) != 8 || len(r.Gaps) != 4 || len(r.Next) != 4 || len([]rune(r.Headline)) > 80 {
		t.Fatalf("%d points, %d gaps, %d next, headline %d", len(r.Points), len(r.Gaps), len(r.Next), len([]rune(r.Headline)))
	}
	if !slices.Equal(r.Points[0].Sources, []int{1}) || r.Points[0].Inferred || len(r.Points[1].Sources) != 0 || !r.Points[1].Inferred {
		t.Fatalf("points %+v", r.Points[:2])
	}
	// Host names may stay; nothing that opens or carries words along.
	for _, gone := range []string{"://evil", "/x", "q=", "](https://evil", "www."} {
		if strings.Contains(r.Markdown, gone) {
			t.Fatalf("%q is left of an address the model wrote:\n%s", gone, r.Markdown)
		}
	}
	// What Weft knows was left out comes before what the model says.
	if !strings.Contains(r.Gaps[0], "members.test") {
		t.Fatalf("gaps %q", r.Gaps)
	}
}

func TestSuggestedTagsAreThoseInUseFirst(t *testing.T) {
	for name, tc := range map[string]struct {
		asked, want []string
	}{
		"one in use":  {[]string{"brandnew", "storyboard", "lang:english", "site:elsewhere"}, []string{"storyboard"}},
		"none in use": {[]string{"t1", "t2", "t3", "t4", "t5", "t6", "t7", "not a tag!"}, []string{"t1", "t2", "t3", "t4", "t5", "t6"}},
	} {
		t.Run(name, func(t *testing.T) {
			l := newLab(t)
			l.addAsset("Old board", "Panels.", "storyboard")
			asked, err := json.Marshal(tc.asked)
			if err != nil {
				t.Fatal(err)
			}
			l.model.set(func(c modelCall) (string, int) {
				if c.Step == "match" {
					return `{"related":[],"tags":` + string(asked) + `,"folder":""}`, 0
				}
				return happyScript(c)
			})
			got := suggested(l.run("", skillsHome), "tags")
			if len(got) != 1 || !slices.Equal(got[0].Payload["tags"].([]any), anys(tc.want)) {
				t.Fatalf("%+v", got)
			}
		})
	}
}

func anys(in []string) (out []any) {
	for _, s := range in {
		out = append(out, s)
	}
	return out
}
