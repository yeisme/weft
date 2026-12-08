package httpapi

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/deploy"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerDeployRoutes() {
	m := s.mux
	m.HandleFunc("GET /api/v1/deploy/providers", s.handleListDeployProviders)
	m.HandleFunc("POST /api/v1/deploy/providers/{provider}", s.handleDeployProviderAction)
	m.HandleFunc("DELETE /api/v1/deploy/providers/{provider}", s.handleDisconnectDeployProvider)
	m.HandleFunc("GET /api/v1/deploy/bundle.zip", s.handleDeployBundleZip)
	m.HandleFunc("POST /api/v1/deploy/run", s.handleDeployRun)
	m.HandleFunc("GET /api/v1/deploy/history", s.handleListDeployHistory)
}

func toDeploymentDTO(d domain.Deployment) apitypes.DeploymentDTO {
	return apitypes.DeploymentDTO{
		ID:           d.ID,
		Provider:     string(d.Provider),
		TargetKind:   string(d.TargetKind),
		ProjectID:    d.ProjectID,
		SiteName:     d.SiteName,
		Locale:       d.Locale,
		Status:       string(d.Status),
		URL:          d.URL,
		InspectURL:   d.InspectURL,
		AccountName:  d.AccountName,
		Summary:      SanitizeString(d.Summary),
		ErrorMessage: SanitizeString(d.ErrorMessage),
		DurationMS:   d.DurationMS,
		CreatedAt:    d.CreatedAt,
		UpdatedAt:    d.UpdatedAt,
	}
}

func (s *Server) ensureDeploy(w http.ResponseWriter) bool {
	if s.deployEng == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "deploy engine unavailable", nil)
		return false
	}
	return true
}

func (s *Server) handleListDeployProviders(w http.ResponseWriter, r *http.Request) {
	if !s.ensureDeploy(w) {
		return
	}
	items := s.deployEng.ListProviders(r.Context())
	WriteJSON(w, http.StatusOK, apitypes.ListDeployProvidersResponse{Items: items})
}

func (s *Server) handleDeployProviderAction(w http.ResponseWriter, r *http.Request) {
	if !s.ensureDeploy(w) {
		return
	}
	prov, action, hasColon := strings.Cut(r.PathValue("provider"), ":")
	if !hasColon || strings.TrimSpace(prov) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown deploy provider action", nil)
		return
	}
	switch action {
	case "connect":
		var req apitypes.ConnectDeployProviderRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		status, err := s.deployEng.ConnectProvider(r.Context(), prov, req.Token, req.AccountID)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, status)
	case "cli-login":
		resp, err := s.deployEng.StartCLILogin(r.Context(), prov)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, resp)
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown deploy provider action", nil)
	}
}

func (s *Server) handleDisconnectDeployProvider(w http.ResponseWriter, r *http.Request) {
	if !s.ensureDeploy(w) {
		return
	}
	resp, err := s.deployEng.DisconnectProvider(r.PathValue("provider"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, resp)
}

func (s *Server) handleDeployBundleZip(w http.ResponseWriter, r *http.Request) {
	if !s.ensureDeploy(w) {
		return
	}
	q := r.URL.Query()
	target := domain.DeployTargetKind(strings.ToLower(strings.TrimSpace(q.Get("target"))))
	if target == "" {
		target = domain.DeployTargetHub
	}
	filename, zipBytes, _, err := s.deployEng.BuildDeployZip(r.Context(), deploy.BundleOptions{
		TargetKind: target,
		ProjectID:  strings.TrimSpace(q.Get("project_id")),
		SiteName:   strings.TrimSpace(q.Get("site_name")),
		Locale:     strings.TrimSpace(q.Get("locale")),
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(zipBytes)
}

func (s *Server) handleDeployRun(w http.ResponseWriter, r *http.Request) {
	if !s.ensureDeploy(w) {
		return
	}
	var req apitypes.DeployRunRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	dep, err := s.deployEng.Run(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	if dep.TargetKind == domain.DeployTargetProject && dep.ProjectID != "" && dep.URL != "" && s.index != nil {
		if st, sErr := s.metadataStore(); sErr == nil {
			s.index.SyncProjects(r.Context(), st)
		}
	}
	WriteJSON(w, http.StatusOK, toDeploymentDTO(dep))
}

func (s *Server) handleListDeployHistory(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("limit")))
	list, err := st.ListDeployments(r.Context(), limit)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.DeploymentDTO, len(list))
	for i, d := range list {
		items[i] = toDeploymentDTO(d)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListDeploymentsResponse{Items: items})
}
