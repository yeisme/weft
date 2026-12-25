package acp

import (
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// progressEvery is the most often the stored row of a running turn is written.
const progressEvery = 500 * time.Millisecond

// turnRecorder holds what a running turn has said and used, and writes its row after changes.
type turnRecorder struct {
	changed, quit, done chan struct{}
	stopping            sync.Once

	mu    sync.Mutex
	text  strings.Builder
	usage domain.AgentUsage
}

// recordTurn starts writing: at once after the first change, then at most every progressEvery.
func recordTurn(write func()) *turnRecorder {
	r := &turnRecorder{changed: make(chan struct{}, 1), quit: make(chan struct{}), done: make(chan struct{})}
	go func() {
		defer close(r.done)
		for {
			select {
			case <-r.quit:
				return
			case <-r.changed:
			}
			write()
			select {
			case <-r.quit:
				return
			case <-time.After(progressEvery):
			}
		}
	}()
	return r
}

func (r *turnRecorder) touch() {
	select {
	case r.changed <- struct{}{}:
	default:
	}
}

// stop ends the writing and returns once no write is under way, so the final one is the last.
func (r *turnRecorder) stop() {
	r.stopping.Do(func() { close(r.quit) })
	<-r.done
}

func (r *turnRecorder) say(delta string) {
	r.mu.Lock()
	r.text.WriteString(delta)
	r.mu.Unlock()
	r.touch()
}

func (r *turnRecorder) use(u domain.AgentUsage) {
	r.mu.Lock()
	r.usage = r.usage.Add(u)
	r.mu.Unlock()
}

// sofar is the reply as far as it is written, and what has been reported as used.
func (r *turnRecorder) sofar() (string, domain.AgentUsage) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.text.String(), r.usage
}
