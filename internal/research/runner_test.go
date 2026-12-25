package research_test

// Watches tell the truth about runs that were cut off or read nothing.

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/research"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webpage"
)

func (l *lab) watchRunner() *research.Runner {
	return research.NewRunner(research.RunnerConfig{Store: l.st, Vault: l.vault, Index: l.idx, ACP: l.acp, Hub: l.hub,
		Fetcher: research.NewFetcherWithReaderForTest(l.web)})
}

func (l *lab) watch(name string, urls ...string) domain.ResearchWatch {
	l.t.Helper()
	w, err := l.st.CreateResearchWatch(l.ctx, domain.ResearchWatch{TargetKind: "topic", TargetID: "top_1", Name: name,
		URLs: urls, Schedule: domain.ResearchScheduleWeekly, Enabled: true})
	if err != nil {
		l.t.Fatal(err)
	}
	return w
}

func (l *lab) watchNow(id string) (domain.ResearchWatch, []domain.ResearchDigest) {
	l.t.Helper()
	w, err := l.st.GetResearchWatch(l.ctx, id)
	if err != nil {
		l.t.Fatal(err)
	}
	digests, _, err := l.st.ListResearchDigests(l.ctx, store.ResearchDigestFilter{WatchID: id})
	if err != nil {
		l.t.Fatal(err)
	}
	return w, digests
}

func TestAWatchThatIsCutOffFailsAndIsDueAgain(t *testing.T) {
	for _, during := range []string{"reading", "writing"} {
		t.Run(during, func(t *testing.T) {
			l := newLab(t)
			w := l.watch("Skills", skillColor)
			var g *gate
			if during == "reading" {
				g = l.web.hold(skillColor)
			} else {
				g = newGate()
				l.model.set(func(c modelCall) (string, int) {
					_ = g.wait(c.ctx)
					return "too late", 0
				})
			}
			ctx, cancel := context.WithCancel(l.ctx)
			defer cancel()
			ended := make(chan error, 1)
			go func() {
				_, err := l.watchRunner().RunWatch(ctx, w.ID, false)
				ended <- err
			}()
			g.reached(t)
			cancel()
			if err := <-ended; !errors.Is(err, context.Canceled) {
				t.Fatalf("error %v", err)
			}
			got, digests := l.watchNow(w.ID)
			if got.LastStatus != domain.ResearchStatusFailed || got.LastError == "" || got.UnreadCount != 0 || len(digests) != 0 {
				t.Fatalf("watch %s %q unread %d, digests %d", got.LastStatus, got.LastError, got.UnreadCount, len(digests))
			}
			due, err := l.st.ListDueResearchWatches(l.ctx, time.Now())
			if err != nil || !slices.ContainsFunc(due, func(d domain.ResearchWatch) bool { return d.ID == w.ID }) {
				t.Fatalf("not due again: %v %+v", err, due)
			}
		})
	}
}

func TestAWatchThatCouldReadNothingFailsAndKeepsTheLastDigest(t *testing.T) {
	l := newLab(t)
	w := l.watch("配色监测", skillColor)
	runner := l.watchRunner()
	first, err := runner.RunWatch(l.ctx, w.ID, true)
	if err != nil {
		t.Fatal(err)
	}

	l.web.add(webpage.Page{URL: skillColor, Notice: webpage.NoticeMissing})
	res, err := runner.RunWatch(l.ctx, w.ID, true)
	var said *domain.APIError
	if !errors.As(err, &said) || said.Message != "监测的页面一个都没读到" || res.Watch.LastStatus != domain.ResearchStatusFailed {
		t.Fatalf("%v %+v", err, res.Watch)
	}
	got, digests := l.watchNow(w.ID)
	if got.LastStatus != domain.ResearchStatusFailed || got.UnreadCount != 1 || len(digests) != 1 || digests[0].ID != first.Digest.ID {
		t.Fatalf("watch %s unread %d, digests %d", got.LastStatus, got.UnreadCount, len(digests))
	}
	if next, err := time.Parse(time.RFC3339Nano, got.NextRunAt); err != nil || !next.After(time.Now().Add(24*time.Hour)) {
		t.Fatalf("it would try again at once: %q", got.NextRunAt)
	}
}

func TestAWatchGivesTheModelSixThousandCharactersOfAPage(t *testing.T) {
	l := newLab(t)
	text := "early-marker " + strings.Repeat("a ", 2400) + "middle-marker " + strings.Repeat("b ", 1200) + "late-marker"
	l.web.add(webpage.Page{URL: skillColor, Title: "A long page", Text: text})
	w := l.watch("Skills", skillColor)
	if _, err := l.watchRunner().RunWatch(l.ctx, w.ID, true); err != nil {
		t.Fatal(err)
	}
	calls := l.model.all()
	if len(calls) != 1 {
		t.Fatalf("%d calls", len(calls))
	}
	p := calls[0].Prompt
	if !strings.Contains(p, "early-marker") || !strings.Contains(p, "middle-marker") || strings.Contains(p, "late-marker") {
		t.Fatalf("the model got %d characters", len(p))
	}
}

func TestANewWatchRunsAtTheNextTick(t *testing.T) {
	l := newLab(t)
	w := l.watch("Skills", skillColor)
	sched := research.NewScheduler(l.st, l.watchRunner(), time.Hour)
	if ran := sched.Tick(l.ctx); ran != 1 {
		t.Fatalf("ran %d", ran)
	}
	if got, digests := l.watchNow(w.ID); got.LastStatus != domain.ResearchStatusSucceeded || len(digests) != 1 {
		t.Fatalf("watch %s, digests %d", got.LastStatus, len(digests))
	}
	if ran := sched.Tick(l.ctx); ran != 0 {
		t.Fatalf("ran again: %d", ran)
	}
}
