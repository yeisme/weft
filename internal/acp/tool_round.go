package acp

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// One turn of the built-in Agent is a number of rounds: the model answers, the tools it asks for are carried
// out, and it is asked again. This file is that loop, the same for every kind of provider.

// errNextProvider says that a provider did not get through its first round for a reason another one may not
// have: no connection, too many requests, or a failure on its side.
var errNextProvider = errors.New("model provider unavailable")

// askedTool is one tool call a model asks for.
type askedTool struct {
	id, name string
	args     json.RawMessage
}

type toolResult struct {
	out string
	rec domain.AgentToolCall
}

// modelReply is one answer of a model.
type modelReply struct {
	text     string
	calls    []askedTool
	usage    domain.AgentUsage
	streamed bool // the words have been passed on already
	turn     any  // what the provider needs to see again as the model's part of the conversation
}

// dialect is how one kind of provider is spoken to.
type dialect interface {
	// send asks for the next answer. With closing set, those are added as the last words of the person and
	// no tool may be called.
	send(ctx context.Context, closing string) (*http.Response, error)
	// read takes in an answer that came with a 2xx status.
	read(ctx context.Context, resp *http.Response, emit func(StreamChunk)) (modelReply, error)
	// add puts the model's turn and the results of its tools into the conversation.
	add(reply modelReply, results []toolResult)
}

// toolJob is what the loop needs besides the conversation itself.
type toolJob struct {
	readOnly map[string]bool // tools marked as only reading
	closing  closingWords
	key      string // the provider's key, which must not appear in a reply
}

func (j toolJob) clean(text string) string {
	if j.key != "" {
		text = strings.ReplaceAll(text, j.key, "[REDACTED]")
	}
	return strings.TrimSpace(text)
}

// usageKind marks a chunk that carries what a model reported to use. It is counted and never shown.
const usageKind = "usage"

func reportUsage(emit func(StreamChunk), usage domain.AgentUsage) {
	if usage.Reported && emit != nil {
		emit(StreamChunk{Kind: usageKind, Metadata: map[string]any{"usage": usage}})
	}
}

// runToolRounds goes round until an answer asks for no tool, or a limit is reached. used is false when the
// first round did not get through, so that nothing has been done yet.
func (m *Manager) runToolRounds(ctx context.Context, d dialect, job toolJob, emit func(StreamChunk)) (reply string, used bool, calls []domain.AgentToolCall, err error) {
	began := time.Now()
	for round := 0; round < m.limits.rounds && (round == 0 || time.Since(began) < m.limits.duration); round++ {
		if ctx.Err() != nil {
			return "", true, calls, ctx.Err()
		}
		if round > 0 {
			emit(StreamChunk{Kind: "phase", Phase: PhaseThinking, StepID: "thinking", StepLabel: "Analyzing tool results"})
		}
		resp, err := d.send(ctx, "")
		if err != nil {
			switch {
			case ctx.Err() != nil:
				return "", true, calls, ctx.Err()
			case round == 0:
				return "", false, nil, errNextProvider
			}
			return "", true, calls, err
		}
		if resp.StatusCode/100 != 2 {
			resp.Body.Close()
			switch {
			case round > 0:
				return "", true, calls, errors.New("model provider rejected tool-loop step")
			case resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500:
				return "", false, nil, errNextProvider
			}
			return "", false, nil, nil // tools or pictures it does not take; the caller asks without
		}
		answer, err := d.read(ctx, resp, emit)
		reportUsage(emit, answer.usage)
		if ctx.Err() != nil {
			return "", true, calls, ctx.Err()
		}
		if err != nil {
			if round == 0 {
				return "", false, nil, nil
			}
			return "", true, calls, err
		}
		if len(answer.calls) == 0 {
			text := job.clean(answer.text)
			if text == "" {
				return "", true, calls, errors.New("empty tool-loop reply")
			}
			if !answer.streamed {
				emit(StreamChunk{Kind: "text", Content: text})
			}
			return text, true, calls, nil
		}
		results := m.runTools(ctx, answer.calls, job.readOnly, emit)
		for _, r := range results {
			calls = append(calls, r.rec)
		}
		d.add(answer, results)
	}
	reply, err = closeTurn(ctx, d, job, emit)
	return reply, true, calls, err
}

// closeTurn gets a last answer, in words only, that says where the work stands.
func closeTurn(ctx context.Context, d dialect, job toolJob, emit func(StreamChunk)) (string, error) {
	resp, err := d.send(ctx, job.closing.ask)
	if err == nil && resp.StatusCode/100 != 2 {
		resp.Body.Close()
	} else if err == nil {
		answer, readErr := d.read(ctx, resp, emit)
		reportUsage(emit, answer.usage)
		if text := job.clean(answer.text); readErr == nil && text != "" && ctx.Err() == nil {
			if !answer.streamed {
				emit(StreamChunk{Kind: "text", Content: text})
			}
			return text, nil
		}
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	emit(StreamChunk{Kind: "text", Content: job.closing.fallback})
	return job.closing.fallback, nil
}

// runTools carries out the calls of one round and returns what came back in the order of the calls. When
// every one of them only reads, they run side by side, up to four at once; otherwise one after the other.
func (m *Manager) runTools(ctx context.Context, calls []askedTool, readOnly map[string]bool, emit func(StreamChunk)) []toolResult {
	room := 1
	if !slices.ContainsFunc(calls, func(c askedTool) bool { return !onlyReads(c, readOnly) }) {
		room = parallelTools
	}
	slots := make(chan struct{}, room)
	results := make([]toolResult, len(calls))
	var wg sync.WaitGroup
	for i, call := range calls {
		slots <- struct{}{}
		finish := m.beginTool(ctx, call.name, call.args, emit) // announced as it starts, in the order of the calls
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() { <-slots }()
			results[i].out, results[i].rec = finish()
		}()
	}
	wg.Wait()
	return results
}

// onlyReads says whether a call cannot change anything. A tool marked as reading that is asked to apply what
// it found does change.
func onlyReads(call askedTool, readOnly map[string]bool) bool {
	var args struct {
		Apply bool `json:"apply"`
	}
	_ = json.Unmarshal(call.args, &args)
	return readOnly[call.name] && !args.Apply
}

// shortened keeps a tool result at a size a model can take in.
func shortened(out string) string {
	if len(out) > 6000 {
		return out[:6000] + "\n...[truncated]"
	}
	return out
}
