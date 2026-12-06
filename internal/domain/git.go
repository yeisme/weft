package domain

import "time"

type DiffFile struct {
	RelPath, Status      string
	Additions, Deletions int
}

type DiffResult struct {
	Branch, Head, Diff string
	Files              []DiffFile
	Truncated          bool
}

type CommitEntry struct {
	Hash, ShortHash, Author, Subject string
	AuthoredAt                       time.Time
	Files                            []string
}

type CommitResult struct {
	CommitHash, ShortHash, Branch string
	CommittedFiles                []string
	Validated                     bool
}

type RepoCommitInput struct {
	Message  string
	Paths    []string
	Validate *bool
}
