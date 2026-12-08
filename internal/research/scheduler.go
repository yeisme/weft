package research

import (
	"context"
	"sync"
	"sync/atomic"
	"time"

	"github.com/yeisme/weft/internal/vault/store"
)

const DefaultTickInterval = 60 * time.Second

// Scheduler periodically runs enabled non-manual ResearchWatches whose next_run_at is due.
type Scheduler struct {
	store    *store.Store
	runner   *Runner
	interval time.Duration

	mu      sync.Mutex
	cancel  context.CancelFunc
	wg      sync.WaitGroup
	running atomic.Bool
}

func NewScheduler(st *store.Store, runner *Runner, interval time.Duration) *Scheduler {
	if interval <= 0 {
		interval = DefaultTickInterval
	}
	return &Scheduler{
		store:    st,
		runner:   runner,
		interval: interval,
	}
}

// Start launches the 60s background research ticker bound to ctx. Safe to call once.
func (s *Scheduler) Start(ctx context.Context) {
	if s == nil || s.store == nil || s.runner == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancel != nil {
		return
	}
	runCtx, cancel := context.WithCancel(ctx)
	s.cancel = cancel
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		ticker := time.NewTicker(s.interval)
		defer ticker.Stop()
		for {
			select {
			case <-runCtx.Done():
				return
			case <-ticker.C:
				s.Tick(runCtx)
			}
		}
	}()
}

// Stop cancels the background ticker and waits for any in-flight tick to exit cleanly.
func (s *Scheduler) Stop() {
	if s == nil {
		return
	}
	s.mu.Lock()
	cancel := s.cancel
	s.cancel = nil
	s.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	s.wg.Wait()
}

// Tick checks for due enabled watches and executes each due watch once.
func (s *Scheduler) Tick(ctx context.Context) int {
	if s == nil || s.store == nil || s.runner == nil || s.store.ReadOnly() {
		return 0
	}
	if !s.running.CompareAndSwap(false, true) {
		return 0
	}
	defer s.running.Store(false)

	due, err := s.store.ListDueResearchWatches(ctx, time.Now().UTC())
	if err != nil || len(due) == 0 {
		return 0
	}
	ran := 0
	for _, w := range due {
		if ctx.Err() != nil {
			break
		}
		if _, err := s.runner.RunWatch(ctx, w.ID, false); err == nil {
			ran++
		}
	}
	return ran
}
