package research

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/mcpclient"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	runsAtOnce = 2
	maxLinks   = 10
	maxPasted  = 50 // addresses in one request, duplicates included
	keptRuns   = 8  // runs whose pages stay in memory for a retry
)

// Why a run's context ended.
var (
	errStopped   = errors.New("stopped by the person")
	errClosing   = errors.New("Weft is closing")
	errNotStored = errors.New("the run could not be stored")
)

// LinkRunner carries out research started from pasted links. See openspec/changes/link-research/design.md.
//
// One goroutine owns one run; everybody else sends it a message or ends its context.
type LinkRunner struct {
	cfg     LinkRunnerConfig
	store   *store.Store
	reader  webpage.Reader
	capture *capture.Service
	clock   runClock

	mu     sync.Mutex
	jobs   map[string]*job
	order  []string      // jobs that wait for a place, oldest first
	moved  chan struct{} // closed and made anew when a place or the head of the queue changes
	free   int
	closed bool
	wg     sync.WaitGroup // the run goroutines
	calls  sync.WaitGroup // reads and model calls, abandoned ones included
	kept   map[string]*kept
	keptBy []string // the ids of kept, oldest first
	bg     context.Context
	stopBg context.CancelFunc

	edit sync.Mutex // one change to suggestions, and to the pages of saved cards, at a time
}

type LinkRunnerConfig struct {
	Vault   *ingest.Service
	Capture *capture.Service
	Index   *index.Engine
	ACP     *acp.Manager
	MCP     *mcpclient.Manager
	Hub     events.Publisher
	Reader  webpage.Reader // nil: webpage.New
}

// runClock is how a run tells the time. Tests turn it by hand.
type runClock interface {
	Now() time.Time
	After(time.Duration) <-chan time.Time
}

type systemClock struct{}

func (systemClock) Now() time.Time { return time.Now() }

func (systemClock) After(d time.Duration) <-chan time.Time { return time.After(max(d, 0)) }

// job is a run that waits or works.
type job struct {
	id, sessionID string
	say           words // the language of the run
	ctx           context.Context
	cancel        context.CancelCauseFunc
	inbox         chan message
	done          chan struct{}
	writing       sync.RWMutex // held while a card is saved, which stopping waits for
}

func newJob(parent context.Context, run domain.ResearchRun) *job {
	ctx, cancel := context.WithCancelCause(parent)
	return &job{id: run.ID, sessionID: run.SessionID, say: wordsFor(run.Locale), ctx: ctx, cancel: cancel,
		inbox: make(chan message), done: make(chan struct{})}
}

// settle returns when no card is being saved any more.
func (j *job) settle() {
	j.writing.Lock()
	defer j.writing.Unlock()
}

// message is a word from the person to a run.
type message struct {
	text  string
	reply chan error
}

// kept is what a run holds only in memory: what was asked for the cards, and the pages read.
type kept struct {
	mu           sync.Mutex
	tags         []string
	folder       string
	ownSession   bool
	sessionTitle string
	snapshots    map[string]string // by Key
	pages        map[string]webpage.Page
}

func (k *kept) page(address string) (webpage.Page, bool) {
	k.mu.Lock()
	defer k.mu.Unlock()
	p, ok := k.pages[webpage.Key(address)]
	return p, ok
}

func (k *kept) put(address string, p webpage.Page) {
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.pages == nil {
		k.pages = map[string]webpage.Page{}
	}
	k.pages[webpage.Key(address)] = p
}

func (k *kept) snapshot(address string) string { return k.snapshots[webpage.Key(address)] }

// NewLinkRunner reads pages with the reader of cfg, otherwise with the capture service's, so that the pace of requests
// and what robots.txt files said are kept once.
func NewLinkRunner(cfg LinkRunnerConfig) *LinkRunner {
	if cfg.Reader == nil && cfg.Capture != nil {
		cfg.Reader = cfg.Capture.Reader()
	}
	if cfg.Reader == nil {
		cfg.Reader = webpage.New(webpage.Options{})
	}
	r := &LinkRunner{cfg: cfg, reader: cfg.Reader, capture: cfg.Capture, clock: systemClock{},
		jobs: map[string]*job{}, moved: make(chan struct{}), free: runsAtOnce, kept: map[string]*kept{}}
	if cfg.Vault != nil {
		r.store = cfg.Vault.Store()
		if r.capture == nil {
			r.capture = capture.NewServiceWithReader(cfg.Vault, cfg.Reader)
		}
	}
	r.bg, r.stopBg = context.WithCancel(context.Background())
	return r
}

func (r *LinkRunner) unavailable() error {
	if r == nil || r.store == nil || r.store.ReadOnly() {
		return domain.NewError(domain.ErrDaemonRequired, "research from links is not available")
	}
	return nil
}

// Recover marks runs that were cut off by the last stop as interrupted. Called once, before the first request. It also
// closes watch runs the stop cut off.
func (r *LinkRunner) Recover(ctx context.Context) error {
	if r.unavailable() != nil {
		return nil
	}
	if err := r.store.FailRunningResearchWatches(ctx, "interrupted"); err != nil {
		return err
	}
	open, err := r.store.OpenResearchRuns(ctx)
	if err != nil {
		return err
	}
	for _, run := range open {
		r.mu.Lock()
		working := r.jobs[run.ID] != nil
		r.mu.Unlock()
		if working {
			continue
		}
		if err := r.abandon(ctx, run, domain.ResearchRunInterrupted); err != nil {
			return err
		}
	}
	return nil
}

// abandon closes a run that nobody works on: one the last stop cut off, or one the person stops that was left open.
func (r *LinkRunner) abandon(ctx context.Context, run domain.ResearchRun, status domain.ResearchRunState) error {
	say := wordsFor(run.Locale)
	message := say.interrupted()
	run.Status, run.Phase, run.Note, run.Error = status, domain.ResearchPhaseFinished, say.ended(string(status)), message
	if status == domain.ResearchRunCancelled {
		message, run.Error = say.cancelled(savedLinks(run)), ""
	}
	run.FinishedAt = r.clock.Now().UTC()
	stamp := run.FinishedAt.Format(time.RFC3339Nano)
	for i := range run.Steps {
		if run.Steps[i].Status == "running" {
			run.Steps[i].Status, run.Steps[i].FinishedAt = "skipped", stamp
		}
	}
	run.Links = stoppedLinks(run.Links)
	err := errors.Join(r.conclude(run, message), r.store.SaveResearchRun(ctx, run))
	if err == nil {
		r.publish(run)
		r.publishStatus(run, "", sessionStatus(status))
	}
	return err
}

// Start stores a run with its links and returns before anything is read. merged counts links that were there twice.
func (r *LinkRunner) Start(ctx context.Context, req apitypes.StartResearchRunRequest) (run domain.ResearchRun, merged int, err error) {
	if err := r.unavailable(); err != nil {
		return domain.ResearchRun{}, 0, err
	}
	locale := strings.TrimSpace(req.Locale)
	if locale == "" {
		locale = "zh-CN"
	}
	say := wordsFor(locale)
	links, merged, err := linksOf(req.URLs, say)
	if err != nil {
		return domain.ResearchRun{}, 0, err
	}
	origin := domain.ResearchOrigin(req.Origin)
	if req.Origin == "" {
		origin = domain.ResearchFromComposer
	}
	if !origin.Valid() {
		return domain.ResearchRun{}, 0, domain.NewError(domain.ErrInvalidArgument, "origin must be composer, library, capture, extension or cli")
	}
	settings, err := r.store.GetResearchSettings(ctx)
	if err != nil {
		return domain.ResearchRun{}, 0, err
	}
	run = domain.ResearchRun{ID: store.NewResearchRunID(), Origin: origin, Question: strings.TrimSpace(req.Question),
		Locale: locale, Status: domain.ResearchRunQueued, Phase: domain.ResearchPhaseQueued,
		Limits: limitsOf(settings.Limits, req.Limits), Links: links, Note: say.starting()}
	r.mu.Lock()
	closed, busy := r.closed, r.free == 0 || len(r.order) > 0
	r.mu.Unlock()
	if closed {
		return domain.ResearchRun{}, 0, domain.NewError(domain.ErrDaemonRequired, "Weft is closing")
	}
	if busy {
		run.Note = say.waiting()
	}
	run.AgentID, run.ProviderID, run.Model = r.chosenFor(ctx, req, settings)
	memory := &kept{tags: slices.Clone(req.Tags), folder: strings.TrimSpace(req.FolderID), snapshots: map[string]string{}}
	for address, html := range req.Snapshots {
		memory.snapshots[webpage.Key(address)] = html
	}
	if err := r.checkWishes(ctx, memory, say); err != nil {
		return domain.ResearchRun{}, 0, err
	}
	if err := r.knownCards(ctx, run.Links); err != nil {
		return domain.ResearchRun{}, 0, err
	}
	if run.SessionID, err = r.openConversation(ctx, strings.TrimSpace(req.SessionID), run, memory); err != nil {
		return domain.ResearchRun{}, 0, err
	}
	if err := r.setSessionStatus(ctx, run.SessionID, "running"); err != nil {
		return domain.ResearchRun{}, 0, err
	}
	if run, err = r.store.CreateResearchRun(ctx, run); err != nil {
		return domain.ResearchRun{}, 0, err
	}
	if _, err := r.store.AppendAgentMessage(ctx, domain.AgentMessage{SessionID: run.SessionID, Role: "user",
		ContentMarkdown: questionMessage(run), Status: "done", ProviderMode: "research", RunID: run.ID}); err != nil {
		return domain.ResearchRun{}, 0, errors.Join(err, r.store.DeleteResearchRun(ctx, run.ID))
	}
	r.launch(run, memory)
	return run, merged, nil
}

// knownCards gives the links the library has cards of those cards, so that the first answer already says which they are:
// Studio finds the run of a card that way.
func (r *LinkRunner) knownCards(ctx context.Context, links []domain.ResearchLink) error {
	for i := range links {
		card, found, err := r.capture.Saved(ctx, links[i].URL)
		if err != nil {
			return err
		}
		if found {
			links[i].AssetID = card.ID
		}
	}
	return nil
}

// linksOf checks the pasted addresses and drops the ones that are there twice, keeping the order.
func linksOf(addresses []string, say words) (links []domain.ResearchLink, merged int, err error) {
	if len(addresses) > maxPasted {
		return nil, 0, say.tooManyLinks()
	}
	seen := map[string]bool{}
	for _, raw := range addresses {
		if strings.TrimSpace(raw) == "" {
			continue
		}
		address, err := webpage.Normalize(raw)
		if err != nil {
			return nil, 0, say.badAddress(raw, err)
		}
		key := webpage.Key(address)
		if seen[key] {
			merged++
			continue
		}
		seen[key] = true
		u, err := url.Parse(address)
		if err != nil {
			return nil, 0, say.notAnAddress(raw)
		}
		links = append(links, domain.ResearchLink{URL: address, Host: strings.TrimPrefix(u.Hostname(), "www."), Status: "waiting"})
	}
	switch {
	case len(links) == 0:
		return nil, 0, say.problem(domain.ErrInvalidArgument, "至少要有一个链接", "at least one link is needed")
	case len(links) > maxLinks:
		return nil, 0, say.tooManyLinks()
	}
	return links, merged, nil
}

func limitsOf(configured domain.ResearchLimits, asked *apitypes.ResearchLimitsDTO) domain.ResearchLimits {
	if asked != nil {
		if asked.MaxPages > 0 {
			configured.MaxPages = asked.MaxPages
		}
		if asked.MaxSearches > 0 {
			configured.MaxSearches = asked.MaxSearches
		}
		if asked.MaxMinutes > 0 {
			configured.MaxMinutes = asked.MaxMinutes
		}
	}
	return configured.Clamp()
}

// chosenFor is the Agent, provider and model the run will use, empty when none can be used. The run looks again when it
// starts, so this only needs to say what is likely.
func (r *LinkRunner) chosenFor(ctx context.Context, req apitypes.StartResearchRunRequest, settings domain.ResearchSettings) (agentID, providerID, model string) {
	agents, err := r.agents(ctx)
	if err != nil {
		return "", "", ""
	}
	agent, ok := PickAgent(agents, req.AgentID, settings.AgentID)
	if !ok {
		return "", "", ""
	}
	providerID, model = req.Provider, req.Model
	// The provider and model of the settings belong to the Agent chosen there, or to the built-in one.
	mine := agent.ID == settings.AgentID || settings.AgentID == "" && agent.Kind == acp.ToolFreeBuiltIn
	if providerID == "" && model == "" && mine {
		providerID, model = settings.ProviderID, settings.Model
	}
	if agent.Kind != acp.ToolFreeBuiltIn {
		providerID = ""
	}
	return agent.ID, providerID, model
}

// checkWishes refuses a bad tag or folder now, not when the first card is saved.
func (r *LinkRunner) checkWishes(ctx context.Context, k *kept, say words) error {
	for _, t := range k.tags {
		if _, err := domain.ParseTag(t); err != nil {
			return err
		}
	}
	if k.folder == "" {
		return nil
	}
	col, err := r.store.GetCollection(ctx, k.folder)
	if err != nil {
		return err
	}
	if col.Kind == domain.CollectionSmart {
		return say.problem(domain.ErrInvalidArgument, "链接不能放进智能文件夹", "cannot file links into a smart folder")
	}
	return nil
}

// openConversation is the conversation asked for when it is free, otherwise a new one titled by the first host.
func (r *LinkRunner) openConversation(ctx context.Context, sessionID string, run domain.ResearchRun, memory *kept) (string, error) {
	if sessionID != "" {
		sess, err := r.store.GetAgentSession(ctx, sessionID)
		if err != nil {
			return "", err
		}
		busy := sess.Status == "running"
		runs, err := r.store.ListResearchRuns(ctx, store.ResearchRunFilter{SessionID: sessionID, Limit: 20})
		if err != nil {
			return "", err
		}
		for _, other := range runs {
			busy = busy || other.Status.Open()
		}
		if !busy {
			return sessionID, nil
		}
	}
	title := run.Links[0].Host
	sess, err := r.store.CreateAgentSession(ctx, domain.AgentSession{Title: title, Locale: run.Locale, Status: "idle"})
	if err != nil {
		return "", err
	}
	memory.ownSession, memory.sessionTitle = true, title
	return sess.ID, nil
}

// questionMessage is what the person's message in the conversation says: their question and the links.
func questionMessage(run domain.ResearchRun) string {
	var b strings.Builder
	if run.Question != "" {
		b.WriteString(run.Question + "\n\n")
	}
	for i, l := range run.Links {
		if i > 0 {
			b.WriteByte('\n')
		}
		b.WriteString("- " + l.URL)
	}
	return b.String()
}

// launch puts a stored run into the queue and starts its goroutine.
func (r *LinkRunner) launch(run domain.ResearchRun, memory *kept) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		// Weft is closing; the run is kept and can be retried.
		_ = r.abandon(context.Background(), run, domain.ResearchRunInterrupted)
		return
	}
	j := newJob(r.bg, run)
	s := r.newRunState(j, run, memory)
	r.jobs[run.ID] = j
	r.order = append(r.order, run.ID)
	r.keep(run.ID, memory)
	r.wg.Add(1)
	r.mu.Unlock()
	r.publish(run)
	r.publishStatus(run, "", "running")
	go r.serve(j, s)
}

// serve owns one run from the queue to its end.
func (r *LinkRunner) serve(j *job, s *runState) {
	defer r.wg.Done()
	defer func() {
		r.mu.Lock()
		delete(r.jobs, j.id)
		r.mu.Unlock()
		j.cancel(nil)
		close(j.done)
	}()
	placed := r.takePlace(j, s)
	defer func() {
		if placed {
			r.release()
		}
	}()
	s.work()
}

// takePlace waits until fewer than two runs work, the oldest first, and takes messages meanwhile.
func (r *LinkRunner) takePlace(j *job, s *runState) bool {
	for {
		r.mu.Lock()
		if r.free > 0 && len(r.order) > 0 && r.order[0] == j.id {
			r.free--
			r.order = r.order[1:]
			r.wake()
			r.mu.Unlock()
			return true
		}
		moved := r.moved
		r.mu.Unlock()
		select {
		case <-j.ctx.Done():
			r.mu.Lock()
			r.order = slices.DeleteFunc(r.order, func(id string) bool { return id == j.id })
			r.wake()
			r.mu.Unlock()
			return false
		case m := <-j.inbox:
			s.hear(m)
		case <-moved:
		}
	}
}

// wake tells waiting runs that a place or the head of the queue has changed. r.mu is held.
func (r *LinkRunner) wake() {
	close(r.moved)
	r.moved = make(chan struct{})
}

func (r *LinkRunner) release() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.free++
	r.wake()
}

// newRunState is the memory a run works with. A retried run gets back what it knew.
func (r *LinkRunner) newRunState(j *job, run domain.ResearchRun, memory *kept) *runState {
	// The run keeps its own copy: the one the caller got is read while this one changes.
	run.Links, run.Steps = slices.Clone(run.Links), slices.Clone(run.Steps)
	run.Sources, run.Suggestions = slices.Clone(run.Sources), slices.Clone(run.Suggestions)
	s := &runState{r: r, j: j, wctx: context.WithoutCancel(j.ctx), say: wordsFor(run.Locale), run: run, keep: memory,
		asked: run.Question, list: newLinkList(), read: map[int]webpage.Page{}, shown: map[int]bool{}, queried: map[string]bool{}, offered: map[int]bool{}, maxCalls: modelCalls,
		ownConversation: memory.ownSession, sessionTitle: memory.sessionTitle}
	if run.Title != "" {
		s.titleAt = 1
	}
	for _, l := range run.Links {
		s.list.add(knownLink{url: l.URL, text: l.Title, host: l.Host, from: "given"})
	}
	for _, src := range run.Sources {
		if src.N <= len(run.Links) {
			continue
		}
		s.list.put(src.N, &knownLink{url: src.URL, text: src.Title, host: src.Site, from: src.From})
	}
	s.out = newPublisher(r)
	return s
}

// SteerSession gives a message to the open run of a conversation. handled is false when the conversation has none.
func (r *LinkRunner) SteerSession(ctx context.Context, sessionID, text string) (run domain.ResearchRun, handled bool, err error) {
	if r == nil || r.store == nil {
		return domain.ResearchRun{}, false, nil
	}
	j := r.jobFor(func(j *job) bool { return j.sessionID == sessionID })
	if j == nil {
		return domain.ResearchRun{}, false, nil
	}
	if text = strings.TrimSpace(text); text == "" {
		return domain.ResearchRun{}, true, j.say.problem(domain.ErrInvalidArgument, "消息是空的", "the message is empty")
	}
	m := message{text: text, reply: make(chan error, 1)}
	select {
	case j.inbox <- m:
		if err := <-m.reply; err != nil {
			return domain.ResearchRun{}, true, err
		}
	case <-j.done:
		return domain.ResearchRun{}, false, nil // it has just finished; the message is an ordinary prompt
	case <-ctx.Done():
		return domain.ResearchRun{}, true, ctx.Err()
	}
	run, err = r.store.GetResearchRun(ctx, j.id)
	return run, true, err
}

func (r *LinkRunner) jobFor(match func(*job) bool) *job {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, j := range r.jobs {
		if match(j) {
			return j
		}
	}
	return nil
}

// stopPatience is how long a cancel waits for the run to be stored before it answers anyway.
const stopPatience = 150 * time.Millisecond

func (r *LinkRunner) stop(ctx context.Context, j *job) error {
	j.cancel(errStopped)
	select {
	case <-j.done:
	case <-time.After(stopPatience):
	case <-ctx.Done():
		return ctx.Err()
	}
	return nil
}

// CancelSession stops the open run of a conversation, if there is one.
func (r *LinkRunner) CancelSession(ctx context.Context, sessionID string) (handled bool, err error) {
	if r == nil || r.store == nil {
		return false, nil
	}
	j := r.jobFor(func(j *job) bool { return j.sessionID == sessionID })
	if j == nil {
		return false, nil
	}
	return true, r.stop(ctx, j)
}

// Cancel stops a run and returns it. A run that has ended stays as it is.
func (r *LinkRunner) Cancel(ctx context.Context, id string) (domain.ResearchRun, error) {
	if err := r.unavailable(); err != nil {
		return domain.ResearchRun{}, err
	}
	if j := r.jobFor(func(j *job) bool { return j.id == id }); j != nil {
		if err := r.stop(ctx, j); err != nil {
			return domain.ResearchRun{}, err
		}
		run, err := r.store.GetResearchRun(ctx, id)
		if err != nil || !run.Status.Open() {
			return run, err
		}
		run.Status, run.Phase = domain.ResearchRunCancelled, domain.ResearchPhaseFinished // what it is about to store
		run.Note = wordsFor(run.Locale).ended("cancelled")
		return run, nil
	}
	run, err := r.store.GetResearchRun(ctx, id)
	if err != nil || !run.Status.Open() {
		return run, err
	}
	// Left open without anyone working on it: close it.
	if err := r.abandon(ctx, run, domain.ResearchRunCancelled); err != nil {
		return run, err
	}
	return r.store.GetResearchRun(ctx, id)
}

// Steer adds the person's words to an open run.
func (r *LinkRunner) Steer(ctx context.Context, id, text string) (domain.ResearchRun, error) {
	if err := r.unavailable(); err != nil {
		return domain.ResearchRun{}, err
	}
	run, err := r.store.GetResearchRun(ctx, id)
	if err != nil {
		return run, err
	}
	say := wordsFor(run.Locale)
	j := r.jobFor(func(j *job) bool { return j.id == id })
	if j == nil {
		return run, say.alreadyEnded()
	}
	run, handled, err := r.SteerSession(ctx, j.sessionID, text)
	if err == nil && !handled {
		err = say.alreadyEnded()
	}
	return run, err
}

// Retry resumes a run that was interrupted or failed, with the same id and conversation. Pages whose text is still in
// memory are not read again, and no card is saved twice.
func (r *LinkRunner) Retry(ctx context.Context, id string) (domain.ResearchRun, error) {
	if err := r.unavailable(); err != nil {
		return domain.ResearchRun{}, err
	}
	r.edit.Lock() // two retries of one run must not both start it
	defer r.edit.Unlock()
	run, err := r.store.GetResearchRun(ctx, id)
	if err != nil {
		return run, err
	}
	r.mu.Lock()
	working, memory := r.jobs[id] != nil, r.kept[id]
	r.mu.Unlock()
	if working || run.Status.Open() {
		return run, nil
	}
	say := wordsFor(run.Locale)
	if run.Status == domain.ResearchRunDone {
		return run, say.problem(domain.ErrPreconditionRequired, "这次调研已经完成了，想再看一遍请重新开始",
			"this run has finished; start a new one to look again")
	}
	if memory == nil {
		memory = &kept{snapshots: map[string]string{}}
	}
	if _, err := r.store.GetAgentSession(ctx, run.SessionID); err != nil {
		session, openErr := r.openConversation(ctx, "", run, memory)
		if openErr != nil {
			return run, openErr
		}
		if err := r.store.SetResearchRunSession(ctx, id, session); err != nil {
			return run, err
		}
		run.SessionID = session
	}
	run.Status, run.Phase, run.Note, run.Error = domain.ResearchRunQueued, domain.ResearchPhaseQueued, say.waiting(), ""
	run.Report, run.FinishedAt = domain.ResearchReport{}, time.Time{}
	run.Suggestions = keepDecided(run.Suggestions, nil)
	stamp := r.clock.Now().UTC().Format(time.RFC3339Nano)
	run.Steps = append(run.Steps, domain.ResearchStep{ID: fmt.Sprintf("stp_%d", len(run.Steps)+1), Kind: "say",
		Label: say.againStep(), Status: "ok", StartedAt: stamp, FinishedAt: stamp})
	err = errors.Join(r.store.SaveResearchRun(ctx, run), r.store.SetResearchRunUnread(ctx, id),
		r.setSessionStatus(ctx, run.SessionID, "running"))
	if err != nil {
		return run, err
	}
	r.launch(run, memory)
	return run, nil
}

// keep holds what a run knows for a later retry. Only the latest runs that have ended are dropped. r.mu is held.
func (r *LinkRunner) keep(id string, memory *kept) {
	if _, ok := r.kept[id]; !ok {
		r.keptBy = append(r.keptBy, id)
	}
	r.kept[id] = memory
	for i := 0; len(r.keptBy) > keptRuns && i < len(r.keptBy); {
		if old := r.keptBy[i]; r.jobs[old] == nil && old != id {
			delete(r.kept, old)
			r.keptBy = slices.Delete(r.keptBy, i, i+1)
			continue
		}
		i++
	}
}

// forget drops what a deleted run knew.
func (r *LinkRunner) forget(id string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.kept, id)
	r.keptBy = slices.DeleteFunc(r.keptBy, func(k string) bool { return k == id })
}

// Delete removes a run. An open one is stopped first; the saved cards stay.
func (r *LinkRunner) Delete(ctx context.Context, id string) error {
	if err := r.unavailable(); err != nil {
		return err
	}
	if j := r.jobFor(func(j *job) bool { return j.id == id }); j != nil {
		j.cancel(errStopped)
		select {
		case <-j.done:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	r.forget(id)
	return r.store.DeleteResearchRun(ctx, id)
}

// Active is the number of runs that wait or work.
func (r *LinkRunner) Active() int {
	if r == nil {
		return 0
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.jobs)
}

// Close stops all runs and waits for them. What they had read stays saved, and they are stored as interrupted.
func (r *LinkRunner) Close() {
	if r == nil {
		return
	}
	r.mu.Lock()
	r.closed = true
	for _, j := range r.jobs {
		j.cancel(errClosing)
	}
	r.stopBg()
	r.mu.Unlock()
	r.wg.Wait()
	// A model or a page that was left behind stops with its context. Waiting a little keeps a command line Agent from
	// outliving Weft.
	left := make(chan struct{})
	go func() { r.calls.Wait(); close(left) }()
	select {
	case <-left:
	case <-time.After(3 * time.Second):
	}
}
