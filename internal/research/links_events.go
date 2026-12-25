package research

import (
	"context"
	"slices"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// eventGap is the least time between two research.run events of one run, unless its status or phase changed.
const eventGap = 120 * time.Millisecond

// publisher sends the events of one run. Changes that come too quickly are collected; an event carries one step, so the
// steps that changed follow one after another.
type publisher struct {
	r             *LinkRunner
	mu            sync.Mutex
	pending       apitypes.ResearchRunEvent
	steps         []apitypes.ResearchStepDTO
	links         []apitypes.ResearchLinkDTO
	status, phase string
	sent          time.Time
	timer         *time.Timer
	dirty         bool // the state has changed since the last event
	closed        bool
}

func newPublisher(r *LinkRunner) *publisher { return &publisher{r: r} }

func (p *publisher) update(ev apitypes.ResearchRunEvent, step *apitypes.ResearchStepDTO, links []apitypes.ResearchLinkDTO) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return
	}
	p.pending, p.dirty = ev, true
	if step != nil {
		if i := slices.IndexFunc(p.steps, func(s apitypes.ResearchStepDTO) bool { return s.ID == step.ID }); i >= 0 {
			p.steps[i] = *step
		} else {
			p.steps = append(p.steps, *step)
		}
	}
	if links != nil {
		p.links = links
	}
	since := time.Since(p.sent)
	switch {
	case ev.Status != p.status || ev.Phase != p.phase || since >= eventGap:
		p.send()
	case p.timer == nil:
		p.timer = time.AfterFunc(eventGap-since, p.tick)
	}
}

// tick sends what has collected once the gap since the last event is over.
func (p *publisher) tick() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || !p.dirty && len(p.steps) == 0 {
		return
	}
	if wait := eventGap - time.Since(p.sent); wait > 0 { // something went out after this timer was set
		p.timer = time.AfterFunc(wait, p.tick)
		return
	}
	p.timer = nil
	p.send()
}

// send publishes what has collected. p.mu is held.
func (p *publisher) send() {
	ev := p.pending
	if len(p.steps) > 0 {
		step := p.steps[0]
		ev.Step, p.steps = &step, p.steps[1:]
	}
	ev.Links, p.links = p.links, nil
	p.status, p.phase, p.sent, p.dirty = ev.Status, ev.Phase, time.Now(), false
	if p.timer != nil {
		p.timer.Stop()
		p.timer = nil
	}
	if len(p.steps) > 0 && !p.closed {
		p.timer = time.AfterFunc(eventGap, p.tick)
	}
	p.r.emit(ev)
}

// close sends the last state, unless it has gone out already. Steps that were still waiting come with the whole run,
// which Studio asks for now.
func (p *publisher) close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return
	}
	p.closed = true
	if p.timer != nil {
		p.timer.Stop()
	}
	if p.dirty {
		p.steps = p.steps[max(len(p.steps)-1, 0):]
		p.send()
	}
	p.steps = nil
}

func (r *LinkRunner) emit(ev apitypes.ResearchRunEvent) {
	if r.cfg.Hub != nil {
		_, _ = r.cfg.Hub.Publish(context.Background(), domain.EventResearchRun, ev) // the hub only fails on unencodable data
	}
}

// publish sends the state of a run at once, outside the loop of a run.
func (r *LinkRunner) publish(run domain.ResearchRun) {
	ev := eventOf(run)
	ev.Links = linkDTOs(run.Links)
	r.emit(ev)
}

// publishStatus tells the conversation, so that whatever shows a running conversation keeps working.
func (r *LinkRunner) publishStatus(run domain.ResearchRun, agentName, status string) {
	if r.cfg.Hub == nil || run.SessionID == "" {
		return
	}
	phase := map[string]string{"running": "thinking", "completed": "done", "failed": "error", "cancelled": "cancelled"}[status]
	payload := map[string]any{"session_id": run.SessionID, "run_id": run.ID, "status": status, "phase": phase}
	if agentName != "" {
		payload["agent_id"], payload["agent_name"] = run.AgentID, agentName
		payload["provider_id"], payload["model"] = run.ProviderID, run.Model
	}
	_, _ = r.cfg.Hub.Publish(context.Background(), domain.EventAgentStatus, payload)
}

func sessionStatus(s domain.ResearchRunState) string {
	switch s {
	case domain.ResearchRunDone, domain.ResearchRunPartial:
		return "completed"
	case domain.ResearchRunCancelled:
		return "cancelled"
	case domain.ResearchRunQueued, domain.ResearchRunRunning:
		return "running"
	}
	return "failed"
}

// The conversation of a run.

// setSessionStatus marks the conversation of a run. A conversation that was deleted stays deleted.
func (r *LinkRunner) setSessionStatus(ctx context.Context, sessionID, status string) error {
	sess, err := r.store.GetAgentSession(ctx, sessionID)
	if isNotFound(err) {
		return nil
	}
	if err != nil {
		return err
	}
	sess.Status = status
	return r.store.UpdateAgentSession(ctx, sess)
}

// conclude writes the last message of a run into its conversation and frees the conversation. When the run made the
// conversation and an Agent did the work, the conversation goes on with that Agent.
func (r *LinkRunner) conclude(run domain.ResearchRun, text string) error {
	if run.SessionID == "" {
		return nil
	}
	ctx := context.Background()
	sess, err := r.store.GetAgentSession(ctx, run.SessionID)
	if isNotFound(err) {
		return nil
	}
	if err != nil {
		return err
	}
	state := map[domain.ResearchRunState]string{domain.ResearchRunCancelled: "cancelled", domain.ResearchRunFailed: "failed",
		domain.ResearchRunInterrupted: "interrupted"}[run.Status]
	if state == "" {
		state = "done"
	}
	msg := domain.AgentMessage{SessionID: run.SessionID, Role: "assistant", ContentMarkdown: text, Status: state,
		ProviderMode: "research", RunID: run.ID, AgentID: run.AgentID, ProviderID: run.ProviderID, Model: run.Model}
	if !run.StartedAt.IsZero() {
		msg.DurationMS = max(r.clock.Now().Sub(run.StartedAt).Milliseconds(), 0)
	}
	if _, err := r.store.AppendAgentMessage(ctx, msg); err != nil {
		return err
	}
	own := sess.AgentID == ""
	sess.Status = sessionStatus(run.Status)
	if err := r.store.UpdateAgentSession(ctx, sess); err != nil {
		return err
	}
	if own && run.AgentID != "" && run.Report.By != "weft" && r.cfg.ACP != nil {
		// Only so that a follow-up does not ask where the history may go; without it the conversation still works.
		_ = r.cfg.ACP.BindSession(ctx, run.SessionID, run.AgentID, run.ProviderID, run.Model)
	}
	return nil
}

// retitle gives the conversation the title of the page, unless somebody has renamed it meanwhile.
func (r *LinkRunner) retitle(sessionID, was, title string) {
	ctx := context.Background()
	sess, err := r.store.GetAgentSession(ctx, sessionID)
	if err != nil || sess.Title != was {
		return
	}
	sess.Title = title
	_ = r.store.UpdateAgentSession(ctx, sess) // only a label; the run does not depend on it
}

// markSeen decides whether an ended run is news: a run the person stopped is not.
func (r *LinkRunner) markSeen(run domain.ResearchRun) {
	var err error
	if run.Status == domain.ResearchRunCancelled {
		err = r.store.MarkResearchRunRead(context.Background(), run.ID)
	} else {
		err = r.store.SetResearchRunUnread(context.Background(), run.ID)
	}
	_ = err // only the unread dot; a deleted run has none
}

func isNotFound(err error) bool {
	apiErr, ok := domain.AsAPIError(err)
	return ok && apiErr.Code == domain.ErrNotFound
}
