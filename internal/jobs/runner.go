// Package jobs implements per-repository serialized asynchronous job execution
// with progress/completion SSE events and cooperative cancellation.
package jobs

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
)

// ProgressFunc reports progress (0.0..1.0) and a sanitized status message for a running job.
type ProgressFunc func(progress float64, message string)

// TaskFunc performs the actual work of a queued job.
type TaskFunc func(ctx context.Context, report ProgressFunc) (map[string]any, error)

type jobEntry struct {
	job    domain.Job
	fn     TaskFunc
	ctx    context.Context
	cancel context.CancelFunc
	done   chan struct{}
}

type repoQueue struct {
	mu      sync.Mutex
	pending []*jobEntry
	running bool
}

// Runner executes jobs asynchronously while strictly serializing jobs sharing the same repoID.
type Runner struct {
	pub events.Publisher

	mu     sync.Mutex
	jobs   map[string]*jobEntry
	queues map[string]*repoQueue
	closed bool
}

// NewRunner constructs a jobs.Runner publishing job.progress and job.done events to pub.
func NewRunner(pub events.Publisher) *Runner {
	return &Runner{
		pub:    pub,
		jobs:   make(map[string]*jobEntry),
		queues: make(map[string]*repoQueue),
	}
}

// Submit enqueues fn to run asynchronously serialized per repoID (or global queue when repoID=="").
func (r *Runner) Submit(ctx context.Context, repoID string, kind domain.JobKind, fn TaskFunc) (domain.Job, error) {
	if fn == nil {
		return domain.Job{}, domain.NewError(domain.ErrInvalidArgument, "job function is required")
	}
	id := generateJobID()
	now := time.Now().UTC()

	// Derive a cancellable job context decoupled from short-lived HTTP request contexts.
	jobCtx, cancel := context.WithCancel(context.Background())

	entry := &jobEntry{
		job: domain.Job{
			ID:        id,
			Kind:      kind,
			RepoID:    repoID,
			State:     domain.JobQueued,
			Progress:  0,
			Message:   "queued",
			CreatedAt: now,
		},
		fn:     fn,
		ctx:    jobCtx,
		cancel: cancel,
		done:   make(chan struct{}),
	}

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		cancel()
		return domain.Job{}, domain.NewError(domain.ErrDaemonRequired, "job runner is shutting down")
	}
	r.jobs[id] = entry
	qKey := repoID
	if qKey == "" {
		qKey = "_global"
	}
	q, ok := r.queues[qKey]
	if !ok {
		q = &repoQueue{}
		r.queues[qKey] = q
	}
	r.mu.Unlock()

	r.emitProgress(ctx, entry.job)

	q.mu.Lock()
	q.pending = append(q.pending, entry)
	startWorker := !q.running
	if startWorker {
		q.running = true
	}
	q.mu.Unlock()

	if startWorker {
		go r.drainQueue(q)
	}
	return entry.job, nil
}

// Wait blocks until the specified job reaches a terminal state or ctx is cancelled.
func (r *Runner) Wait(ctx context.Context, jobID string) (domain.Job, error) {
	r.mu.Lock()
	entry, ok := r.jobs[jobID]
	r.mu.Unlock()
	if !ok {
		return domain.Job{}, domain.NewError(domain.ErrNotFound, "job not found")
	}
	select {
	case <-entry.done:
		return r.Get(jobID)
	case <-ctx.Done():
		return domain.Job{}, ctx.Err()
	}
}

// Get returns a snapshot of the job by ID.
func (r *Runner) Get(jobID string) (domain.Job, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	entry, ok := r.jobs[jobID]
	if !ok {
		return domain.Job{}, domain.NewError(domain.ErrNotFound, "job not found")
	}
	return cloneJob(entry.job), nil
}

// Cancel requests cancellation of a queued or running job.
func (r *Runner) Cancel(jobID string) error {
	r.mu.Lock()
	entry, ok := r.jobs[jobID]
	if !ok {
		r.mu.Unlock()
		return domain.NewError(domain.ErrNotFound, "job not found")
	}
	state := entry.job.State
	cancel := entry.cancel
	if state == domain.JobQueued {
		now := time.Now().UTC()
		entry.job.State = domain.JobCancelled
		entry.job.Message = "cancelled before start"
		entry.job.FinishedAt = &now
	}
	r.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	return nil
}

// ActiveCount returns the number of queued or running jobs.
func (r *Runner) ActiveCount() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	n := 0
	for _, e := range r.jobs {
		if e.job.State == domain.JobQueued || e.job.State == domain.JobRunning {
			n++
		}
	}
	return n
}

// Close marks the runner closed and cancels all active jobs.
func (r *Runner) Close() {
	r.mu.Lock()
	r.closed = true
	cancels := make([]context.CancelFunc, 0, len(r.jobs))
	for _, e := range r.jobs {
		if e.cancel != nil {
			cancels = append(cancels, e.cancel)
		}
	}
	r.mu.Unlock()

	for _, c := range cancels {
		c()
	}
}

func (r *Runner) drainQueue(q *repoQueue) {
	for {
		q.mu.Lock()
		if len(q.pending) == 0 {
			q.running = false
			q.mu.Unlock()
			return
		}
		entry := q.pending[0]
		q.pending = q.pending[1:]
		q.mu.Unlock()

		r.executeEntry(entry)
	}
}

func (r *Runner) executeEntry(entry *jobEntry) {
	defer close(entry.done)
	defer entry.cancel()

	r.mu.Lock()
	if entry.job.State == domain.JobCancelled || entry.ctx.Err() != nil {
		if entry.job.State != domain.JobCancelled {
			now := time.Now().UTC()
			entry.job.State = domain.JobCancelled
			entry.job.Message = "cancelled before start"
			entry.job.FinishedAt = &now
		}
		snap := cloneJob(entry.job)
		r.mu.Unlock()
		r.emitDone(context.Background(), snap, domain.NewError(domain.ErrInternal, "job cancelled"))
		return
	}
	runCtx := entry.ctx
	entry.job.State = domain.JobRunning
	entry.job.Message = "running"
	startSnap := cloneJob(entry.job)
	r.mu.Unlock()

	r.emitProgress(context.Background(), startSnap)

	report := func(progress float64, message string) {
		if progress < 0 {
			progress = 0
		}
		if progress > 1 {
			progress = 1
		}
		r.mu.Lock()
		entry.job.Progress = progress
		entry.job.Message = message
		snap := cloneJob(entry.job)
		r.mu.Unlock()
		r.emitProgress(context.Background(), snap)
	}

	result, err := entry.fn(runCtx, report)
	finished := time.Now().UTC()

	var doneErr *domain.APIError
	r.mu.Lock()
	entry.job.FinishedAt = &finished
	entry.job.Result = result
	switch {
	case err == nil:
		entry.job.State = domain.JobSucceeded
		entry.job.Progress = 1.0
		if entry.job.Message == "" || entry.job.Message == "running" {
			entry.job.Message = "completed"
		}
	case errors.Is(err, context.Canceled) || errors.Is(runCtx.Err(), context.Canceled):
		entry.job.State = domain.JobCancelled
		entry.job.Message = "cancelled"
		doneErr = domain.NewError(domain.ErrInternal, "job cancelled")
	default:
		entry.job.State = domain.JobFailed
		if apiErr, ok := domain.AsAPIError(err); ok {
			doneErr = apiErr
		} else {
			doneErr = domain.WrapError(domain.ErrInternal, "job failed", err)
		}
		entry.job.ErrorCode = doneErr.Code
		entry.job.Message = doneErr.Message
	}
	finalSnap := cloneJob(entry.job)
	r.mu.Unlock()

	r.emitDone(context.Background(), finalSnap, doneErr)
}

func (r *Runner) emitProgress(ctx context.Context, job domain.Job) {
	if r.pub == nil {
		return
	}
	_, _ = r.pub.Publish(ctx, domain.EventJobProgress, domain.JobProgressPayload{
		JobID:    job.ID,
		Kind:     job.Kind,
		RepoID:   job.RepoID,
		State:    job.State,
		Progress: job.Progress,
		Message:  job.Message,
	})
}

func (r *Runner) emitDone(ctx context.Context, job domain.Job, apiErr *domain.APIError) {
	if r.pub == nil {
		return
	}
	_, _ = r.pub.Publish(ctx, domain.EventJobDone, domain.JobDonePayload{
		JobID: job.ID,
		Kind:  job.Kind,
		OK:    job.State == domain.JobSucceeded,
		Error: apiErr,
	})
}

func cloneJob(j domain.Job) domain.Job {
	cp := j
	if j.FinishedAt != nil {
		t := *j.FinishedAt
		cp.FinishedAt = &t
	}
	if j.Result != nil {
		cp.Result = make(map[string]any, len(j.Result))
		for k, v := range j.Result {
			cp.Result[k] = v
		}
	}
	return cp
}

func generateJobID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return "job_" + hex.EncodeToString(b[:])
}
