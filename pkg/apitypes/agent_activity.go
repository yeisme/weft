package apitypes

import "time"

// What the Agents did, are doing and wait for, newest first. Every entry can be opened by its conversation or by its
// first asset, except what a skill was asked outside of a conversation. A finished research is left out when both its
// conversation and its cards are gone. Routes, all under /api/v1:
//
//	GET    agent/activity                       ?limit=&before=<created_at>  -> AgentActivityResponse
//	POST   agent/activity:mark-read             MarkActivityReadRequest      -> AgentActivityResponse
//	PATCH  agent/sessions/{id}                  PatchAgentSessionRequest     -> AgentSessionDTO
//	DELETE agent/sessions/{id}                  -> 204; stops a running turn, removes messages, runs and waiting messages
//	GET    agent/sessions/{id}/queue            -> AgentQueueResponse
//	PATCH  agent/sessions/{id}/queue/{turn_id}  PatchQueuedTurnRequest       -> AgentQueueResponse
//	DELETE agent/sessions/{id}/queue/{turn_id}  -> AgentQueueResponse
//	POST   agent/sessions/{id}:redirect         AgentPromptRequest           -> AgentPromptResponse; stops the turn, runs this one next
//	POST   agent/sessions/{id}:resume           -> AgentQueueResponse; after a restart, runs the first waiting message
//	POST   agent/sessions/{id}:rewind           RewindSessionRequest         -> RewindSessionResponse; to edit or ask again
//	POST   agent/sessions/{id}/cancel           CancelRunRequest (optional)  -> CancelAgentSessionResponse
type AgentActivityItemDTO struct {
	ID         string         `json:"id"`     // of the run
	Kind       string         `json:"kind"`   // chat, research, task
	Title      string         `json:"title"`  // what was asked, on one line
	Status     string         `json:"status"` // queued, running, ok, partial, failed, cancelled, interrupted
	Phase      string         `json:"phase,omitempty"`
	Note       string         `json:"note,omitempty"` // the current step, or the first line of the result
	SessionID  string         `json:"session_id,omitempty"`
	AgentID    string         `json:"agent_id,omitempty"`
	AgentSlug  string         `json:"agent_slug,omitempty"`
	AgentName  string         `json:"agent_name,omitempty"`
	AssetIDs   []string       `json:"asset_ids"` // of a research: its cards that are still in the library
	NeedsYou   bool           `json:"needs_you"` // proposals or suggestions nobody has decided on
	Read       bool           `json:"read"`
	Usage      *AgentUsageDTO `json:"usage,omitempty"`
	Error      string         `json:"error,omitempty"`
	DurationMS int64          `json:"duration_ms,omitempty"`
	CreatedAt  time.Time      `json:"created_at"`
	FinishedAt *time.Time     `json:"finished_at,omitempty"`
}

type AgentActivityResponse struct {
	Items  []AgentActivityItemDTO `json:"items"`
	Active int                    `json:"active"` // of all, not only of Items
	Unread int                    `json:"unread"` // finished and not yet looked at
}

type MarkActivityReadRequest struct {
	IDs []string `json:"ids,omitempty"`
	All bool     `json:"all,omitempty"`
}

type PatchAgentSessionRequest struct {
	Title *string `json:"title,omitempty"`
}

type AgentQueueItemDTO struct {
	TurnID    string    `json:"turn_id"`
	Prompt    string    `json:"prompt"`
	AssetIDs  []string  `json:"asset_ids"`
	CreatedAt time.Time `json:"created_at"`
}

type AgentQueueResponse struct {
	Items  []AgentQueueItemDTO `json:"items"`
	Paused bool                `json:"paused"` // left over from before a restart; nothing runs until :resume
}

type PatchQueuedTurnRequest struct {
	Prompt string `json:"prompt"`
}

type CancelRunRequest struct {
	Queue bool `json:"queue,omitempty"` // also drop the messages that wait
}

type RewindSessionRequest struct {
	MessageID string `json:"message_id"` // this message and everything after it is removed
}

type RewindSessionResponse struct {
	Session AgentSessionDTO `json:"session"`
	Removed int             `json:"removed"`
	Prompt  string          `json:"prompt"` // the first removed message of the person, to edit or send again
}
