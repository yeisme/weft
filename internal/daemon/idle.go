package daemon

import (
	"net/http"
	"sync"
	"sync/atomic"
	"time"
)

type IdleMonitor struct {
	timeout, checkInterval time.Duration
	activeJobsFunc         func() int
	onIdle                 func()
	activeRequests         atomic.Int64
	activeSSE              atomic.Int64
	activeJobs             atomic.Int64
	lastActiveNano         atomic.Int64
	idleCh, stopCh         chan struct{}
	idleOnce, stopOnce     sync.Once
}

type IdleMonitorOptions struct {
	Timeout, CheckInterval time.Duration
	ActiveJobsFunc         func() int
	OnIdle                 func()
}

func NewIdleMonitor(opts IdleMonitorOptions) *IdleMonitor {
	check := opts.CheckInterval
	if check <= 0 && opts.Timeout > 0 {
		check = min(max(opts.Timeout/4, 10*time.Millisecond), time.Second)
	}
	m := &IdleMonitor{
		timeout: opts.Timeout, checkInterval: check, activeJobsFunc: opts.ActiveJobsFunc,
		onIdle: opts.OnIdle, idleCh: make(chan struct{}), stopCh: make(chan struct{}),
	}
	m.Touch()
	if m.timeout > 0 {
		go m.loop()
	}
	return m
}

func (m *IdleMonitor) Touch() {
	if m != nil {
		m.lastActiveNano.Store(time.Now().UnixNano())
	}
}

func (m *IdleMonitor) beginCounter(c *atomic.Int64) func() {
	if m == nil {
		return func() {}
	}
	c.Add(1)
	m.Touch()
	var once sync.Once
	return func() {
		once.Do(func() {
			c.Add(-1)
			m.Touch()
		})
	}
}

func (m *IdleMonitor) BeginRequest() func() { return m.beginCounter(&m.activeRequests) }
func (m *IdleMonitor) BeginSSE() func()     { return m.beginCounter(&m.activeSSE) }
func (m *IdleMonitor) BeginJob() func()     { return m.beginCounter(&m.activeJobs) }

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
	return max(0, total)
}

func (m *IdleMonitor) IdleCh() <-chan struct{} { return m.idleCh }

func (m *IdleMonitor) Stop() {
	if m != nil {
		m.stopOnce.Do(func() { close(m.stopCh) })
	}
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
			if now.Sub(time.Unix(0, m.lastActiveNano.Load())) >= m.timeout {
				m.idleOnce.Do(func() {
					close(m.idleCh)
					if m.onIdle != nil {
						m.onIdle()
					}
				})
				return
			}
		}
	}
}
