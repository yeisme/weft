package domain

import "time"

// Research started from links somebody pasted. A ResearchWatch reads the same pages again and again; a ResearchRun reads
// a few pages once, follows what matters, and leaves a report under the links.

type ResearchRunState string

const (
	ResearchRunQueued      ResearchRunState = "queued"
	ResearchRunRunning     ResearchRunState = "running"
	ResearchRunDone        ResearchRunState = "done"
	ResearchRunPartial     ResearchRunState = "partial" // there is a report, but something it needed was missing
	ResearchRunFailed      ResearchRunState = "failed"
	ResearchRunCancelled   ResearchRunState = "cancelled"
	ResearchRunInterrupted ResearchRunState = "interrupted" // the daemon stopped while it ran
)

// Open says the run is waiting or working.
func (s ResearchRunState) Open() bool { return s == ResearchRunQueued || s == ResearchRunRunning }

type ResearchPhase string

const (
	ResearchPhaseQueued    ResearchPhase = "queued"
	ResearchPhaseReading   ResearchPhase = "reading"
	ResearchPhaseChoosing  ResearchPhase = "choosing" // the Agent decides what to open next
	ResearchPhaseSearching ResearchPhase = "searching"
	ResearchPhaseWriting   ResearchPhase = "writing"
	ResearchPhaseMatching  ResearchPhase = "matching" // the report is compared with the library, without the network
	ResearchPhaseFinished  ResearchPhase = "finished"
)

type ResearchOrigin string

const (
	ResearchFromComposer  ResearchOrigin = "composer"
	ResearchFromLibrary   ResearchOrigin = "library"
	ResearchFromCapture   ResearchOrigin = "capture"
	ResearchFromExtension ResearchOrigin = "extension"
	ResearchFromCLI       ResearchOrigin = "cli"
)

func (o ResearchOrigin) Valid() bool {
	switch o {
	case ResearchFromComposer, ResearchFromLibrary, ResearchFromCapture, ResearchFromExtension, ResearchFromCLI:
		return true
	}
	return false
}

type ResearchRun struct {
	ID          string               `json:"id"`
	SessionID   string               `json:"session_id"`
	Origin      ResearchOrigin       `json:"origin"`
	Title       string               `json:"title"`
	Question    string               `json:"question"`
	Locale      string               `json:"locale"`
	AgentID     string               `json:"agent_id"`
	ProviderID  string               `json:"provider_id"`
	Model       string               `json:"model"`
	Status      ResearchRunState     `json:"status"`
	Phase       ResearchPhase        `json:"phase"`
	Note        string               `json:"note"`
	Links       []ResearchLink       `json:"links"`
	Steps       []ResearchStep       `json:"steps"`
	Sources     []ResearchRunSource  `json:"sources"`
	Report      ResearchReport       `json:"report"`
	Suggestions []ResearchSuggestion `json:"suggestions"`
	Limits      ResearchLimits       `json:"limits"`
	Usage       AgentUsage           `json:"usage"`
	Error       string               `json:"error"`
	ReadAt      time.Time            `json:"read_at"`
	CreatedAt   time.Time            `json:"created_at"`
	StartedAt   time.Time            `json:"started_at"`
	FinishedAt  time.Time            `json:"finished_at"`
	UpdatedAt   time.Time            `json:"updated_at"`
}

// ResearchLink is one link the person gave.
type ResearchLink struct {
	URL     string `json:"url"`
	Title   string `json:"title"`
	Host    string `json:"host"`
	Icon    string `json:"icon"`
	AssetID string `json:"asset_id"`
	Status  string `json:"status"` // waiting, reading, ready, failed
	Notice  string `json:"notice"` // a webpage notice
}

// ResearchStep is one line of what happened, in words for the person who asked, in the locale of the run.
type ResearchStep struct {
	ID         string `json:"id"`
	Kind       string `json:"kind"` // read, search, say, write, match, steer
	Label      string `json:"label"`
	URL        string `json:"url,omitempty"`
	Status     string `json:"status"` // running, ok, failed, skipped
	Note       string `json:"note,omitempty"`
	StartedAt  string `json:"started_at,omitempty"`
	FinishedAt string `json:"finished_at,omitempty"`
}

// ResearchRunSource is one page the run opened or tried to open. N is the number the report cites.
type ResearchRunSource struct {
	N         int    `json:"n"`
	URL       string `json:"url"`
	Title     string `json:"title"`
	Site      string `json:"site"`
	From      string `json:"from"`   // given, linked, searched
	Status    string `json:"status"` // ok or a webpage notice
	Excerpt   string `json:"excerpt,omitempty"`
	FetchedAt string `json:"fetched_at,omitempty"`
}

// ResearchReport keeps what was found apart from what is only concluded and from what could not be found.
type ResearchReport struct {
	Headline string          `json:"headline"`
	Points   []ResearchPoint `json:"points"`
	Related  []ResearchMatch `json:"related"`
	Gaps     []string        `json:"gaps"`
	Next     []string        `json:"next"`
	Markdown string          `json:"markdown"` // the same report as text: for the conversation, copying and search
	By       string          `json:"by"`       // agent, or weft when no model was available
}

type ResearchPoint struct {
	Text     string `json:"text"`
	Sources  []int  `json:"sources"`
	Inferred bool   `json:"inferred"` // concluded from the sources, not said by them
}

// ResearchMatch names something in the library the report has to do with.
type ResearchMatch struct {
	AssetID string `json:"asset_id"`
	Title   string `json:"title"`
	Why     string `json:"why"`
}

// ResearchSuggestion is a change the person can accept. Nothing here has happened until State is applied.
type ResearchSuggestion struct {
	ID        string         `json:"id"`
	Kind      string         `json:"kind"` // tags, folder, note, save_page, watch
	Title     string         `json:"title"`
	Detail    string         `json:"detail,omitempty"`
	AssetIDs  []string       `json:"asset_ids"`
	Payload   map[string]any `json:"payload"`
	State     string         `json:"state"` // open, applied, dismissed
	ChangeIDs []string       `json:"change_ids,omitempty"`
}

type ResearchLimits struct {
	MaxPages    int `json:"max_pages"`
	MaxSearches int `json:"max_searches"`
	MaxMinutes  int `json:"max_minutes"`
}

// Clamp keeps the limits inside what one run may ever do, and fills in the defaults.
func (l ResearchLimits) Clamp() ResearchLimits {
	pick := func(v, def, top int) int {
		if v <= 0 {
			return def
		}
		return min(v, top)
	}
	return ResearchLimits{MaxPages: pick(l.MaxPages, 12, 40), MaxSearches: max(0, min(l.MaxSearches, 20)), MaxMinutes: pick(l.MaxMinutes, 10, 60)}
}

type ResearchSettings struct {
	Auto       bool           `json:"auto"`
	AgentID    string         `json:"agent_id"`
	ProviderID string         `json:"provider_id"`
	Model      string         `json:"model"`
	Limits     ResearchLimits `json:"limits"`
	UpdatedAt  time.Time      `json:"updated_at"`
}

// AgentUsage is what a model or a tool reported about itself. Weft never estimates: Reported is false when nothing came.
type AgentUsage struct {
	InputTokens  int64   `json:"input_tokens"`
	OutputTokens int64   `json:"output_tokens"`
	CachedTokens int64   `json:"cached_tokens"`
	CostUSD      float64 `json:"cost_usd"`
	Reported     bool    `json:"reported"`
}

// Add sums two reports. The sum counts as reported when either side is.
func (u AgentUsage) Add(o AgentUsage) AgentUsage {
	return AgentUsage{
		InputTokens: u.InputTokens + o.InputTokens, OutputTokens: u.OutputTokens + o.OutputTokens,
		CachedTokens: u.CachedTokens + o.CachedTokens, CostUSD: u.CostUSD + o.CostUSD, Reported: u.Reported || o.Reported,
	}
}
