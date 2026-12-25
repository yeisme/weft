package research_test

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestARunReadsThePageTheFullListAndTwoEntries(t *testing.T) {
	l := newLab(t)
	run := l.run("Which skills are worth keeping for storyboards?", skillsHome)

	if run.Status != domain.ResearchRunDone || run.Phase != domain.ResearchPhaseFinished {
		t.Fatalf("status %s/%s, error %q, steps %v", run.Status, run.Phase, run.Error, labels(run))
	}
	// The given page, two entries it names, and the A–Z page it links to; numbers are those of the list.
	want := []string{
		"1:given:ok " + skillsHome,
		"2:linked:ok " + skillBoards,
		"3:linked:ok " + skillColor,
		"4:linked:ok " + skillsAZ,
	}
	if got := sources(run); !slices.Equal(got, want) {
		t.Fatalf("sources %v", got)
	}
	for _, address := range []string{skillBoards, skillColor} {
		if l.web.countReads(address) != 1 {
			t.Fatalf("%s was not read once: %v", address, l.web.readURLs())
		}
	}
	for _, r := range l.web.reads {
		followed := r.URL != skillsHome
		if r.Opt.Followed != followed {
			t.Fatalf("robots.txt is respected exactly for pages nobody gave: %+v", r)
		}
	}
	if got := l.model.steps(); !slices.Equal(got, []string{"choose", "choose", "write", "match"}) {
		t.Fatalf("model calls %v", got)
	}

	// The link is a card with its cover, and the run knows it.
	link := run.Links[0]
	if link.Status != "ready" || link.AssetID == "" || link.Title != "Skill library" || link.Icon == "" {
		t.Fatalf("link %+v", link)
	}
	card := l.asset(link.AssetID)
	if card.SourceURL != skillsHome || card.Title != "Skill library" {
		t.Fatalf("card %+v", card)
	}
	if err := l.vault.WaitIdle(l.ctx); err != nil {
		t.Fatal(err)
	}
	if card = l.asset(link.AssetID); card.Blob == nil || card.Blob.Preview != domain.PreviewReady {
		t.Fatalf("the card has no cover: %+v", card.Blob)
	}

	// The report cites only pages that were read.
	report := run.Report
	if report.By != "agent" || report.Headline != "A free library of 30 small skills for illustration and video" {
		t.Fatalf("report %+v", report)
	}
	if len(report.Points) != 4 || report.Points[0].Inferred || !report.Points[3].Inferred {
		t.Fatalf("points %+v", report.Points)
	}
	read := map[int]bool{}
	for _, s := range run.Sources {
		read[s.N] = s.Status == "ok"
	}
	for _, p := range report.Points {
		for _, n := range p.Sources {
			if !read[n] {
				t.Fatalf("point cites %d which was not read: %+v", n, p)
			}
		}
		if len(p.Sources) == 0 {
			t.Fatalf("a point without a source: %+v", p)
		}
	}
	for _, s := range run.Sources {
		if !strings.Contains(report.Markdown, "]("+s.URL+")") {
			t.Fatalf("source %s is not linked at the end:\n%s", s.URL, report.Markdown)
		}
	}
	if !strings.Contains(report.Markdown, "[1]") || !strings.Contains(report.Markdown, "(inferred)") {
		t.Fatalf("markdown:\n%s", report.Markdown)
	}

	// The conversation: the question with its link, then the report.
	sess := l.session(run.SessionID)
	if sess.Title != "Skill library" || sess.Status != "completed" || len(sess.Messages) != 2 {
		t.Fatalf("session %q %q %d messages", sess.Title, sess.Status, len(sess.Messages))
	}
	q, a := sess.Messages[0], sess.Messages[1]
	if q.Role != "user" || q.RunID != run.ID || q.ProviderMode != "research" ||
		q.ContentMarkdown != "Which skills are worth keeping for storyboards?\n\n- "+skillsHome {
		t.Fatalf("question message %+v", q)
	}
	if a.Role != "assistant" || a.RunID != run.ID || a.ProviderMode != "research" || a.ContentMarkdown != report.Markdown || a.Status != "done" {
		t.Fatalf("answer message %+v", a)
	}
	if got := l.events.agentStatuses(run.SessionID); len(got) < 2 || got[0] != "running" || got[len(got)-1] != "completed" {
		t.Fatalf("agent.status %v", got)
	}

	// Finished and unread, with what the model used.
	if !run.ReadAt.IsZero() || run.StartedAt.IsZero() || run.FinishedAt.IsZero() {
		t.Fatalf("times: read %v started %v finished %v", run.ReadAt, run.StartedAt, run.FinishedAt)
	}
	if !run.Usage.Reported || run.Usage.InputTokens != 400 || run.Usage.OutputTokens != 80 {
		t.Fatalf("usage %+v", run.Usage)
	}
	if run.ProviderID != "prv_fake" || run.Model != "fake-1" || run.AgentID == "" {
		t.Fatalf("who answered: %q %q %q", run.AgentID, run.ProviderID, run.Model)
	}
	if l.runner.Active() != 0 {
		t.Fatal("still counted as active")
	}
}

// The owner's case: the page a person pastes lists a few entries, and another page on it lists them all.
func TestLinksOnAPageAreOfferedAndOpened(t *testing.T) {
	l := newLab(t)
	l.run("storyboard", skillsHome)
	first := l.model.all()[0].Prompt
	for _, want := range []string{"Storyboard frames", "full list of all skills (A–Z)", "blog"} {
		if num(first, want) == 0 {
			t.Fatalf("%q is not offered:\n%s", want, first)
		}
	}
	for _, unwanted := range []string{"Log in", "Privacy policy", "Logo"} {
		if num(first, unwanted) != 0 {
			t.Fatalf("%q must not be offered:\n%s", unwanted, first)
		}
	}
	// The A–Z page and the storyboard link fit the question, so they come first.
	var order []string
	for _, l := range offered(first) {
		order = append(order, l[1])
	}
	if len(order) < 3 || !slices.Contains(order[:2], "Storyboard frames") || !slices.Contains(order[:2], "full list of all skills (A–Z)") {
		t.Fatalf("order %v", order)
	}
	// The page text names the links by number, not by address.
	if !strings.Contains(first, "full list of all skills (A–Z) →"+fmt.Sprint(num(first, "A–Z"))) {
		t.Fatalf("numbers in the text are missing:\n%s", first)
	}
	if strings.Contains(first, "](https://") {
		t.Fatalf("addresses in the page text:\n%s", first)
	}
	// In the second round the entries of the full list are offered too.
	second := l.model.all()[1].Prompt
	if num(second, "Storyboard frames") == 0 || num(second, "Title cards") == 0 {
		t.Fatalf("the entries of the full list are missing:\n%s", second)
	}
	// Pages that the notes cover are not sent again.
	if pageNum(second, "Skill library") != 0 || pageNum(second, "All skills, A to Z") == 0 {
		t.Fatalf("pages in the second prompt:\n%s", second)
	}
}

func TestAtMost120LinksAreOffered(t *testing.T) {
	l := newLab(t)
	var links []webpage.Link
	for i := range 200 {
		links = append(links, link(fmt.Sprintf("https://skills.test/item/%d", i), fmt.Sprintf("Item %d", i)))
	}
	links = append(links, link("https://skills.test/all", "All items"), link("https://other.test/x", "Somewhere else"))
	l.web.add(webpage.Page{URL: "https://skills.test/many", Title: "Many", Text: "# Many\n\nThings.", Links: links})
	l.run("", "https://skills.test/many")
	prompt := l.model.all()[0].Prompt
	if n := len(offered(prompt)); n != 120 || !strings.Contains(prompt, "(82 more links are not shown)") {
		t.Fatalf("%d offered:\n%s", n, prompt)
	}
	if num(prompt, "All items") == 0 || num(prompt, "Somewhere else") != 0 {
		t.Fatal("the overview comes first and other sites come last")
	}
}

func TestAnEntryThatFitsTheQuestionIsOfferedFromTheEndOfALongList(t *testing.T) {
	l := newLab(t)
	var links []webpage.Link
	for i := range 730 {
		name := fmt.Sprintf("Entry %d", i)
		if i == 721 {
			name = "Risograph overlap"
		}
		links = append(links, link(fmt.Sprintf("https://skills.test/entry/%d", i), name))
	}
	l.web.add(webpage.Page{URL: "https://skills.test/every", Title: "Every entry", Text: "# Every entry\n\nThe whole list.", Links: links})
	l.run("Is there something about risograph printing?", "https://skills.test/every")
	prompt := l.model.all()[0].Prompt
	if num(prompt, "Risograph overlap") == 0 || len(offered(prompt)) != 120 {
		t.Fatalf("%d offered, the entry that fits is number %d", len(offered(prompt)), num(prompt, "Risograph overlap"))
	}
}

func TestALongPageIsCutToTheBeginningAndWhatFitsTheQuestion(t *testing.T) {
	l := newLab(t)
	run := l.run("How does risograph printing overlap?", longPage)
	prompt := l.model.all()[0].Prompt
	for _, want := range []string{"This guide explains many things", "Risograph inks overlap into a third color", "[…]"} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("missing %q", want)
		}
	}
	if len([]rune(prompt)) > 16_000 {
		t.Fatalf("one page took %d characters of the prompt", len([]rune(prompt)))
	}
	if !slices.ContainsFunc(run.Report.Gaps, func(g string) bool { return strings.Contains(g, "docs.test/guide is long") }) {
		t.Fatalf("the report says the page was long: %q", run.Report.Gaps)
	}
}

func TestTheSameLinkTwiceIsOneLink(t *testing.T) {
	l := newLab(t)
	run, merged, err := l.runner.Start(l.ctx, apitypes.StartResearchRunRequest{Origin: "composer", Locale: "en",
		URLs: []string{skillsHome, " https://SKILLS.test/skills?utm_source=x ", skillsBlog}})
	if err != nil {
		t.Fatal(err)
	}
	if merged != 1 || len(run.Links) != 2 || run.Links[0].URL != skillsHome || run.Links[1].URL != skillsBlog {
		t.Fatalf("merged %d, links %+v", merged, run.Links)
	}
	l.done(run.ID)
	if l.web.countReads(skillsHome) != 1 {
		t.Fatalf("read %v", l.web.readURLs())
	}
}

func TestStartAnswersBeforeAnythingIsRead(t *testing.T) {
	l := newLab(t)
	var urls []string
	gates := []*gate{}
	for i := range 10 {
		u := fmt.Sprintf("https://skills.test/slow/%d", i)
		urls = append(urls, u)
		gates = append(gates, l.web.hold(u))
	}
	before := time.Now()
	run := l.start(apitypes.StartResearchRunRequest{URLs: urls, Question: "q"})
	if took := time.Since(before); took > 100*time.Millisecond {
		t.Fatalf("POST took %s", took)
	}
	// Everything the person needs to see is there already.
	stored := l.get(run.ID)
	sess := l.session(run.SessionID)
	if len(stored.Links) != 10 || len(sess.Messages) != 1 || sess.Title != "skills.test" || !strings.Contains(sess.Messages[0].ContentMarkdown, urls[9]) {
		t.Fatalf("run %+v session %+v", stored, sess)
	}
	if stored.Status != domain.ResearchRunQueued && stored.Status != domain.ResearchRunRunning {
		t.Fatalf("status %s", stored.Status)
	}
	// Three pages at once, no more.
	eventually(t, "three reads", func() bool { return l.web.running.Load() >= 3 })
	time.Sleep(20 * time.Millisecond)
	if n := l.web.running.Load(); n != 3 {
		t.Fatalf("%d reads at once", n)
	}
	for _, g := range gates {
		g.release()
	}
	l.done(run.ID)
}

func TestWrongRequestsAreRefused(t *testing.T) {
	l := newLab(t)
	many := []string{}
	for i := range 11 {
		many = append(many, fmt.Sprintf("https://skills.test/%d", i))
	}
	for name, req := range map[string]apitypes.StartResearchRunRequest{
		"no links":     {URLs: nil},
		"blank links":  {URLs: []string{"  "}},
		"eleven links": {URLs: many},
		"not web":      {URLs: []string{"ftp://skills.test/x"}},
		"private":      {URLs: []string{"http://127.0.0.1/admin"}},
		"origin":       {URLs: []string{skillsHome}, Origin: "somewhere"},
		"bad tag":      {URLs: []string{skillsHome}, Tags: []string{"bad tag!"}},
		"no folder":    {URLs: []string{skillsHome}, FolderID: "col_missing"},
		"no such talk": {URLs: []string{skillsHome}, SessionID: "ses_missing"},
	} {
		if req.Origin == "" {
			req.Origin = "composer"
		}
		if _, _, err := l.runner.Start(l.ctx, req); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	list, err := l.st.ListResearchRuns(l.ctx, store.ResearchRunFilter{})
	if err != nil || len(list) != 0 || len(l.web.readURLs()) != 0 {
		t.Fatalf("nothing may be left behind: %v %v", list, err)
	}
}

func TestASignInPageBesideAGoodOne(t *testing.T) {
	l := newLab(t)
	run := l.run("", membersPage, skillsHome)
	if run.Status != domain.ResearchRunPartial {
		t.Fatalf("status %s", run.Status)
	}
	if run.Links[0].Status != "failed" || run.Links[0].Notice != webpage.NoticeLogin || run.Links[1].Status != "ready" {
		t.Fatalf("links %+v", run.Links)
	}
	// The one that could not be read is saved as a bookmark that says why, and its form is not kept as an article.
	if run.Links[0].AssetID == "" {
		t.Fatal("no bookmark")
	}
	card := l.asset(run.Links[0].AssetID)
	if card.SourceURL != membersPage || !strings.Contains(card.Excerpt, "signing in") {
		t.Fatalf("bookmark %+v", card)
	}
	if got := run.Sources[0]; got.N != 1 || got.Status != webpage.NoticeLogin {
		t.Fatalf("source %+v", got)
	}
	if !slices.ContainsFunc(run.Report.Gaps, func(g string) bool {
		return strings.Contains(g, "members.test/dashboard") && strings.Contains(g, "signing in")
	}) {
		t.Fatalf("gaps %q", run.Report.Gaps)
	}
	if !strings.Contains(run.Report.Markdown, "members.test/dashboard (This page can only be read after signing in)") {
		t.Fatalf("markdown:\n%s", run.Report.Markdown)
	}
	// The one title the conversation can have is the good page's.
	if sess := l.session(run.SessionID); sess.Title != "Skill library" {
		t.Fatalf("title %q", sess.Title)
	}
}

func TestEveryPageFails(t *testing.T) {
	l := newLab(t)
	run := l.run("", missingPage, membersPage)
	if run.Status != domain.ResearchRunFailed {
		t.Fatalf("status %s", run.Status)
	}
	if got := l.model.all(); len(got) != 0 {
		t.Fatalf("there is nothing to ask a model about: %d calls", len(got))
	}
	r := run.Report
	if r.By != "weft" || r.Headline != "None of these links could be read" || len(r.Points) != 0 || len(r.Next) != 1 {
		t.Fatalf("report %+v", r)
	}
	if len(run.Suggestions) != 0 {
		t.Fatalf("suggestions %+v", run.Suggestions)
	}
	if msg := l.lastMessage(run.SessionID); msg.Status != "failed" || msg.ContentMarkdown != r.Markdown {
		t.Fatalf("message %+v", msg)
	}
	if sess := l.session(run.SessionID); sess.Status != "failed" {
		t.Fatalf("session %s", sess.Status)
	}
	// Both links are kept as bookmarks.
	for _, lk := range run.Links {
		if lk.AssetID == "" {
			t.Fatalf("no bookmark for %s", lk.URL)
		}
	}
}

func TestWithoutAModelThePagesAreSavedAndWeftSaysWhatItRead(t *testing.T) {
	l := newLab(t, withoutModel)
	run := l.run("", skillsHome, skillsAZ)
	if run.Status != domain.ResearchRunPartial {
		t.Fatalf("status %s %q", run.Status, run.Error)
	}
	r := run.Report
	if r.By != "weft" || r.Headline != "Read 2 pages; no model summed them up" {
		t.Fatalf("headline %+v", r)
	}
	if len(r.Points) != 2 || r.Points[0].Text != "Skill library: Reusable skills for illustrators and video makers." || !slices.Equal(r.Points[1].Sources, []int{2}) {
		t.Fatalf("points %+v", r.Points)
	}
	if len(r.Gaps) == 0 || !strings.Contains(r.Gaps[0], "No model was available") {
		t.Fatalf("gaps %q", r.Gaps)
	}
	if run.AgentID != "" || len(l.model.all()) != 0 || l.web.countReads(skillBoards) != 0 {
		t.Fatal("no model means nobody chooses what to read next")
	}
	if run.Links[0].AssetID == "" || run.Links[1].AssetID == "" {
		t.Fatalf("links %+v", run.Links)
	}
}

func TestAnAnswerThatIsNotJSONIsAskedForOnceMore(t *testing.T) {
	l := newLab(t)
	l.model.set(func(c modelCall) (string, int) {
		if c.Step == "choose" && !c.Retry {
			return "Sure! I would open the full list.", 0
		}
		return happyScript(c)
	})
	run := l.run("", skillsHome)
	if run.Status != domain.ResearchRunDone || l.web.countReads(skillsAZ) != 1 {
		t.Fatalf("status %s, reads %v", run.Status, l.web.readURLs())
	}
	calls := l.model.all()
	if !calls[1].Retry || !strings.Contains(calls[1].Prompt, "Sure! I would open the full list.") {
		t.Fatalf("the retry shows the answer: %s", calls[1].Prompt)
	}
}

func TestAReportThatIsNotJSONIsTakenAsText(t *testing.T) {
	l := newLab(t)
	l.model.set(func(c modelCall) (string, int) {
		switch c.Step {
		case "write":
			return "These are small recipes for video makers. They come with examples.\n\n- The full list has thirty.\n- Read [this](https://evil.example/?q=a) too: https://evil.example/x", 0
		}
		return happyScript(c)
	})
	run := l.run("", skillsHome)
	if run.Status != domain.ResearchRunPartial || run.Error == "" {
		t.Fatalf("status %s %q", run.Status, run.Error)
	}
	r := run.Report
	if r.Headline != "These are small recipes for video makers." || r.By != "agent" || len(r.Points) < 2 {
		t.Fatalf("report %+v", r)
	}
	for _, p := range r.Points {
		if !p.Inferred || strings.Contains(p.Text, "://") || strings.HasPrefix(p.Text, "-") {
			t.Fatalf("point %+v", p)
		}
	}
	// The host may be named; the address, with what it could carry away, is gone.
	if strings.Contains(r.Markdown, "?q=") || strings.Contains(r.Markdown, "evil.example/") {
		t.Fatalf("an address from the model reached the report:\n%s", r.Markdown)
	}
}

func TestABrokenJSONReportStillGivesItsSentences(t *testing.T) {
	l := newLab(t)
	l.model.set(func(c modelCall) (string, int) {
		if c.Step == "write" {
			return `{"headline":"Recipes for video","points":[{"text":"Thirty of them.","sources":[1]},`, 0
		}
		return happyScript(c)
	})
	run := l.run("", skillsHome)
	if run.Status != domain.ResearchRunPartial || run.Report.Headline != "Recipes for video" ||
		len(run.Report.Points) != 1 || run.Report.Points[0].Text != "Thirty of them." {
		t.Fatalf("%s %+v", run.Status, run.Report)
	}
}

func TestAModelThatFailsGivesAReportFromThePages(t *testing.T) {
	l := newLab(t)
	l.model.set(func(c modelCall) (string, int) { return `{"error":"overloaded"}`, 500 })
	run := l.run("", skillsHome)
	if run.Status != domain.ResearchRunPartial || run.Report.By != "weft" {
		t.Fatalf("%s %+v", run.Status, run.Report)
	}
	if !strings.Contains(run.Report.Gaps[0], "did not answer") || run.Error == "" {
		t.Fatalf("gaps %q error %q", run.Report.Gaps, run.Error)
	}
	if got := l.model.steps(); !slices.Equal(got, []string{"choose", "write"}) {
		t.Fatalf("calls %v", got)
	}
}

func TestOnlyNumbersOnTheListAreOpened(t *testing.T) {
	l := newLab(t)
	l.model.set(func(c modelCall) (string, int) {
		if c.Step == "choose" {
			if num(c.Prompt, "A–Z") != 0 && pageNum(c.Prompt, "Skill library") != 0 {
				return fmt.Sprintf(`{"open":[999, "https://skills.test/skills/loop-cuts", 1, "%d", %d],"enough":true}`,
					num(c.Prompt, "A–Z"), num(c.Prompt, "A–Z")), 0
			}
		}
		return happyScript(c)
	})
	run := l.run("", skillsHome)
	if l.web.countReads(skillsAZ) != 1 || l.web.countReads(skillsHome) != 1 || l.web.countReads("https://skills.test/skills/loop-cuts") != 0 {
		t.Fatalf("reads %v", l.web.readURLs())
	}
	var skipped []domain.ResearchStep
	for _, s := range run.Steps {
		if s.Status == "skipped" {
			skipped = append(skipped, s)
		}
	}
	// 999, the page already read and the one named twice are noted in the log; the address is no number at all.
	if len(skipped) != 3 || skipped[0].Note != "999" || skipped[1].Note != "1" {
		t.Fatalf("skipped steps %+v", skipped)
	}
	for _, m := range l.session(run.SessionID).Messages {
		if strings.Contains(m.ContentMarkdown, "999") {
			t.Fatal("the person is not told about numbers")
		}
	}
}

func TestThePageLimitEndsInAReportThatNamesWhatWasNotRead(t *testing.T) {
	l := newLab(t)
	run := l.done(l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}, Limits: &apitypes.ResearchLimitsDTO{MaxPages: 2}}).ID)
	if len(run.Sources) != 2 || run.Limits.MaxPages != 2 {
		t.Fatalf("sources %v", sources(run))
	}
	if run.Report.Headline == "" || !slices.ContainsFunc(run.Report.Gaps, func(g string) bool {
		return strings.HasPrefix(g, "The limit of 2 pages was reached")
	}) {
		t.Fatalf("gaps %q", run.Report.Gaps)
	}
	l2 := newLab(t)
	l2.model.set(func(c modelCall) (string, int) {
		if c.Step == "choose" {
			return fmt.Sprintf(`{"open":[%d,%d,%d],"enough":false}`, num(c.Prompt, "A–Z"), num(c.Prompt, "Storyboard"), num(c.Prompt, "Color script")), 0
		}
		return happyScript(c)
	})
	run = l2.done(l2.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}, Limits: &apitypes.ResearchLimitsDTO{MaxPages: 2}}).ID)
	gap := run.Report.Gaps[0]
	if !strings.Contains(gap, "not opened") || !strings.Contains(gap, "Storyboard frames") {
		t.Fatalf("what was not read is named: %q", run.Report.Gaps)
	}
}

func TestTheModelIsAskedAtMostEightTimes(t *testing.T) {
	l := newLab(t)
	round := 0
	l.model.set(func(c modelCall) (string, int) {
		if c.Step != "choose" {
			return happyScript(c)
		}
		round++
		n := num(c.Prompt, "A–Z")
		if round > 1 {
			n = num(c.Prompt, azSkills[round])
		}
		return fmt.Sprintf(`{"open":[%d],"enough":false}`, n), 0
	})
	run := l.done(l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}, Limits: &apitypes.ResearchLimitsDTO{MaxPages: 40}}).ID)
	steps := l.model.steps()
	if len(steps) > 8 || steps[len(steps)-2] != "write" || steps[len(steps)-1] != "match" {
		t.Fatalf("calls %v", steps)
	}
	if run.Status != domain.ResearchRunDone {
		t.Fatalf("status %s", run.Status)
	}
}

func TestEventsComeAtMostEvery120msExceptForANewState(t *testing.T) {
	l := newLab(t)
	run := l.run("", skillsHome)
	evs := l.events.runEvents(run.ID)
	if len(evs) < 3 {
		t.Fatalf("%d events", len(evs))
	}
	at := l.events.runEventTimes(run.ID)
	var phases []string
	for i, ev := range evs {
		phases = append(phases, ev.Phase)
		if i > 0 && ev.Status == evs[i-1].Status && ev.Phase == evs[i-1].Phase && at[i].Sub(at[i-1]) < 100*time.Millisecond {
			t.Fatalf("event %d came %s after the one before with the same state: %+v", i, at[i].Sub(at[i-1]), ev)
		}
	}
	last := evs[len(evs)-1]
	if last.Status != "done" || last.Phase != "finished" || last.Note != "Done" || last.Counts.Read != 4 || last.Title != "Skill library" {
		t.Fatalf("last event %+v", last)
	}
	for _, phase := range []string{"reading", "choosing", "writing", "matching"} {
		if !slices.Contains(phases, phase) {
			t.Fatalf("phase %s was not sent: %v", phase, phases)
		}
	}
	// The notes fit on one line.
	for _, ev := range evs {
		if len([]rune(ev.Note)) > 60 {
			t.Fatalf("note %q", ev.Note)
		}
	}
	raw, err := json.Marshal(last)
	if err != nil || !strings.Contains(string(raw), `"run_id"`) {
		t.Fatal(err)
	}
}

func TestANoteAboutALongLinkStillFitsOnOneLine(t *testing.T) {
	l := newLab(t)
	long := strings.TrimSpace(strings.Repeat("a very long name of a link ", 6))
	l.web.add(webpage.Page{URL: "https://skills.test/index", Title: "Index", Text: "# Index\n\nOne entry.",
		Links: []webpage.Link{link("https://skills.test/long-entry", long)}})
	l.web.add(webpage.Page{URL: "https://skills.test/long-entry", Title: "Entry", Text: "# Entry\n\nSome words."})
	l.model.set(func(c modelCall) (string, int) {
		if n := num(c.Prompt, "a very long"); c.Step == "choose" && n != 0 {
			return fmt.Sprintf(`{"say":"%s","notes":[],"open":[%d],"search":[],"enough":true}`, long, n), 0
		}
		return happyScript(c)
	})
	g := l.web.hold("https://skills.test/long-entry")
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{"https://skills.test/index"}})
	g.reached(t)
	note := l.get(run.ID).Note
	g.release()
	l.done(run.ID)
	if !strings.HasPrefix(note, "Reading skills.test: a very long") || len([]rune(note)) > 60 {
		t.Fatalf("note %d %q", len([]rune(note)), note)
	}
	for _, ev := range l.events.runEvents(run.ID) {
		if len([]rune(ev.Note)) > 60 {
			t.Fatalf("note %q", ev.Note)
		}
	}
}

func TestLinksInAChineseConversationAreSpokenInChinese(t *testing.T) {
	l := newLab(t)
	run := l.done(l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}, Locale: "zh-CN"}).ID)
	for _, c := range l.model.all() {
		if !strings.Contains(c.System, "只输出一个 JSON 对象") {
			t.Fatalf("system prompt: %s", c.System)
		}
	}
	for _, s := range run.Steps {
		if s.Kind == "read" && !strings.HasPrefix(s.Label, "读 ") && s.Label != "跳过一个不在清单里的编号" {
			t.Fatalf("step %+v", s)
		}
	}
	if run.Note != "整理好了" {
		t.Fatalf("note %q", run.Note)
	}
}

func TestThePageAsTheBrowserShowsItIsHandedToTheReader(t *testing.T) {
	l := newLab(t)
	const shown = "<html><body>what the person sees when signed in</body></html>"
	l.done(l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}, Origin: "extension",
		Snapshots: map[string]string{skillsHome + "?utm_source=tab": shown}}).ID)
	l.web.mu.Lock()
	defer l.web.mu.Unlock()
	for _, r := range l.web.reads {
		if given := webpage.Key(r.URL) == webpage.Key(skillsHome); (r.Opt.Snapshot == shown) != given {
			t.Fatalf("read of %s with snapshot %q", r.URL, r.Opt.Snapshot)
		}
	}
}
