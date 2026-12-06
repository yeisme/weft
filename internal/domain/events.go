package domain

import (
	"encoding/json"
	"time"
)

// JobKind identifies a background or repository-serialized job type.
type JobKind string

const (
	JobValidate          JobKind = "validate"
	JobBuild             JobKind = "build"
	JobFixtureValidate   JobKind = "fixture_validate"
	JobRecipeConformance JobKind = "recipe_conformance"
	JobContractRefresh   JobKind = "contract_refresh"
	JobGitPull           JobKind = "git_pull"
	JobGitPush           JobKind = "git_push"
	JobVaultIngest       JobKind = "vault_ingest"
	JobVaultAnalyze      JobKind = "vault_analyze"
)

// JobState tracks the lifecycle state of a Job.
type JobState string

const (
	JobQueued    JobState = "queued"
	JobRunning   JobState = "running"
	JobSucceeded JobState = "succeeded"
	JobFailed    JobState = "failed"
	JobCancelled JobState = "cancelled"
)

// Job tracks asynchronous or serialized background work in the daemon.
type Job struct {
	ID         string         `json:"id"`
	Kind       JobKind        `json:"kind"`
	RepoID     string         `json:"repo_id,omitempty"`
	State      JobState       `json:"state"`
	Progress   float64        `json:"progress"`
	ErrorCode  ErrorCode      `json:"error_code,omitempty"`
	Message    string         `json:"message,omitempty"`
	Result     map[string]any `json:"result,omitempty"`
	CreatedAt  time.Time      `json:"created_at"`
	FinishedAt *time.Time     `json:"finished_at,omitempty"`
}

// EventType identifies domain SSE events emitted by the daemon EventHub.
type EventType string

const (
	EventRepoGitChanged  EventType = "repo.git.changed"
	EventSolutionChanged EventType = "solution.changed"
	EventRepoStatus      EventType = "repo.status"
	EventJobProgress     EventType = "job.progress"
	EventJobDone         EventType = "job.done"
	EventVaultAsset      EventType = "vault.asset"
	EventDaemonState     EventType = "daemon.state"
	EventResync          EventType = "resync"
)

// Event is a sequenced domain event broadcast over SSE with Last-Event-ID support.
type Event struct {
	ID        uint64          `json:"id"`
	Type      EventType       `json:"type"`
	Timestamp time.Time       `json:"timestamp"`
	Data      json.RawMessage `json:"data"`
}

// ChangeOrigin identifies whether a file change came from Weft or an external actor.
type ChangeOrigin string

const (
	OriginWeft     ChangeOrigin = "weft"
	OriginExternal ChangeOrigin = "external"
)

// SolutionChangedPayload is emitted for EventSolutionChanged.
type SolutionChangedPayload struct {
	Repo     string       `json:"repo"`
	Key      SolutionKey  `json:"key"`
	Revision string       `json:"revision"`
	RelPaths []string     `json:"rel_paths,omitempty"`
	Origin   ChangeOrigin `json:"origin"`
}

// RepoStatusPayload is emitted for EventRepoStatus.
type RepoStatusPayload struct {
	RepoID        string `json:"repo_id"`
	GitBranch     string `json:"git_branch,omitempty"`
	GitHead       string `json:"git_head,omitempty"`
	GitDirty      bool   `json:"git_dirty"`
	CatalogDigest string `json:"catalog_digest,omitempty"`
	SolutionCount int    `json:"solution_count"`
}

// JobProgressPayload is emitted for EventJobProgress.
type JobProgressPayload struct {
	JobID    string   `json:"job_id"`
	Kind     JobKind  `json:"kind"`
	RepoID   string   `json:"repo_id,omitempty"`
	State    JobState `json:"state"`
	Progress float64  `json:"progress"`
	Message  string   `json:"message,omitempty"`
}

// JobDonePayload is emitted for EventJobDone.
type JobDonePayload struct {
	JobID string    `json:"job_id"`
	Kind  JobKind   `json:"kind"`
	OK    bool      `json:"ok"`
	Error *APIError `json:"error,omitempty"`
}

// VaultAssetPayload is emitted for EventVaultAsset.
type VaultAssetPayload struct {
	Op       string `json:"op"` // "created" | "updated" | "analyzed" | "deleted"
	AssetID  string `json:"asset_id"`
	Revision int64  `json:"revision"`
}

// DaemonStatePayload is emitted for EventDaemonState.
type DaemonStatePayload struct {
	Role       string `json:"role"` // "leader" | "client" | "readonly"
	Mode       string `json:"mode"` // "rw" | "ro"
	ActiveJobs int    `json:"active_jobs"`
	Draining   bool   `json:"draining"`
}

// ResyncPayload is emitted when a client's Last-Event-ID falls behind the ring buffer.
type ResyncPayload struct {
	Reason        string `json:"reason"`
	OldestEventID uint64 `json:"oldest_event_id"`
	LatestEventID uint64 `json:"latest_event_id"`
}
