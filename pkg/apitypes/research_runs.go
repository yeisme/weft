package apitypes

import "time"

// Research started from pasted links. Routes, all under /api/v1:
//
//	POST   research/runs                  StartResearchRunRequest  -> 202 StartResearchRunResponse, before anything is read
//	GET    research/runs                  ?status=&asset_id=&session_id=&unread=1&limit=  -> ListResearchRunsResponse
//	GET    research/runs/{id}             -> ResearchRunDTO
//	POST   research/runs/{id}:cancel      -> ResearchRunDTO
//	POST   research/runs/{id}:steer       SteerResearchRunRequest  -> ResearchRunDTO
//	POST   research/runs/{id}:retry       -> 202 StartResearchRunResponse (reads what is missing, keeps the conversation)
//	POST   research/runs/{id}:mark-read   -> ResearchRunDTO
//	POST   research/runs/{id}:apply       DecideResearchRequest    -> ResearchRunDTO
//	POST   research/runs/{id}:dismiss     DecideResearchRequest    -> ResearchRunDTO
//	DELETE research/runs/{id}             -> 204, the saved links stay
//	GET    research/settings              -> ResearchSettingsDTO
//	PUT    research/settings              ResearchSettingsDTO      -> ResearchSettingsDTO
type StartResearchRunRequest struct {
	URLs      []string           `json:"urls"`                 // 1 to 10; the same page twice counts once
	Question  string             `json:"question,omitempty"`   // what the person wrote beside the links
	Origin    string             `json:"origin"`               // composer, library, capture, extension, cli
	SessionID string             `json:"session_id,omitempty"` // continue this conversation; empty starts one
	AgentID   string             `json:"agent_id,omitempty"`   // empty: the one from the settings
	Provider  string             `json:"provider_id,omitempty"`
	Model     string             `json:"model,omitempty"`
	Locale    string             `json:"locale,omitempty"`
	Tags      []string           `json:"tags,omitempty"` // put on the saved links, because the person typed them
	FolderID  string             `json:"collection_id,omitempty"`
	Snapshots map[string]string  `json:"html_snapshots,omitempty"` // by URL: the page as the person's own browser shows it
	Limits    *ResearchLimitsDTO `json:"limits,omitempty"`
}

type StartResearchRunResponse struct {
	Run    ResearchRunDTO `json:"run"`
	Merged int            `json:"merged"` // links left out because they were there twice
}

type SteerResearchRunRequest struct {
	Text string `json:"text"`
}

type DecideResearchRequest struct {
	SuggestionIDs []string `json:"suggestion_ids"`
}

type ListResearchRunsResponse struct {
	Items  []ResearchRunDTO `json:"items"`
	Unread int              `json:"unread"`
	Active int              `json:"active"`
}

type ResearchLimitsDTO struct {
	MaxPages    int `json:"max_pages"`
	MaxSearches int `json:"max_searches"`
	MaxMinutes  int `json:"max_minutes"`
}

type ResearchSettingsDTO struct {
	Auto       bool              `json:"auto"`
	AgentID    string            `json:"agent_id"`
	ProviderID string            `json:"provider_id"`
	Model      string            `json:"model"`
	Limits     ResearchLimitsDTO `json:"limits"`
	// Read only: who would do it now, whether it can search, and which Agents may be chosen.
	Effective ResearchAgentDTO   `json:"effective"`
	Choices   []ResearchAgentDTO `json:"choices"`
}

// ResearchAgentDTO says what an Agent can do for research. Usable is false for one Weft cannot run without its tools.
type ResearchAgentDTO struct {
	AgentID string `json:"agent_id"`
	Name    string `json:"name"`
	Usable  bool   `json:"usable"`
	Search  string `json:"search"`           // own, mcp, or none
	Reason  string `json:"reason,omitempty"` // has_tools, no_provider, not_installed
}

type ResearchRunDTO struct {
	ID          string                  `json:"id"`
	SessionID   string                  `json:"session_id,omitempty"`
	Origin      string                  `json:"origin"`
	Title       string                  `json:"title"`
	Question    string                  `json:"question,omitempty"`
	AgentID     string                  `json:"agent_id,omitempty"`
	AgentName   string                  `json:"agent_name,omitempty"`
	Model       string                  `json:"model,omitempty"`
	Status      string                  `json:"status"` // queued, running, done, partial, failed, cancelled, interrupted
	Phase       string                  `json:"phase"`  // queued, reading, choosing, searching, writing, matching, finished
	Note        string                  `json:"note"`
	Links       []ResearchLinkDTO       `json:"links"`
	Steps       []ResearchStepDTO       `json:"steps"`
	Sources     []ResearchRunSourceDTO  `json:"sources"`
	Report      *ResearchReportDTO      `json:"report,omitempty"`
	Suggestions []ResearchSuggestionDTO `json:"suggestions"`
	Counts      ResearchCountsDTO       `json:"counts"`
	Limits      ResearchLimitsDTO       `json:"limits"`
	Usage       *AgentUsageDTO          `json:"usage,omitempty"`
	Error       string                  `json:"error,omitempty"`
	Read        bool                    `json:"read"`
	CreatedAt   time.Time               `json:"created_at"`
	StartedAt   *time.Time              `json:"started_at,omitempty"`
	FinishedAt  *time.Time              `json:"finished_at,omitempty"`
	UpdatedAt   time.Time               `json:"updated_at"`
}

type ResearchCountsDTO struct {
	Read     int `json:"read"`     // pages whose text was read
	Failed   int `json:"failed"`   // pages that could not be read
	Searches int `json:"searches"` //
}

type ResearchLinkDTO struct {
	URL     string `json:"url"`
	Title   string `json:"title"`
	Host    string `json:"host"`
	Icon    string `json:"icon,omitempty"`
	AssetID string `json:"asset_id,omitempty"`
	Status  string `json:"status"`           // waiting, reading, ready, failed
	Notice  string `json:"notice,omitempty"` // login, script, missing, blocked, robots, too_large, timeout, unsupported, certificate, unreachable
}

type ResearchStepDTO struct {
	ID         string `json:"id"`
	Kind       string `json:"kind"` // read, search, say, write, match, steer
	Label      string `json:"label"`
	URL        string `json:"url,omitempty"`
	Status     string `json:"status"` // running, ok, failed, skipped
	Note       string `json:"note,omitempty"`
	StartedAt  string `json:"started_at,omitempty"`
	FinishedAt string `json:"finished_at,omitempty"`
}

type ResearchRunSourceDTO struct {
	N         int    `json:"n"`
	URL       string `json:"url"`
	Title     string `json:"title"`
	Site      string `json:"site"`
	From      string `json:"from"`   // given, linked, searched
	Status    string `json:"status"` // ok, or the notice of a page that could not be read
	Excerpt   string `json:"excerpt,omitempty"`
	FetchedAt string `json:"fetched_at,omitempty"`
}

type ResearchReportDTO struct {
	Headline string             `json:"headline"`
	Points   []ResearchPointDTO `json:"points"`
	Related  []ResearchMatchDTO `json:"related"`
	Gaps     []string           `json:"gaps"`
	Next     []string           `json:"next"`
	Markdown string             `json:"markdown"`
	By       string             `json:"by"` // agent, or weft when no model was available
}

type ResearchPointDTO struct {
	Text     string `json:"text"`
	Sources  []int  `json:"sources"`
	Inferred bool   `json:"inferred"`
}

type ResearchMatchDTO struct {
	AssetID string `json:"asset_id"`
	Title   string `json:"title"`
	Why     string `json:"why"`
}

type ResearchSuggestionDTO struct {
	ID       string         `json:"id"`
	Kind     string         `json:"kind"` // tags, folder, note, save_page, watch
	Title    string         `json:"title"`
	Detail   string         `json:"detail,omitempty"`
	AssetIDs []string       `json:"asset_ids"`
	Payload  map[string]any `json:"payload"`
	State    string         `json:"state"` // open, applied, dismissed
}

// ResearchRunEvent is the payload of the SSE event research.run. It carries only what changed; Studio merges it into the
// run it already has and asks for the whole run when status leaves queued and running.
type ResearchRunEvent struct {
	RunID     string            `json:"run_id"`
	SessionID string            `json:"session_id,omitempty"`
	Status    string            `json:"status"`
	Phase     string            `json:"phase"`
	Note      string            `json:"note"`
	Title     string            `json:"title,omitempty"`
	Step      *ResearchStepDTO  `json:"step,omitempty"`
	Links     []ResearchLinkDTO `json:"links,omitempty"`
	Counts    ResearchCountsDTO `json:"counts"`
	UpdatedAt time.Time         `json:"updated_at"`
}

// AgentUsageDTO is what the model or the tool reported. It is left out when nothing was reported; Weft never estimates.
type AgentUsageDTO struct {
	InputTokens  int64   `json:"input_tokens"`
	OutputTokens int64   `json:"output_tokens"`
	CachedTokens int64   `json:"cached_tokens,omitempty"`
	CostUSD      float64 `json:"cost_usd,omitempty"`
}
