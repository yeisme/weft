package daemon

import (
	"net/http"
	"sync"
	"sync/atomic"
	"time"
)

// IdleMonitor tracks active HTTP requests, SSE streams, and background jobs so
// a detached daemon exits cleanly once completely idle for Timeout.
type IdleMonitor struct {
	timeout        time.Duration
	checkInterval  time.Duration
	activeJobsFunc func() int
	onIdle         func()

	activeRequests atomic.Int64
	activeSSE      atomic.Int64
	activeJobs     atomic.Int64
	lastActiveNano atomic.Int64

	idleCh   chan struct{}
	stopCh   chan struct{}
	idleOnce sync.Once
	stopOnce sync.Once
}

// IdleMonitorOptions configures an IdleMonitor.
type IdleMonitorOptions struct {
	Timeout        time.Duration
	CheckInterval  time.Duration
	ActiveJobsFunc func() int
	OnIdle         func()
}

// NewIdleMonitor creates and starts an IdleMonitor. If opts.Timeout <= 0, the
// monitor tracks activity counters without auto-triggering shutdown.
func NewIdleMonitor(opts IdleMonitorOptions) *IdleMonitor {
	check := opts.CheckInterval
	if check <= 0 && opts.Timeout > 0 {
		check = opts.Timeout / 4
		if check < 10*time.Millisecond {
			check = 10 * time.Millisecond
		}
		if check > time.Second {
			check = time.Second
		}
	}

	m := &IdleMonitor{
		timeout:        opts.Timeout,
		checkInterval:  check,
		activeJobsFunc: opts.ActiveJobsFunc,
		onIdle:         opts.OnIdle,
		idleCh:         make(chan struct{}),
		stopCh:         make(chan struct{}),
	}
	m.Touch()

	if m.timeout > 0 {
		go m.loop()
	}
	return m
}

// Touch records recent activity, resetting the idle countdown.
func (m *IdleMonitor) Touch() {
	if m == nil {
		return
	}
	m.lastActiveNano.Store(time.Now().UnixNano())
}

// BeginRequest increments the active HTTP request count and returns a release func.
func (m *IdleMonitor) BeginRequest() func() {
	if m == nil {
		return func() {}
	}
	m.activeRequests.Add(1)
	m.Touch()
	var once sync.Once
	return func() {
		once.Do(func() {
			m.activeRequests.Add(-1)
			m.Touch()
		})
	}
}

// BeginSSE increments the active SSE connection count and returns a release func.
func (m *IdleMonitor) BeginSSE() func() {
	if m == nil {
		return func() {}
	}
	m.activeSSE.Add(1)
	m.Touch()
	var once sync.Once
	return func() {
		once.Do(func() {
			m.activeSSE.Add(-1)
			m.Touch()
		})
	}
}

// BeginJob increments the active background job count and returns a release func.
func (m *IdleMonitor) BeginJob() func() {
	if m == nil {
		return func() {}
	}
	m.activeJobs.Add(1)
	m.Touch()
	var once sync.Once
	return func() {
		once.Do(func() {
			m.activeJobs.Add(-1)
			m.Touch()
		})
	}
}

// WrapHTTP returns an http.Handler middleware that tracks every HTTP request
// and resets the idle timer on request entry and completion.
func (m *IdleMonitor) WrapHTTP(next http.Handler) http.Handler {
	if m == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		done := m.BeginRequest()
		defer done()
		next.ServeHTTP(w, r)
	})
}

// ActiveCount returns the total number of currently active requests, SSE streams, and jobs.
func (m *IdleMonitor) ActiveCount() int64 {
	if m == nil {
		return 0
	}
	total := m.activeRequests.Load() + m.activeSSE.Load() + m.activeJobs.Load()
	if m.activeJobsFunc != nil {
		if ext := m.activeJobsFunc(); ext > 0 {
			total += int64(ext)
		}
	}
	if total < 0 {
		return 0
	}
	return total
}

// IdleCh returns a channel that is closed once the daemon has remained idle for Timeout.
func (m *IdleMonitor) IdleCh() <-chan struct{} {
	return m.idleCh
}

// Stop terminates the background idle check goroutine cleanly.
func (m *IdleMonitor) Stop() {
	if m == nil {
		return
	}
	m.stopOnce.Do(func() {
		close(m.stopCh)
	})
}

func (m *IdleMonitor) loop() {
	ticker := time.NewTicker(m.checkInterval)
	defer ticker.Stop()

	for {
		select {
		case <-m.stopCh:
			return
		case now := <-ticker.C:
			if m.ActiveCount() > 0 {
				m.lastActiveNano.Store(now.UnixNano())
				continue
			}
			last := time.Unix(0, m.lastActiveNano.Load())
			if now.Sub(last) >= m.timeout {
				m.triggerIdle()
				return
			}
		}
	}
}

func (m *IdleMonitor) triggerIdle() {
	m.idleOnce.Do(func() {
		close(m.idleCh)
		if m.onIdle != nil {
			m.onIdle()
		}
	})
}
