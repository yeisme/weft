package acp

import (
	"strconv"

	"github.com/yeisme/weft/internal/domain"
)

const toolStatusRunning = "running"

// toolSteps folds what a peer reports about its tool calls (the announcement, the permission
// request and the updates) into one step per toolCallId with at most one outcome. One goroutine
// uses it at a time: the read loop, then RunACPPrompt once that has ended.
type toolSteps struct {
	byID  map[string]*domain.AgentToolCall
	order []string
}

// report folds one report into its call and returns the chunk to publish: tool_start while the call
// is running, one tool chunk for its outcome, and nothing after that, so a refused call stays
// refused.
func (s *toolSteps) report(ch StreamChunk) (StreamChunk, bool) {
	id := ch.StepID
	if id == "" {
		id = "acp_call_" + strconv.Itoa(len(s.order)+1) // nothing to fold by: a step of its own
	}
	call := s.byID[id]
	if call == nil {
		if s.byID == nil {
			s.byID = map[string]*domain.AgentToolCall{}
		}
		call = &domain.AgentToolCall{Status: toolStatusRunning}
		s.byID[id], s.order = call, append(s.order, id)
	} else if call.Status != toolStatusRunning {
		return StreamChunk{}, false
	}
	// A report carries only what changed, so what the step already has is kept.
	call.Tool = firstNonEmpty(ch.ToolName, call.Tool)
	call.ArgsSummary = firstNonEmpty(ch.ArgsSummary, call.ArgsSummary)
	call.ResultPreview = firstNonEmpty(ch.ResultPreview, call.ResultPreview)
	call.Status = firstNonEmpty(ch.Status, call.Status)
	return stepChunk(id, *call), true
}

// finish gives each call still running the outcome of the turn and publishes it, then hands every
// call to record, if set, in the order they appeared.
func (s *toolSteps) finish(status string, publish func(StreamChunk), record func(domain.AgentToolCall)) {
	for _, id := range s.order {
		call := *s.byID[id]
		if call.Status == toolStatusRunning {
			call.Status = status
			publish(stepChunk(id, call))
		}
		if record == nil {
			continue
		}
		call.Tool = stepName(call)
		if domain.ValidatePublicData(call) != nil {
			call.ResultPreview = "" // a run with one unsafe field is not saved at all
		}
		record(call)
	}
}

func stepName(call domain.AgentToolCall) string {
	return firstNonEmpty(call.Tool, call.ArgsSummary, "Tool call")
}

func stepChunk(id string, call domain.AgentToolCall) StreamChunk {
	kind := "tool"
	if call.Status == toolStatusRunning {
		kind = "tool_start"
	}
	name := stepName(call)
	return StreamChunk{
		Kind: kind, StepID: id, ToolName: name, StepLabel: name, Status: call.Status,
		Content: call.ResultPreview, ResultPreview: call.ResultPreview, ArgsSummary: call.ArgsSummary,
	}
}
