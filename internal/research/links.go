package research

import (
	"context"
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

// LinkRunner carries out research started from pasted links. See openspec/changes/link-research/design.md.
type LinkRunner struct {
	cfg     LinkRunnerConfig
	mu      sync.Mutex
	active  int
	sem     chan struct{}
	cancels map[string]context.CancelFunc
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

func NewLinkRunner(cfg LinkRunnerConfig) *LinkRunner {
	if cfg.Reader == nil {
		cfg.Reader = webpage.New(webpage.Options{})
	}
	return &LinkRunner{cfg: cfg, sem: make(chan struct{}, 2), cancels: map[string]context.CancelFunc{}}
}

// Recover marks runs that were cut off by the last stop as interrupted. Called once, before the first request.
func (r *LinkRunner) Recover(ctx context.Context) error {
	if r == nil || r.cfg.Vault == nil || r.cfg.Vault.Store() == nil {
		return nil
	}
	items, err := r.cfg.Vault.Store().ListResearchRuns(ctx, store.ResearchRunFilter{Limit: 100})
	if err != nil {
		return err
	}
	for _, run := range items {
		if run.Status.Open() {
			run.Status = domain.ResearchRunInterrupted
			run.Error = "interrupted"
			run.Phase = domain.ResearchPhaseFinished
			if err := r.cfg.Vault.Store().SaveResearchRun(context.WithoutCancel(ctx), run); err != nil {
				return err
			}
		}
	}
	return nil
}

// Start stores a run with its links and returns before anything is read. merged counts links that were there twice.
func (r *LinkRunner) Start(ctx context.Context, req apitypes.StartResearchRunRequest) (run domain.ResearchRun, merged int, err error) {
	return r.start(ctx, req)
}

// SteerSession gives a message to the open run of a conversation. handled is false when the conversation has none.
func (r *LinkRunner) SteerSession(ctx context.Context, sessionID, text string) (run domain.ResearchRun, handled bool, err error) {
	if r == nil || r.cfg.Vault == nil {
		return domain.ResearchRun{}, false, nil
	}
	items, err := r.cfg.Vault.Store().ListResearchRuns(ctx, store.ResearchRunFilter{SessionID: sessionID, Limit: 20})
	if err != nil {
		return domain.ResearchRun{}, false, err
	}
	for _, item := range items {
		if item.Status.Open() {
			r.mu.Lock()
			cancel := r.cancels[item.ID]
			r.mu.Unlock()
			if cancel != nil {
				cancel()
			}
			item.Question = strings.TrimSpace(item.Question + "\n" + text)
			_ = r.cfg.Vault.Store().SaveResearchRun(context.WithoutCancel(ctx), item)
			return item, true, nil
		}
	}
	return domain.ResearchRun{}, false, nil
}

// CancelSession stops the open run of a conversation, if there is one.
func (r *LinkRunner) CancelSession(ctx context.Context, sessionID string) (handled bool, err error) {
	if r == nil || r.cfg.Vault == nil {
		return false, nil
	}
	items, err := r.cfg.Vault.Store().ListResearchRuns(ctx, store.ResearchRunFilter{SessionID: sessionID, Limit: 20})
	if err != nil {
		return false, err
	}
	for _, item := range items {
		if item.Status.Open() {
			r.mu.Lock()
			cancel := r.cancels[item.ID]
			r.mu.Unlock()
			if cancel != nil {
				cancel()
			}
			item.Status, item.Phase, item.FinishedAt = domain.ResearchRunCancelled, domain.ResearchPhaseFinished, time.Now().UTC()
			return true, r.cfg.Vault.Store().SaveResearchRun(context.WithoutCancel(ctx), item)
		}
	}
	return false, nil
}

// Active is the number of runs that wait or work.
func (r *LinkRunner) Active() int {
	if r == nil {
		return 0
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.active
}

// Close stops all runs and waits for them. What they had read stays saved, and they are stored as interrupted.
func (r *LinkRunner) Close() {
	if r == nil {
		return
	}
	r.mu.Lock()
	for _, cancel := range r.cancels {
		cancel()
	}
	r.mu.Unlock()
}

// RetryRun resumes a saved run with the same identifier and conversation.
func (r *LinkRunner) RetryRun(ctx context.Context, id string) (domain.ResearchRun, error) {
	if r == nil || r.cfg.Vault == nil {
		return domain.ResearchRun{}, domain.NewError(domain.ErrDaemonRequired, "research runner unavailable")
	}
	run, err := r.cfg.Vault.Store().GetResearchRun(ctx, id)
	if err != nil {
		return domain.ResearchRun{}, err
	}
	r.mu.Lock()
	if _, exists := r.cancels[run.ID]; exists {
		r.mu.Unlock()
		return run, nil
	}
	r.active++
	runCtx, cancel := context.WithCancel(context.Background())
	r.cancels[run.ID] = cancel
	r.mu.Unlock()
	go func() {
		r.sem <- struct{}{}
		defer func() { <-r.sem; r.mu.Lock(); r.active--; delete(r.cancels, run.ID); r.mu.Unlock() }()
		r.execute(runCtx, run)
	}()
	return run, nil
}
