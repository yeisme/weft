package api

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/yeisme/template-manager/internal/model"
	"github.com/yeisme/template-manager/internal/service"
	"github.com/yeisme/template-manager/internal/store"
)

// Server exposes the template-manager REST API.
type Server struct {
	projects *store.ProjectStore
	tpl      *service.TemplateService
	sync     *service.SyncService
	mux      *http.ServeMux
}

func NewServer(projects *store.ProjectStore, tpl *service.TemplateService, syncSvc *service.SyncService) *Server {
	s := &Server{
		projects: projects,
		tpl:      tpl,
		sync:     syncSvc,
		mux:      http.NewServeMux(),
	}
	s.routes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) routes() {
	s.mux.HandleFunc("GET /api/health", s.handleHealth)
	s.mux.HandleFunc("GET /api/dependencies", s.handleDependencies)
	s.mux.HandleFunc("GET /api/projects", s.handleListProjects)
	s.mux.HandleFunc("POST /api/projects", s.handleCreateProject)
	s.mux.HandleFunc("DELETE /api/projects/{id}", s.handleDeleteProject)
	s.mux.HandleFunc("GET /api/projects/{id}/health", s.handleProjectHealth)
	s.mux.HandleFunc("POST /api/projects/{id}/validate", s.handleValidateProject)
	s.mux.HandleFunc("POST /api/projects/{id}/build-catalog", s.handleBuildCatalog)
	s.mux.HandleFunc("POST /api/projects/{id}/sync", s.handleSyncProject)
	s.mux.HandleFunc("GET /api/projects/{id}/solutions", s.handleListSolutions)
	s.mux.HandleFunc("POST /api/projects/{id}/solutions", s.handleSaveSolution)
	s.mux.HandleFunc("GET /api/projects/{id}/solutions/{category}/{solutionId}", s.handleGetSolution)
	s.mux.HandleFunc("PUT /api/projects/{id}/solutions/{category}/{solutionId}", s.handleSaveSolution)
	s.mux.HandleFunc("DELETE /api/projects/{id}/solutions/{category}/{solutionId}", s.handleDeleteSolution)
	s.mux.HandleFunc("POST /api/compile", s.handleCompile)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "template-manager",
	})
}

func (s *Server) handleDependencies(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"items": s.sync.CheckDependencies(),
	})
}

func (s *Server) handleListProjects(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"items": s.projects.List(),
	})
}

func (s *Server) handleCreateProject(w http.ResponseWriter, r *http.Request) {
	var req model.CreateProjectRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON body: "+err.Error())
		return
	}
	proj, err := s.projects.Create(req)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, proj)
}

func (s *Server) handleDeleteProject(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.projects.Delete(id); err != nil {
		writeErr(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": id})
}

func (s *Server) handleProjectHealth(w http.ResponseWriter, r *http.Request) {
	proj, ok := s.projects.Get(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	checkRemote := r.URL.Query().Get("remote") == "1" || r.URL.Query().Get("remote") == "true"
	writeJSON(w, http.StatusOK, s.sync.GetProjectHealth(proj, checkRemote))
}

func (s *Server) handleValidateProject(w http.ResponseWriter, r *http.Request) {
	proj, ok := s.projects.Get(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	res := s.tpl.RunRegistry("catalog", "validate", "--repository", proj.RepoPath, "--json")
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleBuildCatalog(w http.ResponseWriter, r *http.Request) {
	proj, ok := s.projects.Get(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	res := s.tpl.RunRegistry("catalog", "build", "--repository", proj.RepoPath, "--json")
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleSyncProject(w http.ResponseWriter, r *http.Request) {
	proj, ok := s.projects.Get(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	var body struct {
		Direction string `json:"direction"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Direction == "" {
		body.Direction = "pull"
	}
	res := s.sync.SyncProject(proj, body.Direction)
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListSolutions(w http.ResponseWriter, r *http.Request) {
	proj, ok := s.projects.Get(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	q := r.URL.Query()
	items, err := s.tpl.ListSolutions(proj.RepoPath, q.Get("q"), q.Get("category"), q.Get("tag"))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"total": len(items),
		"items": items,
	})
}

func (s *Server) handleGetSolution(w http.ResponseWriter, r *http.Request) {
	proj, ok := s.projects.Get(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	detail, err := s.tpl.GetSolution(proj.RepoPath, r.PathValue("category"), r.PathValue("solutionId"))
	if err != nil {
		writeErr(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (s *Server) handleSaveSolution(w http.ResponseWriter, r *http.Request) {
	proj, ok := s.projects.Get(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	var req model.SaveSolutionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}
	if req.Category == "" {
		req.Category = r.PathValue("category")
	}
	if req.ID == "" {
		req.ID = r.PathValue("solutionId")
	}
	detail, buildRes, err := s.tpl.SaveSolution(proj.RepoPath, req)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"detail":       detail,
		"build_result": buildRes,
	})
}

func (s *Server) handleDeleteSolution(w http.ResponseWriter, r *http.Request) {
	proj, ok := s.projects.Get(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	rebuild := strings.ToLower(r.URL.Query().Get("rebuild")) != "false"
	res, err := s.tpl.DeleteSolution(proj.RepoPath, r.PathValue("category"), r.PathValue("solutionId"), rebuild)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"deleted":      r.PathValue("solutionId"),
		"build_result": res,
	})
}

func (s *Server) handleCompile(w http.ResponseWriter, r *http.Request) {
	var req model.CompileRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, s.tpl.CompilePrompt(req))
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{
		"error": msg,
	})
}
