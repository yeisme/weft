package research_test

// Watches tell the truth about runs that were cut off or read nothing.

import (
	"context"
	"errors"
	"io"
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

// textOf is what a saved thing holds.
func (l *lab) textOf(id string) string {
	l.t.Helper()
	r, _, _, err := l.vault.OpenAssetContent(l.ctx, id, "original")
	if err != nil {
		l.t.Fatal(err)
	}
	defer r.Close()
	raw, err := io.ReadAll(r)
	if err != nil {
		l.t.Fatal(err)
	}
	return string(raw)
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
	if !errors.As(err, &said) || said.Message != "监测的页面一个都没读到：这个网页已经不存在了" || res.Watch.LastStatus != domain.ResearchStatusFailed ||
		res.Watch.LastError != said.Message {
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

// The page is named by its title and can be opened, whatever its address looks like. One that could not be read says why.
func TestADigestNamesItsPagesInWords(t *testing.T) {
	const wiki, locked = "https://zh.wiki.test/wiki/%E6%A0%85%E6%A0%BC_(%E8%AE%BE%E8%AE%A1)", "https://www.members.test/a"
	l := newLab(t)
	l.model.set(func(modelCall) (string, int) { return "", 500 })
	text := "# 栅格 [设计]\n\n版面先分成**固定的格子**，再放图文。\n\n## 历史\n\n- 1928 年\n- 1950 年代"
	l.web.add(webpage.Page{URL: wiki, Title: "栅格 [设计]", Text: text})
	l.web.add(webpage.Page{URL: locked, Notice: webpage.NoticeLogin})
	w, err := l.st.CreateResearchWatch(l.ctx, domain.ResearchWatch{TargetKind: domain.ResearchTargetTopic, TargetID: "top_x", Name: "排版监测",
		URLs: []string{wiki, locked}, Schedule: domain.ResearchScheduleDaily, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	res, err := l.watchRunner().RunWatch(l.ctx, w.ID, true)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"- **[栅格 (设计)](https://zh.wiki.test/wiki/%E6%A0%85%E6%A0%BC_%28%E8%AE%BE%E8%AE%A1%29)** — ",
		"- [members.test](https://www.members.test/a) — *这个网页要登录后才能看到内容*",
	} {
		if !strings.Contains(res.Digest.SummaryMD, want) {
			t.Errorf("no %q in:\n%s", want, res.Digest.SummaryMD)
		}
	}
	// The saved page reads like the page, and is labelled with its site.
	if len(res.AttachedAssets) != 1 {
		t.Fatalf("%d pages saved", len(res.AttachedAssets))
	}
	saved := res.AttachedAssets[0]
	if got, want := l.textOf(saved.ID), "# 栅格 [设计]\n\nSource: "+wiki+"\n\n版面先分成**固定的格子**，再放图文。\n\n## 历史\n\n- 1928 年\n- 1950 年代\n"; got != want {
		t.Errorf("saved as\n%q\nwant\n%q", got, want)
	}
	if saved.SourceLabel != "zh.wiki.test" {
		t.Errorf("from %q", saved.SourceLabel)
	}
}

// Without a model, a digest still says what is new on a page, not how the page begins.
func TestADigestSaysWhatIsNew(t *testing.T) {
	l := newLab(t)
	l.model.set(func(modelCall) (string, int) { return "", 500 })
	page := func(text string) { l.web.add(webpage.Page{URL: skillColor, Title: "Colour", Text: text}) }
	w := l.watch("配色监测", skillColor)
	run := func() string {
		t.Helper()
		res, err := l.watchRunner().RunWatch(l.ctx, w.ID, true)
		if err != nil {
			t.Fatal(err)
		}
		return strings.Join(res.Digest.DiffHighlights, " | ")
	}
	page("一开始就有的一句话。中间的一句话也一直都在。")
	run()
	page("一开始就有的一句话。这一句是今天刚加上去的。中间的一句话也一直都在。")
	if said := run(); said != "「Colour」内容已更新：这一句是今天刚加上去的。" {
		t.Fatalf("after an addition: %q", said)
	}
	page("一开始就有的一句话。")
	if said := run(); said != "「Colour」删掉了一些内容" {
		t.Fatalf("after a cut: %q", said)
	}
	if said := run(); said != "较上次简报未检测到实质内容变化。" {
		t.Fatalf("without a change: %q", said)
	}
}

// The digest that comes with the samples was written by hand. Comparing the page with it would report news that is none.
func TestTheFirstRealRunAfterASampleComparesWithNothing(t *testing.T) {
	l := newLab(t)
	w := l.watch("Skills", skillColor)
	if _, err := l.st.CreateResearchDigest(l.ctx, domain.ResearchDigest{WatchID: w.ID, TargetKind: string(w.TargetKind), TargetID: w.TargetID, Title: "Sample",
		SummaryMD: "x", Sources: []domain.ResearchSource{{URL: skillColor, Title: "Another title", Excerpt: "other words", Status: "ok"}},
		ProviderMode: domain.ResearchDigestSample}); err != nil {
		t.Fatal(err)
	}
	res, err := l.watchRunner().RunWatch(l.ctx, w.ID, true)
	if err != nil {
		t.Fatal(err)
	}
	if said := strings.Join(res.Digest.DiffHighlights, " | "); !strings.Contains(said, "Initial baseline") || strings.Contains(said, "changed") || strings.Contains(said, "updated") {
		t.Fatalf("said %q", said)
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
