package ingest

import (
	"context"
	"fmt"
	"log"
	"sync"
	"sync/atomic"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// PurgeOutcome is what a purge did, for the caller to tell the index and the listeners.
type PurgeOutcome struct {
	Response       apitypes.EmptyTrashResponse
	DeletedAssets  []string // gone from the index
	TouchedFolders []string // folders in use that lost a member
	DeletedFolders []string // gone
}

// PurgeTrash deletes entries of the trash for good. One transaction per entry, then the file; the request can stop it
// in between, and the answer says what has really gone. A file that cannot be removed is logged and left to the
// clean-up: the row is gone and the answer is still a success.
func (s *Service) PurgeTrash(ctx context.Context, spec store.PurgeSpec) (PurgeOutcome, error) {
	if s.readOnly {
		return PurgeOutcome{}, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required to delete for good")
	}
	// A request that is already over has deleted nothing: answer that, not an error.
	if ctx.Err() != nil {
		return PurgeOutcome{Response: apitypes.EmptyTrashResponse{Kept: []apitypes.TrashKeptDTO{}}}, nil
	}
	targets, err := s.store.PurgeTargets(ctx, spec)
	if err != nil {
		return PurgeOutcome{}, err
	}
	s.contentLock.Lock()
	defer s.contentLock.Unlock()
	var out PurgeOutcome
	s.mutateMu.Lock()
	logf := s.logf
	s.mutateMu.Unlock()
	if logf == nil {
		logf = log.Printf
	}
	seenFolder := map[string]bool{}
	for _, t := range targets {
		if err := ctx.Err(); err != nil {
			break // stopped: answer with what has really gone
		}
		res, err := s.store.PurgeEntry(ctx, t)
		if err != nil {
			if ctx.Err() != nil {
				break // stopped in between: answer with what has really gone
			}
			return out, err
		}
		r := &out.Response
		r.AssetCount += res.AssetCount
		r.FolderCount += res.FolderCount
		r.FreedBytes += res.FreedBytes
		r.Kept = append(r.Kept, res.Kept...)
		for _, f := range res.TouchedFolderIDs {
			if !seenFolder[f] {
				seenFolder[f] = true
				out.TouchedFolders = append(out.TouchedFolders, f)
			}
		}
		if t.Kind == "asset" && res.AssetCount > 0 {
			out.DeletedAssets = append(out.DeletedAssets, t.ID)
			s.notifyMutate("deleted", t.ID)
		}
		if t.Kind == "folder" && res.FolderCount > 0 {
			out.DeletedFolders = append(out.DeletedFolders, t.ID)
		}
		// The row is gone; now the file.
		for _, sha := range res.Unreferenced {
			if err := s.cas.DeleteBlob(sha); err != nil {
				logf("trash: could not remove the file of %s; the clean-up will try again: %v", sha, err)
			}
		}
	}
	if out.Response.Kept == nil {
		out.Response.Kept = []apitypes.TrashKeptDTO{}
	}
	return out, nil
}

// AutoClear looks at the trash once, some minutes after the daemon starts, and then once a day, and deletes for good
// what has lain there long enough. It never runs in read-only mode, and writes one line to the log when something went.
type AutoClear struct {
	svc          *Service
	first, every time.Duration
	now          func() time.Time
	ticks        func(ctx context.Context, first, every time.Duration) <-chan time.Time
	logf         func(format string, args ...any)
	wg           sync.WaitGroup
	cancel       context.CancelFunc
	mu           sync.Mutex
	looking      atomic.Bool  // true while a look runs
	done         atomic.Int64 // looks that finished
}

// AutoClearOptions has the two delays a test wants to shrink.
type AutoClearOptions struct {
	// First is how long after Start the first look happens. Some minutes, so the daemon is up before anything goes.
	First time.Duration
	// Every is the space between looks. A day.
	Every time.Duration
}

// NewAutoClear makes the daily look for a service. now and ticks are the clock and the ticker; nil means the real ones.
func NewAutoClear(svc *Service, opts AutoClearOptions, now func() time.Time, ticks func(ctx context.Context, first, every time.Duration) <-chan time.Time, logf func(format string, args ...any)) *AutoClear {
	if opts.First <= 0 {
		opts.First = 3 * time.Minute
	}
	if opts.Every <= 0 {
		opts.Every = 24 * time.Hour
	}
	if now == nil {
		now = time.Now
	}
	if ticks == nil {
		ticks = realTicks
	}
	if logf == nil {
		logf = log.Printf
	}
	return &AutoClear{svc: svc, now: now, ticks: ticks, logf: logf, first: opts.First, every: opts.Every}
}

func realTicks(ctx context.Context, first, every time.Duration) <-chan time.Time {
	ch := make(chan time.Time, 1)
	go func() {
		defer close(ch)
		t := time.NewTimer(first)
		defer t.Stop()
		select {
		case <-ctx.Done():
			return
		case ts := <-t.C:
			ch <- ts
		}
		ticker := time.NewTicker(every)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case ts := <-ticker.C:
				ch <- ts
			}
		}
	}()
	return ch
}

// Start begins looking, bound to ctx. Safe to call once.
func (a *AutoClear) Start(ctx context.Context) {
	if a == nil || a.svc == nil {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.cancel != nil {
		return
	}
	runCtx, cancel := context.WithCancel(ctx)
	a.cancel = cancel
	a.wg.Add(1)
	go func() {
		defer a.wg.Done()
		ticks := a.ticks(runCtx, a.first, a.every)
		for {
			select {
			case <-runCtx.Done():
				return
			case ts, ok := <-ticks:
				if !ok {
					return
				}
				a.Look(runCtx, ts)
			}
		}
	}()
}

// Stop ends looking and waits for a look in flight to finish.
func (a *AutoClear) Stop() {
	if a == nil {
		return
	}
	a.mu.Lock()
	cancel := a.cancel
	a.cancel = nil
	a.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	a.wg.Wait()
}

// Idle says no look is running. Looks is how many have finished.
func (a *AutoClear) Idle() bool   { return !a.looking.Load() }
func (a *AutoClear) Looks() int64 { return a.done.Load() }

// Look is one look: what is due goes, and one line goes to the log when something went.
func (a *AutoClear) Look(ctx context.Context, now time.Time) {
	a.looking.Store(true)
	defer func() {
		a.looking.Store(false)
		a.done.Add(1)
	}()
	if a.svc.readOnly {
		return // no work in read-only mode
	}
	targets, err := a.svc.store.AutoClearDue(ctx, now)
	if err != nil || len(targets) == 0 {
		return
	}
	spec := store.PurgeSpec{}
	// Everything due is an entry; name them, so "before" is not needed.
	for _, t := range targets {
		if t.Kind == "folder" {
			spec.FolderIDs = append(spec.FolderIDs, t.ID)
		} else {
			spec.AssetIDs = append(spec.AssetIDs, t.ID)
		}
	}
	out, err := a.svc.PurgeTrash(ctx, spec)
	if err != nil {
		a.logf("trash: the daily look could not clear the trash: %v", err)
		return
	}
	if out.Response.AssetCount+out.Response.FolderCount == 0 {
		return
	}
	a.logf("trash: cleared %d assets and %d folders (%s)", out.Response.AssetCount, out.Response.FolderCount, humanBytes(out.Response.FreedBytes))
}

func humanBytes(n int64) string {
	switch {
	case n >= 1<<20:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	case n >= 1<<10:
		return fmt.Sprintf("%.1f KB", float64(n)/(1<<10))
	}
	return fmt.Sprintf("%d bytes", n)
}
