package httpapi

import (
	"net/http"
	"strconv"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) handleRepoDiff(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	repo, path := r.PathValue("r"), r.URL.Query().Get("path")
	d, err := s.svc.RepoDiff(r.Context(), repo, path, 0)
	if err != nil {
		WriteError(w, err)
		return
	}
	res := apitypes.RepoDiffResponse{
		RepoID: SanitizeString(repo), Path: SanitizeString(path), Branch: SanitizeString(d.Branch), Head: SanitizeString(d.Head),
		Diff: SanitizeString(d.Diff), Truncated: d.Truncated, Files: make([]apitypes.DiffFileDTO, 0, len(d.Files)),
	}
	for _, f := range d.Files {
		res.Files = append(res.Files, apitypes.DiffFileDTO{RelPath: SanitizeString(f.RelPath), Status: SanitizeString(f.Status), Additions: f.Additions, Deletions: f.Deletions})
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleRepoHistory(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	repo, path := r.PathValue("r"), r.URL.Query().Get("path")
	limit := 20
	if raw := r.URL.Query().Get("limit"); raw != "" {
		var err error
		limit, err = strconv.Atoi(raw)
		if err != nil {
			writeErrorCode(w, domain.ErrInvalidArgument, "limit must be an integer", nil)
			return
		}
		limit = max(1, min(50, limit))
	}
	commits, err := s.svc.RepoHistory(r.Context(), repo, path, limit)
	if err != nil {
		WriteError(w, err)
		return
	}
	res := apitypes.RepoHistoryResponse{RepoID: SanitizeString(repo), Path: SanitizeString(path), Commits: make([]apitypes.CommitEntryDTO, 0, len(commits))}
	for _, c := range commits {
		res.Commits = append(res.Commits, apitypes.CommitEntryDTO{
			Hash: SanitizeString(c.Hash), ShortHash: SanitizeString(c.ShortHash), AuthoredAt: c.AuthoredAt,
			Author: SanitizeString(c.Author), Subject: SanitizeString(c.Subject), Files: cleanGitPaths(c.Files),
		})
	}
	WriteJSON(w, http.StatusOK, res)
}

func cleanGitPaths(paths []string) []string {
	out := make([]string, len(paths))
	for i, p := range paths {
		out[i] = SanitizeString(p)
	}
	return out
}

func (s *Server) handleRepoCommit(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	var req apitypes.RepoCommitRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	c, err := s.svc.RepoCommit(r.Context(), r.PathValue("r"), domain.RepoCommitInput(req))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.RepoCommitResponse{OK: true, CommitHash: SanitizeString(c.CommitHash), ShortHash: SanitizeString(c.ShortHash), Branch: SanitizeString(c.Branch), CommittedFiles: cleanGitPaths(c.CommittedFiles), Validated: c.Validated})
}
