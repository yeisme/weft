package research

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	readsAtOnce   = 3
	opensPerRound = 5
	searchesEach  = 3 // per round
	steerExtra    = 3 * time.Minute
)

var (
	errSteered   = errors.New("the person added something")
	errOutOfTime = errors.New("the time limit was reached")
	errHalted    = errors.New("the run stops")
)

// runState is one run while it works. Only its goroutine touches it, so nothing here is locked.
type runState struct {
	r    *LinkRunner
	j    *job
	wctx context.Context // for writes: a stopped run is still stored
	say  words
	run  domain.ResearchRun
	keep *kept // tags, folder, snapshots and page texts, in memory only
	out  *publisher

	agent    acp.ToolFreeAgent // who chooses and writes; not usable means Weft alone
	system   string
	searcher Searcher
	list     *linkList
	read     map[int]webpage.Page // pages whose text was read, by number
	order    []int                // their numbers, in the order read
	shown    map[int]bool         // pages the Agent has been sent
	notes    []note
	asked    string       // the question as it was when the run began
	added    []string     // what the person added while it ran
	sought   []string     // words the Agent asked to look for
	offered  map[int]bool // links that were offered to it
	steered  bool         // something was added that no prompt has carried yet
	calls    int
	maxCalls int
	searches int
	queried  map[string]bool // queries that were run
	started  time.Time
	deadline time.Time
	hit      limitsHit
	modelErr string // why the model gave nothing, for the run's error

	ownConversation bool   // the run made its conversation and may retitle it
	sessionTitle    string // the title Weft gave it
	titleAt         int    // the link the title came from, 0 for none yet
	ending          bool   // the next write is the end of the run
}

// limitsHit is what a limit or the pages themselves cut off, for the report to say.
type limitsHit struct {
	pages, time, search bool
	skipped             []string // links the Agent asked for when no page was left
	long, scripted      []string
}

func (s *runState) stopping() bool { return s.j.ctx.Err() != nil }

// work runs the phases, then stores the end.
func (s *runState) work() {
	var f *findings
	if !s.stopping() {
		s.begin()
		s.readGiven()
		f = s.investigateAndWrite()
	}
	s.finish(f)
}

// investigateAndWrite goes back to choosing whenever the person adds something, until the library has been shown to the
// Agent. From then on only the report changes: nothing more is read or searched.
func (s *runState) investigateAndWrite() *findings {
	for !s.stopping() {
		s.investigate()
		f := s.writeReport()
		if s.takeSteer() {
			continue
		}
		for f != nil && !s.stopping() {
			s.compare(f)
			if !s.takeSteer() {
				break
			}
			if next := s.rewrite(); next != nil {
				f = next
			}
		}
		return f
	}
	return nil
}

// rewrite writes the report again after a word that came while the library was being compared.
func (s *runState) rewrite() *findings {
	for !s.stopping() && s.mayAsk(1) {
		f := s.writeReport()
		if !s.takeSteer() {
			return f
		}
	}
	return nil
}

func (s *runState) takeSteer() bool {
	steered := s.steered
	s.steered = false
	return steered && !s.stopping()
}

func (s *runState) begin() {
	now := s.r.clock.Now()
	s.started, s.deadline = now, now.Add(time.Duration(s.run.Limits.MaxMinutes)*time.Minute)
	s.change(func(run *domain.ResearchRun) {
		run.Status, run.Phase, run.Note = domain.ResearchRunRunning, domain.ResearchPhaseReading, s.say.starting()
		if run.StartedAt.IsZero() {
			run.StartedAt = now.UTC()
		}
	})
	s.chooseAgent()
	s.system = systemPrompt(s.say.zh)
	s.searcher = s.r.searcherFor(s.j.ctx, s.agent, s.say.zh)
}

// chooseAgent keeps the Agent picked at the start while it can still be used.
func (s *runState) chooseAgent() {
	agents, err := s.r.agents(s.j.ctx)
	if err != nil {
		return
	}
	var wanted []string
	if settings, err := s.r.store.GetResearchSettings(s.j.ctx); err == nil {
		wanted = []string{s.run.AgentID, settings.AgentID}
	}
	agent, ok := PickAgent(agents, wanted...)
	s.agent = agent
	if !ok || agent.ID != s.run.AgentID {
		s.change(func(run *domain.ResearchRun) { run.AgentID, run.ProviderID, run.Model = agent.ID, "", "" })
	}
}

// readGiven reads the pasted links, and on a retry the pages read before whose text is gone, then gathers their links.
func (s *runState) readGiven() {
	var given, again []*knownLink
	for n := 1; n <= len(s.list.all); n++ {
		k := s.list.get(n)
		if k == nil || n > len(s.run.Links) && !s.hadRead(n) {
			continue
		}
		if page, ok := s.keep.page(k.url); ok {
			k.tried = true
			s.remember(n, page)
			s.cardFor(n, page)
			continue
		}
		if n <= len(s.run.Links) {
			given = append(given, k)
		} else {
			again = append(again, k)
		}
	}
	s.fetch(given, true)
	s.fetch(again, false)
	for n := 1; n <= len(s.list.all); n++ {
		if page, ok := s.read[n]; ok {
			s.list.gather(n, page.Links)
		}
	}
}

// cardFor saves a pasted page kept from an earlier attempt that was cut off before its card was made.
func (s *runState) cardFor(n int, page webpage.Page) {
	if n > len(s.run.Links) || s.run.Links[n-1].AssetID != "" {
		return
	}
	if s.stopping() {
		return
	}
	asset, err := s.r.saveCard(s.j.ctx, page, cardWishes{tags: s.keep.tags, folder: s.keep.folder, locale: s.run.Locale})
	if err != nil {
		s.fail(err)
		return
	}
	s.change(func(run *domain.ResearchRun) {
		l := &run.Links[n-1]
		l.AssetID, l.Status, l.Title = asset.ID, "ready", oneLine(page.Title)
	})
}

func (s *runState) hadRead(n int) bool {
	return slices.ContainsFunc(s.run.Sources, func(src domain.ResearchRunSource) bool { return src.N == n && src.Status == "ok" })
}

func (s *runState) remember(n int, page webpage.Page) {
	if _, ok := s.read[n]; !ok {
		s.order = append(s.order, n)
	}
	s.read[n] = page
	if k := s.list.get(n); k != nil {
		s.list.alias(k, page.FinalURL)
	}
}

// fetched is what a reading goroutine hands back: the page and its card, later the icon, and last that it is done.
type fetched struct {
	n       int
	done    bool
	page    webpage.Page
	err     error
	asset   domain.Asset
	saveErr error
	icon    string
}

// fetch reads pages, a few at a time, and records each as it comes in. It returns when all are in, or when the run is
// stopped or out of time: pages still on their way are then left behind, so a slow site cannot hold the run up.
func (s *runState) fetch(targets []*knownLink, given bool) {
	if len(targets) == 0 || s.stopping() {
		return
	}
	ctx, cancel := context.WithCancel(s.j.ctx)
	defer cancel()
	events := make(chan fetched, 3*len(targets))
	slots := make(chan struct{}, readsAtOnce)
	steps := map[int]int{}
	arrived := map[int]bool{}
	wishes := cardWishes{tags: s.keep.tags, folder: s.keep.folder, locale: s.run.Locale}
	for _, k := range targets {
		k.tried = true
		steps[k.n] = s.step("read", s.say.readStep(pageWhat(k.url)), k.url)
		s.change(func(run *domain.ResearchRun) {
			run.Note = s.say.reading(s.describe(k))
			if k.n <= len(run.Links) {
				run.Links[k.n-1].Status = "reading"
			}
		})
		opt := webpage.ReadOptions{Followed: k.n > len(s.run.Links), Snapshot: s.keep.snapshot(k.url)}
		card := given && k.n <= len(s.run.Links)
		s.r.calls.Add(1)
		go s.r.readOne(ctx, s.j, k.n, k.url, opt, card, wishes, slots, events)
	}
	var late <-chan time.Time
	if !given {
		late = s.r.clock.After(s.deadline.Sub(s.r.clock.Now()))
	}
	for pending := len(targets); pending > 0; {
		select {
		case ev := <-events:
			if ev.done {
				pending--
				continue
			}
			s.record(ev, steps[ev.n])
			if ev.icon == "" {
				arrived[ev.n] = true
				if i := slices.IndexFunc(targets, func(k *knownLink) bool { return !arrived[k.n] }); i >= 0 {
					s.change(func(run *domain.ResearchRun) { run.Note = s.say.reading(s.describe(targets[i])) })
				}
			}
		case m := <-s.j.inbox:
			s.hear(m)
		case <-late:
			s.hit.time = true
			for _, i := range steps {
				s.endStep(i, "skipped", s.say.timeUpNote())
			}
			return
		case <-s.j.ctx.Done():
			s.j.settle() // cards being saved are kept
			for {
				select {
				case ev := <-events:
					if !ev.done {
						s.record(ev, steps[ev.n])
					}
				default:
					return
				}
			}
		}
	}
}

// cardWishes is how the pasted links are filed.
type cardWishes struct {
	tags           []string
	folder, locale string
}

// readOne reads one page on its own goroutine. It does not touch the run: it saves the card of a pasted link and reports.
func (r *LinkRunner) readOne(ctx context.Context, j *job, n int, address string, opt webpage.ReadOptions, card bool, wishes cardWishes, slots chan struct{}, out chan<- fetched) {
	defer r.calls.Done()
	defer func() { out <- fetched{n: n, done: true} }()
	select {
	case slots <- struct{}{}:
		defer func() { <-slots }()
	case <-ctx.Done():
		return
	}
	page, err := r.reader.Read(ctx, address, opt)
	if ctx.Err() != nil {
		return
	}
	if !page.OK() {
		page.Title = ""
	}
	ev := fetched{n: n, page: page, err: err}
	if card && err == nil {
		// Stopping waits for this lock, so a card that was saved is always reported.
		j.writing.RLock()
		if ctx.Err() == nil {
			ev.asset, ev.saveErr = r.saveCard(ctx, page, wishes)
			out <- ev
		}
		j.writing.RUnlock()
	} else {
		out <- ev
	}
	if !card || err != nil || ctx.Err() != nil {
		return
	}
	if icon := r.reader.Icon(ctx, page); icon != "" {
		out <- fetched{n: n, icon: icon}
	}
	if ev.saveErr == nil && ev.asset.ID != "" {
		r.setCover(ctx, ev.asset.ID, page)
	}
}

// saveCard keeps a pasted link as a card, or as a bookmark when it could not be read. The cover comes afterwards.
func (r *LinkRunner) saveCard(ctx context.Context, page webpage.Page, wishes cardWishes) (domain.Asset, error) {
	wctx := capture.WithLocale(context.WithoutCancel(ctx), wishes.locale)
	page.CoverURL = ""
	res, err := r.capture.SavePage(wctx, page, apitypes.CaptureURLRequest{Tags: wishes.tags, CollectionID: wishes.folder})
	if err != nil {
		return domain.Asset{}, err
	}
	if res.Deduplicated { // the typed tags and folder go onto the card there already is
		if err := r.fileUnder(wctx, wordsFor(wishes.locale), []string{res.Asset.ID}, wishes.tags, wishes.folder); err != nil {
			return domain.Asset{}, err
		}
	}
	return res.Asset, nil
}

// setCover gives a new card its picture. Without one the card is still saved.
func (r *LinkRunner) setCover(ctx context.Context, assetID string, page webpage.Page) {
	if page.CoverURL == "" {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	img, err := r.reader.Cover(ctx, page)
	if err != nil || img == nil || ctx.Err() != nil {
		return
	}
	_ = r.cfg.Vault.SetCover(ctx, assetID, img)
}

// record takes in one page with its card, or an icon.
func (s *runState) record(ev fetched, step int) {
	k := s.list.get(ev.n)
	given := ev.n <= len(s.run.Links)
	if ev.icon != "" {
		s.change(func(run *domain.ResearchRun) { run.Links[ev.n-1].Icon = ev.icon })
		return
	}
	if ev.saveErr != nil {
		s.fail(ev.saveErr)
		return
	}
	page, notice := ev.page, ev.page.Notice
	if ev.err != nil {
		notice = webpage.NoticeBlocked
	}
	ok := ev.err == nil && page.OK()
	if !ok {
		page.Title = "" // the title of a sign-in form or an error page is not the page's
	}
	source := domain.ResearchRunSource{N: ev.n, URL: k.url, Title: oneLine(page.Title), Site: page.Site, From: k.from,
		Status: "ok", FetchedAt: s.stamp()}
	if ok {
		source.Excerpt = clipRunes(oneLine(webpage.PlainText(page.Text)), 300)
	} else {
		source.Status = notice
	}
	s.change(func(run *domain.ResearchRun) {
		putSource(run, source)
		if !given {
			return
		}
		l := &run.Links[ev.n-1]
		l.Title, l.Status, l.Notice = oneLine(page.Title), "ready", notice
		if page.Host != "" {
			l.Host = page.Host
		}
		if !ok {
			l.Status = "failed"
		}
		if ev.asset.ID != "" {
			l.AssetID = ev.asset.ID
		}
	})
	if !ok {
		chinese, english := webpage.Why(notice)
		s.endStep(step, "failed", s.say.pick(chinese, english))
		return
	}
	s.remember(ev.n, page)
	s.keep.put(k.url, page)
	if notice == webpage.NoticeScript {
		s.hit.scripted = appendOnce(s.hit.scripted, pageWhat(k.url))
	}
	s.endStep(step, "ok", "")
	if given {
		s.entitle(ev.n, page)
	}
}

func putSource(run *domain.ResearchRun, source domain.ResearchRunSource) {
	i, found := slices.BinarySearchFunc(run.Sources, source.N, func(s domain.ResearchRunSource, n int) int { return s.N - n })
	if found {
		run.Sources[i] = source
		return
	}
	run.Sources = slices.Insert(run.Sources, i, source)
}

// entitle names the run, and the conversation it made, after the first pasted page that says its title.
func (s *runState) entitle(n int, page webpage.Page) {
	title := clipRunes(oneLine(page.Title), 80)
	if title == "" || title == page.Host || s.titleAt != 0 && n >= s.titleAt {
		return
	}
	s.titleAt = n
	s.change(func(run *domain.ResearchRun) { run.Title = title })
	if s.ownConversation && !s.stopping() {
		s.r.retitle(s.run.SessionID, s.sessionTitle, title)
		s.sessionTitle = title
	}
}

// describe names what is being read: the site, and what the link to it says when the Agent chose it.
func (s *runState) describe(k *knownLink) string {
	if k.n > len(s.run.Links) && k.text != "" {
		return k.host + s.say.pick(" 的「"+oneLine(k.text)+"」", ": "+oneLine(k.text))
	}
	return pageWhat(k.url)
}

// investigate lets the Agent pick what to read and search, until it says that is enough or a limit is reached.
func (s *runState) investigate() {
	for s.agent.Usable && !s.stopping() {
		if !s.r.clock.Now().Before(s.deadline) {
			s.hit.time = true
			return
		}
		if !s.mayAsk(2) || !s.canDoMore() {
			return
		}
		s.change(func(run *domain.ResearchRun) {
			run.Phase, run.Note = domain.ResearchPhaseChoosing, s.say.deciding()
		})
		prompt, sent := s.choosingPrompt()
		var c choice
		err := s.askJSON(prompt, 2, true, &c)
		switch {
		case errors.Is(err, errSteered):
			s.takeSteer()
			continue
		case errors.Is(err, errOutOfTime):
			s.hit.time = true
			return
		case errors.As(err, new(errNotJSON)):
			return // the report is written from what there is
		case err != nil:
			s.modelErr = domain.RedactSensitiveText(err.Error())
			return
		}
		s.markShown(sent)
		s.takeNotes(c.notes)
		s.tellSay(c.say)
		found := s.look(c.lookFor)
		opened := s.open(c.open)
		searched := s.search(c.search)
		if s.takeSteer() {
			continue
		}
		if c.enough || !opened && !searched && !found {
			return
		}
	}
}

func (s *runState) pagesLeft() int { return max(s.run.Limits.MaxPages-len(s.run.Sources), 0) }

func (s *runState) canSearch() bool {
	return s.searcher != nil && s.searches < s.run.Limits.MaxSearches
}

// canDoMore says there is still something to read or to search for.
func (s *runState) canDoMore() bool {
	shown, _ := s.list.offer(nil, nil, 1)
	if s.pagesLeft() == 0 {
		s.hit.pages = s.hit.pages || len(shown) > 0
		return false
	}
	return len(shown) > 0 || s.canSearch()
}

func (s *runState) markShown(sent []int) {
	for _, n := range sent {
		s.shown[n] = true
	}
}

func (s *runState) takeNotes(notes []note) {
	for _, n := range notes {
		if _, ok := s.read[n.source]; !ok {
			continue // only about pages that were read
		}
		n.text = clipRunes(oneLine(material(n.text)), 400)
		if !slices.Contains(s.notes, n) {
			s.notes = append(s.notes, n)
		}
	}
}

// tellSay shows the Agent's line for the person, short and without addresses or Markdown.
func (s *runState) tellSay(text string) {
	if text = clipRunes(plainWords(text), 60); text != "" {
		s.endStep(s.step("say", text, ""), "ok", "")
	}
}

// open reads the links the Agent named. A number that is not on the list, or was read already, is only noted in the log.
func (s *runState) open(numbers []int) bool {
	var targets []*knownLink
	for _, n := range numbers {
		k := s.list.get(n)
		switch {
		case k == nil || k.tried || slices.Contains(targets, k):
			s.endStep(s.step("read", s.say.skippedStep(), ""), "skipped", strconv.Itoa(n))
		case len(targets) >= s.pagesLeft():
			s.hit.pages = true
			s.hit.skipped = appendOnce(s.hit.skipped, s.describe(k))
		case len(targets) < opensPerRound:
			targets = append(targets, k)
		}
	}
	if len(targets) == 0 || s.stopping() {
		return false
	}
	s.change(func(run *domain.ResearchRun) { run.Phase = domain.ResearchPhaseReading })
	s.fetch(targets, false)
	for _, k := range targets {
		if page, ok := s.read[k.n]; ok {
			s.list.gather(k.n, page.Links)
		}
	}
	return true
}

// search runs the Agent's queries one after another and adds what comes back to the list.
func (s *runState) search(queries []string) bool {
	if len(queries) == 0 || s.stopping() {
		return false
	}
	if s.searcher == nil {
		s.hit.search = true
		return false
	}
	tried := false
	for _, q := range queries[:min(len(queries), searchesEach)] {
		if !s.canSearch() || s.stopping() {
			break
		}
		// Addresses are taken out: a query is words, and it is shown to the person.
		q = clipRunes(plainWords(q), 200)
		if q == "" || s.queried[strings.ToLower(q)] {
			continue
		}
		s.queried[strings.ToLower(q)] = true
		s.searches++
		tried = true
		s.change(func(run *domain.ResearchRun) {
			run.Phase, run.Note = domain.ResearchPhaseSearching, s.say.searching(q)
		})
		step := s.step("search", s.say.searchStep(q), "")
		var cost domain.AgentUsage // written by this call only, read only when it is waited for
		searcher := s.searcher
		if a, ok := searcher.(agentSearch); ok {
			a.cost = &cost
			searcher = a
		}
		hits, err := await(s, true, func(ctx context.Context) ([]Hit, error) { return searcher.Search(ctx, q) })
		switch {
		case errors.Is(err, errSteered) || errors.Is(err, errHalted):
			s.endStep(step, "skipped", "")
			return tried
		case errors.Is(err, errOutOfTime):
			s.hit.time = true
			s.endStep(step, "skipped", s.say.timeUpNote())
			return tried
		case err != nil:
			s.endStep(step, "failed", s.say.searchFailed())
			continue
		}
		s.spent(cost, "", "")
		s.addHits(q, hits)
		s.endStep(step, "ok", "")
	}
	return tried
}

func (s *runState) addHits(query string, hits []Hit) {
	for _, h := range hits {
		u, err := url.Parse(h.URL)
		if err != nil || notWorthOpening(u, h.Title) {
			continue
		}
		text := h.Title
		if text == "" {
			text = h.Snippet
		}
		s.list.add(knownLink{url: h.URL, text: text, host: strings.TrimPrefix(u.Hostname(), "www."), from: "searched", query: query})
	}
}

// hear takes a message from the person: into the conversation and into the question, with a few more minutes to act on it.
func (s *runState) hear(m message) {
	if s.stopping() {
		m.reply <- s.say.alreadyEnded()
		return
	}
	var err error
	if s.run.SessionID != "" {
		_, err = s.r.store.AppendAgentMessage(s.wctx, domain.AgentMessage{SessionID: s.run.SessionID, Role: "user",
			ContentMarkdown: m.text, Status: "done", ProviderMode: "research", RunID: s.run.ID})
	}
	if err == nil {
		s.added = append(s.added, m.text)
		s.steered = true
		if !s.deadline.IsZero() {
			latest := s.started.Add(2 * time.Duration(s.run.Limits.MaxMinutes) * time.Minute)
			if s.deadline = s.deadline.Add(steerExtra); s.deadline.After(latest) {
				s.deadline = latest
			}
		}
		s.maxCalls = min(s.maxCalls+3, 2*modelCalls)
		s.change(func(run *domain.ResearchRun) { run.Question = strings.TrimSpace(run.Question + "\n" + m.text) })
		s.endStep(s.step("steer", s.say.steerStep(m.text), ""), "ok", "")
	}
	m.reply <- err
}

type result[T any] struct {
	v   T
	err error
}

// await runs fn and waits for it, for a word from the person, for the end of the time or for the run to stop. Whatever
// comes first, fn's context ends and it is not waited for, so a slow page or model cannot hold up a stop.
func await[T any](s *runState, timed bool, fn func(context.Context) (T, error)) (T, error) {
	var zero T
	ctx, cancel := context.WithCancel(s.j.ctx)
	defer cancel()
	done := make(chan result[T], 1)
	s.r.calls.Add(1)
	go func() {
		defer s.r.calls.Done()
		v, err := fn(ctx)
		done <- result[T]{v, err}
	}()
	var late <-chan time.Time
	if timed {
		late = s.r.clock.After(s.deadline.Sub(s.r.clock.Now()))
	}
	select {
	case r := <-done:
		if s.stopping() {
			return zero, errHalted
		}
		return r.v, r.err
	case m := <-s.j.inbox:
		s.hear(m)
		return zero, errSteered
	case <-late:
		return zero, errOutOfTime
	case <-s.j.ctx.Done():
		return zero, errHalted
	}
}

// change and changed are the only way a run changes: the result is stored and Studio is told. A run that cannot be stored
// stops and ends as failed.
func (s *runState) change(edit func(*domain.ResearchRun)) { s.changed(-1, edit) }

func (s *runState) changed(step int, edit func(*domain.ResearchRun)) {
	links := slices.Clone(s.run.Links)
	edit(&s.run)
	if s.stopping() && !s.ending {
		return // a stopped run is written once more, at its end, with all of this in it
	}
	s.run.UpdatedAt = s.r.clock.Now().UTC()
	if err := s.r.store.SaveResearchRun(s.wctx, s.run); err != nil {
		s.fail(err)
	}
	var st *apitypes.ResearchStepDTO
	if step >= 0 && step < len(s.run.Steps) {
		dto := stepDTO(s.run.Steps[step])
		st = &dto
	}
	var changedLinks []apitypes.ResearchLinkDTO
	if !slices.Equal(links, s.run.Links) {
		changedLinks = linkDTOs(s.run.Links)
	}
	s.out.update(eventOf(s.run), st, changedLinks)
}

// fail stops a run that cannot be stored. A run that was deleted only stops.
func (s *runState) fail(err error) {
	if apiErr, ok := domain.AsAPIError(err); ok && apiErr.Code == domain.ErrNotFound {
		s.j.cancel(errStopped)
		return
	}
	s.modelErr = domain.RedactSensitiveText(err.Error())
	s.j.cancel(errNotStored)
}

// step adds a line to the log of the run and gives back its place.
func (s *runState) step(kind, label, address string) int {
	i := len(s.run.Steps)
	s.changed(i, func(run *domain.ResearchRun) {
		run.Steps = append(run.Steps, domain.ResearchStep{ID: fmt.Sprintf("stp_%d", i+1), Kind: kind, Label: label, URL: address,
			Status: "running", StartedAt: s.stamp()})
	})
	return i
}

func (s *runState) endStep(i int, status, note string) {
	if i < 0 || i >= len(s.run.Steps) || s.run.Steps[i].Status != "running" {
		return
	}
	s.changed(i, func(run *domain.ResearchRun) {
		st := &run.Steps[i]
		st.Status, st.Note, st.FinishedAt = status, note, s.stamp()
	})
}

func (s *runState) stamp() string { return s.r.clock.Now().UTC().Format(time.RFC3339Nano) }

func appendOnce(list []string, v string) []string {
	if slices.Contains(list, v) {
		return list
	}
	return append(list, v)
}
