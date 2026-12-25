package research_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/research"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

// ---- a clock the tests turn by hand ----

type fakeClock struct {
	mu      sync.Mutex
	now     time.Time
	waiting []fakeTimer
}

type fakeTimer struct {
	at time.Time
	ch chan time.Time
}

func newFakeClock() *fakeClock { return &fakeClock{now: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)} }

func (c *fakeClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *fakeClock) After(d time.Duration) <-chan time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	t := fakeTimer{c.now.Add(d), make(chan time.Time, 1)}
	if d <= 0 {
		t.ch <- c.now
	} else {
		c.waiting = append(c.waiting, t)
	}
	return t.ch
}

func (c *fakeClock) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
	c.waiting = slices.DeleteFunc(c.waiting, func(t fakeTimer) bool {
		if t.at.After(c.now) {
			return false
		}
		t.ch <- c.now
		return true
	})
}

// holdStep makes the first model call of a step wait at a gate; later calls of it are answered at once.
func (l *lab) holdStep(step string) *gate {
	g := newGate()
	var once sync.Once
	l.model.set(func(c modelCall) (string, int) {
		held := false
		if c.Step == step {
			once.Do(func() { held = true })
		}
		if held && g.wait(c.ctx) != nil {
			return "{}", 0 // the caller has gone
		}
		return happyScript(c)
	})
	return g
}

// ---- cancelling ----

// cancelPhases are the moments a run can be stopped in. hold makes the run stop there.
var cancelPhases = []struct {
	phase domain.ResearchPhase
	hold  func(l *lab) (*gate, []string)
}{
	{domain.ResearchPhaseReading, func(l *lab) (*gate, []string) { return l.web.hold(skillsHome), []string{skillsHome} }},
	{domain.ResearchPhaseChoosing, func(l *lab) (*gate, []string) { return l.holdStep("choose"), []string{skillsHome} }},
	{domain.ResearchPhaseSearching, func(l *lab) (*gate, []string) {
		l.useSearchTool()
		l.model.set(searchingScript("loop cuts"))
		g := newGate()
		l.search.gate = g
		return g, []string{skillsHome}
	}},
	{domain.ResearchPhaseWriting, func(l *lab) (*gate, []string) { return l.holdStep("write"), []string{skillsHome} }},
	{domain.ResearchPhaseMatching, func(l *lab) (*gate, []string) { return l.holdStep("match"), []string{skillsHome} }},
}

func TestCancelInEveryPhaseStopsAtOnce(t *testing.T) {
	for _, tc := range cancelPhases {
		t.Run(string(tc.phase), func(t *testing.T) {
			l := newLab(t)
			g, urls := tc.hold(l)
			run := l.start(apitypes.StartResearchRunRequest{URLs: urls})
			g.reached(t)
			if now := l.get(run.ID); now.Phase != tc.phase {
				t.Fatalf("phase %s", now.Phase)
			}
			written := l.watchWrites()
			before := time.Now()
			stopped, err := l.runner.Cancel(l.ctx, run.ID)
			took := time.Since(before)
			if err != nil {
				t.Fatal(err)
			}
			if took > 200*time.Millisecond {
				t.Fatalf("cancel took %s", took)
			}
			if stopped.Status != domain.ResearchRunCancelled || stopped.Phase != domain.ResearchPhaseFinished {
				t.Fatalf("answer %s/%s", stopped.Status, stopped.Phase)
			}
			ended := l.done(run.ID)
			if ended.Status != domain.ResearchRunCancelled || ended.Note != "Stopped" || ended.FinishedAt.IsZero() || ended.ReadAt.IsZero() {
				t.Fatalf("stored %+v", ended)
			}
			for _, s := range ended.Steps {
				if s.Status == "running" {
					t.Fatalf("a step is still running: %+v", s)
				}
			}
			msg := l.lastMessage(run.SessionID)
			if msg.Role != "assistant" || msg.Status != "cancelled" || !strings.HasPrefix(msg.ContentMarkdown, "Stopped") {
				t.Fatalf("message %+v", msg)
			}
			if sess := l.session(run.SessionID); sess.Status != "cancelled" {
				t.Fatalf("session %s", sess.Status)
			}
			if got := l.events.agentStatuses(run.SessionID); got[len(got)-1] != "cancelled" {
				t.Fatalf("agent.status %v", got)
			}
			// Once stopped, a run is written with its final state and nothing else.
			if got := written(); len(got) != 1 || got[0] != "cancelled" {
				t.Fatalf("writes after the stop: %v", got)
			}
			// Nothing of the run goes on either.
			reads, calls, searches := len(l.web.readURLs()), len(l.model.all()), l.search.count()
			updated := l.get(run.ID).UpdatedAt
			g.release()
			time.Sleep(40 * time.Millisecond)
			if len(l.web.readURLs()) != reads || len(l.model.all()) != calls || l.search.count() != searches || !l.get(run.ID).UpdatedAt.Equal(updated) {
				t.Fatalf("work went on: reads %d→%d calls %d→%d", reads, len(l.web.readURLs()), calls, len(l.model.all()))
			}
			if l.runner.Active() != 0 {
				t.Fatal("still active")
			}
		})
	}
}

func TestCancellingKeepsThePagesAlreadySaved(t *testing.T) {
	l := newLab(t)
	g := l.holdStep("write")
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome, skillColor}})
	g.reached(t)
	if _, err := l.runner.Cancel(l.ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	ended := l.done(run.ID)
	for _, lk := range ended.Links {
		if lk.AssetID == "" {
			t.Fatalf("link %+v lost its card", lk)
		}
		l.asset(lk.AssetID)
	}
	if msg := l.lastMessage(run.SessionID); msg.ContentMarkdown != "Stopped; the 2 links are already saved in your library." {
		t.Fatalf("message %q", msg.ContentMarkdown)
	}
	// A second cancel changes nothing.
	again, err := l.runner.Cancel(l.ctx, run.ID)
	if err != nil || again.Status != domain.ResearchRunCancelled {
		t.Fatalf("%+v %v", again, err)
	}
}

func TestCancelAQueuedRun(t *testing.T) {
	l := newLab(t)
	a, b := l.web.hold("https://skills.test/a"), l.web.hold("https://skills.test/b")
	l.start(apitypes.StartResearchRunRequest{URLs: []string{"https://skills.test/a"}})
	l.start(apitypes.StartResearchRunRequest{URLs: []string{"https://skills.test/b"}})
	a.reached(t)
	b.reached(t)
	third := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}})
	if third.Note != "Starts when the runs ahead are done" {
		t.Fatalf("note %q", third.Note)
	}
	if _, err := l.runner.Cancel(l.ctx, third.ID); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the queued run to end", func() bool { return l.get(third.ID).Status == domain.ResearchRunCancelled })
	if l.web.countReads(skillsHome) != 0 {
		t.Fatal("a run that never started read something")
	}
	a.release()
	b.release()
}

func TestTwoRunsWorkAtOnceAndAThirdWaits(t *testing.T) {
	l := newLab(t)
	var gates []*gate
	var runs []domain.ResearchRun
	for i := range 3 {
		u := fmt.Sprintf("https://skills.test/job/%d", i)
		l.web.add(webpage.Page{URL: u, Title: fmt.Sprintf("Job %d", i), Text: "# Job\n\nSomething to read."})
		gates = append(gates, l.web.hold(u))
		runs = append(runs, l.start(apitypes.StartResearchRunRequest{URLs: []string{u}}))
	}
	gates[0].reached(t)
	gates[1].reached(t)
	time.Sleep(30 * time.Millisecond)
	if third := l.get(runs[2].ID); third.Status != domain.ResearchRunQueued || third.Phase != domain.ResearchPhaseQueued {
		t.Fatalf("third %s/%s", third.Status, third.Phase)
	}
	if l.web.countReads("https://skills.test/job/2") != 0 || l.runner.Active() != 3 {
		t.Fatalf("active %d", l.runner.Active())
	}
	gates[0].release()
	gates[2].reached(t) // the place goes to the one that waited
	gates[1].release()
	gates[2].release()
	for _, r := range runs {
		if got := l.done(r.ID); got.Status != domain.ResearchRunDone && got.Status != domain.ResearchRunPartial {
			t.Fatalf("%s", got.Status)
		}
	}
}

// ---- steering ----

func TestASteerInTheMiddleChangesDirectionAndKeepsWhatWasRead(t *testing.T) {
	l := newLab(t)
	g := l.holdStep("choose")
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}, Question: "what is here"})
	g.reached(t)
	before := time.Now()
	after, err := l.runner.Steer(l.ctx, run.ID, "only the free ones, please")
	if err != nil {
		t.Fatal(err)
	}
	if time.Since(before) > 200*time.Millisecond {
		t.Fatal("steering waits for the model")
	}
	if !strings.Contains(after.Question, "only the free ones, please") {
		t.Fatalf("question %q", after.Question)
	}
	g.release()
	ended := l.done(run.ID)
	if ended.Status != domain.ResearchRunDone {
		t.Fatalf("%s %v", ended.Status, labels(ended))
	}
	if l.web.countReads(skillsHome) != 1 {
		t.Fatalf("read again: %v", l.web.readURLs())
	}
	calls := l.model.all()
	if !strings.Contains(calls[1].Prompt, "only the free ones, please") || !strings.Contains(calls[1].Prompt, "takes priority") {
		t.Fatalf("the next prompt does not carry the words:\n%s", calls[1].Prompt)
	}
	for _, c := range calls[2:] {
		if c.Step != "match" && !strings.Contains(c.Prompt, "only the free ones") {
			t.Fatalf("%s prompt lost the words:\n%s", c.Step, c.Prompt)
		}
	}
	if !slices.ContainsFunc(ended.Steps, func(s domain.ResearchStep) bool {
		return s.Kind == "steer" && s.Label == "You added: only the free ones, please"
	}) {
		t.Fatalf("steps %v", labels(ended))
	}
	msgs := l.session(run.SessionID).Messages
	if len(msgs) != 3 || msgs[1].Role != "user" || msgs[1].ContentMarkdown != "only the free ones, please" {
		t.Fatalf("conversation %+v", msgs)
	}
	// Once it has ended there is nothing to steer.
	if _, err := l.runner.Steer(l.ctx, run.ID, "more"); !isCode(err, domain.ErrPreconditionRequired) {
		t.Fatalf("%v", err)
	}
	if _, handled, err := l.runner.SteerSession(l.ctx, run.SessionID, "more"); handled || err != nil {
		t.Fatalf("the conversation has no open run: %v %v", handled, err)
	}
}

func TestASteerWhileWritingGoesBackToReading(t *testing.T) {
	l := newLab(t)
	g := l.holdStep("write")
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}})
	g.reached(t)
	if _, err := l.runner.Steer(l.ctx, run.ID, "also look at the blog"); err != nil {
		t.Fatal(err)
	}
	blog := 0
	l.model.set(func(c modelCall) (string, int) {
		if c.Step == "choose" && blog == 0 {
			blog = num(c.Prompt, "blog")
			return fmt.Sprintf(`{"open":[%d],"enough":true}`, blog), 0
		}
		return happyScript(c)
	})
	ended := l.done(run.ID)
	if ended.Status != domain.ResearchRunDone || l.web.countReads(skillsBlog) != 1 {
		t.Fatalf("%s, blog reads %d, %v", ended.Status, l.web.countReads(skillsBlog), labels(ended))
	}
}

// What the Agent learns about the library stays out of reach of anything it could send away: after the comparison only the
// report changes.
func TestASteerWhileComparingRewritesWithoutReadingMore(t *testing.T) {
	l := newLab(t)
	l.addAsset("Storyboard notes Zanzibar", "Panel layouts for short films.", "storyboard")
	g := l.holdStep("match")
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}})
	g.reached(t)
	reads := len(l.web.readURLs())
	if _, err := l.runner.Steer(l.ctx, run.ID, "say it shorter"); err != nil {
		t.Fatal(err)
	}
	ended := l.done(run.ID)
	if ended.Status != domain.ResearchRunDone || len(l.web.readURLs()) != reads {
		t.Fatalf("%s, %d reads after %d", ended.Status, len(l.web.readURLs()), reads)
	}
	steps := l.model.steps()
	if !slices.Equal(steps[len(steps)-3:], []string{"match", "write", "match"}) {
		t.Fatalf("calls %v", steps)
	}
	rewrite := l.model.all()[len(steps)-2].Prompt
	if !strings.Contains(rewrite, "say it shorter") || strings.Contains(rewrite, "Zanzibar") {
		t.Fatalf("the rewrite:\n%s", rewrite)
	}
}

// ---- the time limit ----

func TestTheTimeLimitEndsInAReport(t *testing.T) {
	l := newLab(t)
	clock := newFakeClock()
	research.SetLinkClock(l.runner, clock)
	g := l.web.hold(skillsAZ)
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}, Limits: &apitypes.ResearchLimitsDTO{MaxMinutes: 5}})
	g.reached(t)
	clock.advance(6 * time.Minute)
	ended := l.done(run.ID)
	if ended.Status != domain.ResearchRunPartial || ended.Report.Headline == "" {
		t.Fatalf("%s %+v", ended.Status, ended.Report)
	}
	if !slices.ContainsFunc(ended.Report.Gaps, func(s string) bool { return strings.HasPrefix(s, "Time ran out") }) {
		t.Fatalf("gaps %q", ended.Report.Gaps)
	}
	if !slices.ContainsFunc(ended.Steps, func(s domain.ResearchStep) bool { return s.Status == "skipped" && s.Note == "Out of time" }) {
		t.Fatalf("steps %v", labels(ended))
	}
}

func TestAWordFromThePersonBuysThreeMoreMinutes(t *testing.T) {
	l := newLab(t)
	clock := newFakeClock()
	research.SetLinkClock(l.runner, clock)
	g := l.holdStep("choose")
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}, Limits: &apitypes.ResearchLimitsDTO{MaxMinutes: 2}})
	g.reached(t)
	clock.advance(90 * time.Second)
	again := l.holdStep("choose")
	if _, err := l.runner.Steer(l.ctx, run.ID, "keep going"); err != nil {
		t.Fatal(err)
	}
	again.reached(t)
	clock.advance(2 * time.Minute) // 3.5 minutes in; the run may take 2 + 2 more, the most a word can add
	if l.get(run.ID).Phase != domain.ResearchPhaseChoosing {
		t.Fatalf("phase %s", l.get(run.ID).Phase)
	}
	clock.advance(time.Minute)
	ended := l.done(run.ID)
	if !slices.ContainsFunc(ended.Report.Gaps, func(s string) bool { return strings.HasPrefix(s, "Time ran out") }) {
		t.Fatalf("gaps %q", ended.Report.Gaps)
	}
}

// ---- restart, retry, delete ----

func TestCloseInEveryPhaseLeavesTheRunInterrupted(t *testing.T) {
	for _, tc := range cancelPhases {
		t.Run(string(tc.phase), func(t *testing.T) {
			l := newLab(t)
			g, urls := tc.hold(l)
			run := l.start(apitypes.StartResearchRunRequest{URLs: urls})
			g.reached(t)
			l.runner.Close()
			g.release()
			got := l.get(run.ID)
			if got.Status != domain.ResearchRunInterrupted || got.Phase != domain.ResearchPhaseFinished || !strings.HasPrefix(got.Error, "Weft closed") {
				t.Fatalf("%s/%s %q", got.Status, got.Phase, got.Error)
			}
			if msg := l.lastMessage(run.SessionID); msg.Status != "interrupted" || !strings.HasPrefix(msg.ContentMarkdown, "Weft closed") {
				t.Fatalf("message %+v", msg)
			}
			if sess := l.session(run.SessionID); sess.Status != "failed" {
				t.Fatalf("session %s", sess.Status)
			}
		})
	}
}

func TestRecoverClosesRunsThatWereCutOff(t *testing.T) {
	for _, phase := range []domain.ResearchPhase{domain.ResearchPhaseQueued, domain.ResearchPhaseReading, domain.ResearchPhaseChoosing,
		domain.ResearchPhaseSearching, domain.ResearchPhaseWriting, domain.ResearchPhaseMatching} {
		t.Run(string(phase), func(t *testing.T) {
			l := newLab(t)
			sess, err := l.st.CreateAgentSession(l.ctx, domain.AgentSession{Title: "skills.test", Status: "running", Locale: "zh-CN"})
			if err != nil {
				t.Fatal(err)
			}
			status := domain.ResearchRunRunning
			if phase == domain.ResearchPhaseQueued {
				status = domain.ResearchRunQueued
			}
			run, err := l.st.CreateResearchRun(l.ctx, domain.ResearchRun{SessionID: sess.ID, Origin: "composer", Locale: "zh-CN",
				Status: status, Phase: phase,
				Steps: []domain.ResearchStep{{ID: "stp_1", Kind: "read", Label: "读", Status: "running"}},
				Links: []domain.ResearchLink{{URL: skillsHome, Host: "skills.test", Status: "reading"}}})
			if err != nil {
				t.Fatal(err)
			}
			if err := l.runner.Recover(l.ctx); err != nil {
				t.Fatal(err)
			}
			got := l.get(run.ID)
			if got.Status != domain.ResearchRunInterrupted || got.Steps[0].Status != "skipped" || got.Links[0].Status != "waiting" || got.Note != "Weft 关闭时中断了" {
				t.Fatalf("%+v", got)
			}
			msgs := l.session(sess.ID).Messages
			if len(msgs) != 1 || msgs[0].Status != "interrupted" || !strings.HasPrefix(msgs[0].ContentMarkdown, "Weft 关闭时") {
				t.Fatalf("messages %+v", msgs)
			}
			// Twice changes nothing more.
			if err := l.runner.Recover(l.ctx); err != nil {
				t.Fatal(err)
			}
			if len(l.session(sess.ID).Messages) != 1 {
				t.Fatal("a second message")
			}
		})
	}
}

func TestRecoverAlsoFailsWatchRunsThatWereCutOff(t *testing.T) {
	l := newLab(t)
	w, err := l.st.CreateResearchWatch(l.ctx, domain.ResearchWatch{TargetKind: "topic", TargetID: "top_1", Name: "n", URLs: []string{skillsHome}, Schedule: "daily", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	if err := l.st.MarkResearchWatchStatus(l.ctx, w.ID, domain.ResearchStatusRunning, "", "", "", 0); err != nil {
		t.Fatal(err)
	}
	if err := l.runner.Recover(l.ctx); err != nil {
		t.Fatal(err)
	}
	if got, _ := l.st.GetResearchWatch(l.ctx, w.ID); got.LastStatus != domain.ResearchStatusFailed {
		t.Fatalf("%s", got.LastStatus)
	}
}

func TestRetryAfterARestartReadsOnlyWhatIsMissingAndSavesNoCardTwice(t *testing.T) {
	l := newLab(t)
	g := l.holdStep("write")
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}})
	g.reached(t)
	l.runner.Close()
	g.release()
	cards := l.cardsFor(skillsHome)
	if len(cards) != 1 {
		t.Fatalf("cards %d", len(cards))
	}

	fresh := l.newRunner() // as after a restart: nothing is in memory
	if err := fresh.Recover(l.ctx); err != nil {
		t.Fatal(err)
	}
	l.runner = fresh
	l.model.set(happyScript)
	again, err := fresh.Retry(l.ctx, run.ID)
	if err != nil {
		t.Fatal(err)
	}
	if again.ID != run.ID || again.SessionID != run.SessionID {
		t.Fatalf("%+v", again)
	}
	ended := l.done(run.ID)
	if ended.Status != domain.ResearchRunDone || ended.Report.Headline == "" {
		t.Fatalf("%s %v", ended.Status, labels(ended))
	}
	if got := l.cardsFor(skillsHome); len(got) != 1 || got[0] != ended.Links[0].AssetID {
		t.Fatalf("cards %v, link %+v", got, ended.Links[0])
	}
	if sess := l.session(run.SessionID); sess.Status != "completed" || len(sess.Messages) != 3 {
		t.Fatalf("conversation %s %d", sess.Status, len(sess.Messages))
	}
}

func TestRetryAfterConnectingAModelUsesThePagesAlreadyRead(t *testing.T) {
	l := newLab(t, withoutModel)
	run := l.run("", skillsHome)
	if run.Status != domain.ResearchRunPartial || run.Report.By != "weft" {
		t.Fatalf("%s", run.Status)
	}
	l.connectModel()
	if _, err := l.runner.Retry(l.ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	ended := l.done(run.ID)
	if ended.Status != domain.ResearchRunDone || ended.Report.By != "agent" {
		t.Fatalf("%s %+v", ended.Status, ended.Report)
	}
	if l.web.countReads(skillsHome) != 1 {
		t.Fatalf("read again: %v", l.web.readURLs())
	}
	if len(l.cardsFor(skillsHome)) != 1 {
		t.Fatal("the card was saved twice")
	}
	// A finished run is not run again.
	if _, err := l.runner.Retry(l.ctx, run.ID); !isCode(err, domain.ErrPreconditionRequired) {
		t.Fatalf("%v", err)
	}
}

func TestDeleteStopsAnOpenRunAndKeepsTheCards(t *testing.T) {
	l := newLab(t)
	g := l.holdStep("write")
	run := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}})
	g.reached(t)
	if err := l.runner.Delete(l.ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := l.st.GetResearchRun(l.ctx, run.ID); !isCode(err, domain.ErrNotFound) {
		t.Fatalf("%v", err)
	}
	if len(l.cardsFor(skillsHome)) != 1 || l.runner.Active() != 0 {
		t.Fatal("the card stays and nothing works on")
	}
	if err := l.runner.Delete(l.ctx, run.ID); !isCode(err, domain.ErrNotFound) {
		t.Fatalf("%v", err)
	}
	g.release()
}

func TestARunThatCannotBeStoredEndsAsFailed(t *testing.T) {
	l := newLab(t)
	// The store breaks when the run gets to writing its report.
	if _, err := l.st.DB().ExecContext(l.ctx, `CREATE TRIGGER no_room BEFORE UPDATE ON research_runs WHEN NEW.phase='writing' BEGIN SELECT RAISE(FAIL, 'no space left'); END`); err != nil {
		t.Fatal(err)
	}
	run := l.run("", skillsHome)
	if run.Status != domain.ResearchRunFailed || !strings.Contains(run.Error, "no space left") {
		t.Fatalf("%s %q", run.Status, run.Error)
	}
	if got := l.model.steps(); slices.Contains(got, "write") || slices.Contains(got, "match") {
		t.Fatalf("it went on: %v", got)
	}
	if msg := l.lastMessage(run.SessionID); msg.ContentMarkdown != "The progress of this research could not be saved, so it stopped." {
		t.Fatalf("%q", msg.ContentMarkdown)
	}
}

// ---- conversations and filing ----

func TestABusyConversationGetsTheRunInANewOne(t *testing.T) {
	l := newLab(t)
	mine, err := l.st.CreateAgentSession(l.ctx, domain.AgentSession{Title: "Sketching", Status: "idle", Locale: "en"})
	if err != nil {
		t.Fatal(err)
	}
	g := l.web.hold(skillColor)
	first := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillColor}, SessionID: mine.ID})
	if first.SessionID != mine.ID {
		t.Fatalf("%s", first.SessionID)
	}
	g.reached(t)
	second := l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome}, SessionID: mine.ID})
	if second.SessionID == mine.ID || second.SessionID == "" {
		t.Fatalf("two runs share a conversation: %s", second.SessionID)
	}
	g.release()
	l.done(first.ID)
	l.done(second.ID)
	if got := l.session(mine.ID); got.Title != "Sketching" {
		t.Fatalf("a conversation the person has is not renamed: %q", got.Title)
	}
	if got := l.session(second.SessionID); got.Title != "Skill library" {
		t.Fatalf("%q", got.Title)
	}
}

func TestTheTagsAndFolderTypedGoOntoTheCards(t *testing.T) {
	l := newLab(t)
	folder, err := l.st.CreateCollection(l.ctx, domain.Collection{Name: "Reading", Kind: domain.CollectionFolder})
	if err != nil {
		t.Fatal(err)
	}
	old := l.addAsset("Old clip", "saved earlier")
	if _, err := l.st.DB().ExecContext(l.ctx, `UPDATE assets SET source_url=? WHERE id=?`, skillColor, old.ID); err != nil {
		t.Fatal(err)
	}
	run := l.done(l.start(apitypes.StartResearchRunRequest{URLs: []string{skillsHome, skillColor}, Tags: []string{"inbox-x", "video"}, FolderID: folder.ID}).ID)
	if run.Links[1].AssetID != old.ID {
		t.Fatalf("the same address is not saved twice: %+v", run.Links[1])
	}
	for _, lk := range run.Links {
		a := l.asset(lk.AssetID)
		var tags []string
		for _, tg := range a.Tags {
			tags = append(tags, tg.Key())
		}
		if !slices.Contains(tags, "inbox-x") || !slices.Contains(tags, "video") || !slices.Contains(a.CollectionIDs, folder.ID) {
			t.Fatalf("%s: tags %v folders %v", lk.URL, tags, a.CollectionIDs)
		}
	}
}

// ---- helpers ----

func isCode(err error, code domain.ErrorCode) bool {
	var api *domain.APIError
	return errors.As(err, &api) && api.Code == code
}

// watchWrites records the status of every run written from now on; the returned function lists them.
func (l *lab) watchWrites() func() []string {
	l.t.Helper()
	for _, stmt := range []string{`CREATE TABLE IF NOT EXISTS test_writes(status TEXT)`,
		`CREATE TRIGGER IF NOT EXISTS test_log_writes AFTER UPDATE OF status ON research_runs BEGIN INSERT INTO test_writes VALUES (NEW.status); END`} {
		if _, err := l.st.DB().ExecContext(l.ctx, stmt); err != nil {
			l.t.Fatal(err)
		}
	}
	return func() []string {
		l.t.Helper()
		rows, err := l.st.DB().QueryContext(l.ctx, `SELECT status FROM test_writes`)
		if err != nil {
			l.t.Fatal(err)
		}
		defer rows.Close()
		var out []string
		for rows.Next() {
			var status string
			if err := rows.Scan(&status); err != nil {
				l.t.Fatal(err)
			}
			out = append(out, status)
		}
		return out
	}
}

// cardsFor lists the cards of an address.
func (l *lab) cardsFor(address string) []string {
	l.t.Helper()
	rows, err := l.st.DB().QueryContext(context.Background(), `SELECT id FROM assets WHERE deleted_at IS NULL AND source_url=?`, address)
	if err != nil {
		l.t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			l.t.Fatal(err)
		}
		out = append(out, id)
	}
	return out
}
