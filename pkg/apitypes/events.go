package apitypes

import (
	"encoding/json"
	"time"
)

// CreateJobRequest is the body for POST /api/v1/repos/{r}/jobs.
type CreateJobRequest struct {
	Kind   string         `json:"kind"`
	Params map[string]any `json:"params,omitempty"`
}

// JobDTO describes an asynchronous or repository-serialized job.
type JobDTO struct {
	ID         string         `json:"id"`
	Kind       string         `json:"kind"`
	RepoID     string         `json:"repo_id,omitempty"`
	State      string         `json:"state"`
	Progress   float64        `json:"progress"`
	ErrorCode  string         `json:"error_code,omitempty"`
	Message    string         `json:"message,omitempty"`
	Result     map[string]any `json:"result,omitempty"`
	CreatedAt  time.Time      `json:"created_at"`
	FinishedAt *time.Time     `json:"finished_at,omitempty"`
}

// SSEEventDTO is the serialized payload structure emitted on GET /api/v1/events.
type SSEEventDTO struct {
	ID        uint64          `json:"id"`
	Type      string          `json:"type"`
	Timestamp time.Time       `json:"timestamp"`
	Data      json.RawMessage `json:"data"`
}

// SolutionChangedEventDTO is the data payload for SSE event "solution.changed".
type SolutionChangedEventDTO struct {
	Repo     string         `json:"repo"`
	Key      SolutionKeyDTO `json:"key"`
	Revision string         `json:"revision"`
	RelPaths []string       `json:"rel_paths,omitempty"`
	Origin   string         `json:"origin"` // "weft" | "external"
}

// RepoStatusEventDTO is the data payload for SSE event "repo.status".
type RepoStatusEventDTO struct {
	RepoID        string `json:"repo_id"`
	GitBranch     string `json:"git_branch,omitempty"`
	GitHead       string `json:"git_head,omitempty"`
	GitDirty      bool   `json:"git_dirty"`
	CatalogDigest string `json:"catalog_digest,omitempty"`
	SolutionCount int    `json:"solution_count"`
}

// JobProgressEventDTO is the data payload for SSE event "job.progress".
type JobProgressEventDTO struct {
	JobID    string  `json:"job_id"`
	Kind     string  `json:"kind"`
	RepoID   string  `json:"repo_id,omitempty"`
	State    string  `json:"state"`
	Progress float64 `json:"progress"`
	Message  string  `json:"message,omitempty"`
}

// JobDoneEventDTO is the data payload for SSE event "job.done".
type JobDoneEventDTO struct {
	JobID string       `json:"job_id"`
	Kind  string       `json:"kind"`
	OK    bool         `json:"ok"`
	Error *ErrorDetail `json:"error,omitempty"`
}

// VaultAssetEventDTO is the data payload for SSE event "vault.asset".
type VaultAssetEventDTO struct {
	Op       string `json:"op"`
	AssetID  string `json:"asset_id"`
	Revision int64  `json:"revision"`
}

// DaemonStateEventDTO is the data payload for SSE event "daemon.state".
type DaemonStateEventDTO struct {
	Role       string `json:"role"`
	Mode       string `json:"mode"`
	ActiveJobs int    `json:"active_jobs"`
	Draining   bool   `json:"draining"`
}

// ResyncEventDTO is the data payload for SSE event "resync".
type ResyncEventDTO struct {
	Reason        string `json:"reason"`
	OldestEventID uint64 `json:"oldest_event_id"`
	LatestEventID uint64 `json:"latest_event_id"`
}
