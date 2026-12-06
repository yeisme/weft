package apitypes

import "time"

type DiffFileDTO struct {
	RelPath   string `json:"rel_path"`
	Status    string `json:"status"`
	Additions int    `json:"additions"`
	Deletions int    `json:"deletions"`
}

type RepoDiffResponse struct {
	RepoID    string        `json:"repo_id"`
	Branch    string        `json:"branch"`
	Head      string        `json:"head"`
	Path      string        `json:"path"`
	Files     []DiffFileDTO `json:"files"`
	Diff      string        `json:"diff"`
	Truncated bool          `json:"truncated"`
}

type CommitEntryDTO struct {
	Hash       string    `json:"hash"`
	ShortHash  string    `json:"short_hash"`
	Author     string    `json:"author"`
	AuthoredAt time.Time `json:"authored_at"`
	Subject    string    `json:"subject"`
	Files      []string  `json:"files"`
}

type RepoHistoryResponse struct {
	RepoID  string           `json:"repo_id"`
	Path    string           `json:"path"`
	Commits []CommitEntryDTO `json:"commits"`
}

type RepoCommitRequest struct {
	Message  string   `json:"message"`
	Paths    []string `json:"paths"`
	Validate *bool    `json:"validate,omitempty"`
}

type RepoCommitResponse struct {
	OK             bool     `json:"ok"`
	CommitHash     string   `json:"commit_hash"`
	ShortHash      string   `json:"short_hash"`
	Branch         string   `json:"branch"`
	CommittedFiles []string `json:"committed_files"`
	Validated      bool     `json:"validated"`
}
