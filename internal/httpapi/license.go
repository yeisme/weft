package httpapi

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/license"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerLicenseRoutes() {
	s.mux.HandleFunc("GET /api/v1/license/status", s.handleLicenseStatus)
	s.mux.HandleFunc("POST /api/v1/license/activate", s.handleLicenseActivate)
	s.mux.HandleFunc("POST /api/v1/license/trial:start", s.handleLicenseTrial)
	s.mux.HandleFunc("DELETE /api/v1/license", s.handleLicenseClear)
}

func (s *Server) licenseUsage(ctx context.Context, st *store.Store) (license.Usage, error) {
	var u license.Usage
	err := st.DB().QueryRowContext(ctx, `SELECT
	(SELECT count(*) FROM sync_devices WHERE id<>'local' AND state<>'revoked'),
	(SELECT count(*) FROM research_watches),
	(SELECT count(*) FROM workspaces),
	(SELECT count(*) FROM remote_acp_nodes WHERE state<>'revoked')`).Scan(&u.SyncPeers, &u.ResearchWatches, &u.Workspaces, &u.RemoteACPNodes)
	return u, err
}

func licenseDTO(e license.Entitlements) apitypes.EntitlementsDTO {
	out := apitypes.EntitlementsDTO{Tier: e.Tier, Source: e.Source, ProActive: e.ProActive, TrialActive: e.TrialActive, TrialDaysLeft: e.TrialDaysLeft, TrialUsed: e.TrialUsed, TrialStartedAt: e.TrialStartedAt, TrialEndsAt: e.TrialEndsAt, EntitlementMode: e.Mode, Limits: apitypes.EntitlementLimitsDTO{MaxSyncPeers: e.Limits.MaxSyncPeers, MaxResearchWatches: e.Limits.MaxResearchWatches, MaxWorkspaces: e.Limits.MaxWorkspaces, RemoteACP: e.Limits.RemoteACP, WhiteLabelBranding: e.Limits.WhiteLabelBranding}, Usage: &apitypes.EntitlementUsageDTO{SyncPeers: e.Usage.SyncPeers, ResearchWatches: e.Usage.ResearchWatches, Workspaces: e.Usage.Workspaces, RemoteACPNodes: e.Usage.RemoteACPNodes}}
	if e.License != nil {
		p := e.License
		out.License = &apitypes.ActiveLicenseDTO{KeyID: p.KeyID, Plan: p.Plan, Edition: p.Edition, Product: p.Product, Holder: p.Holder, Email: p.Email, Seats: p.Seats, IssuedAt: p.IssuedAt, ExpiresAt: p.ExpiresAt, Features: p.Features}
	}
	return out
}

func (s *Server) entitlement(ctx context.Context) (license.Entitlements, error) {
	st, err := s.metadataStore()
	if err != nil {
		return license.Entitlements{}, err
	}
	usage, err := s.licenseUsage(ctx, st)
	if err != nil {
		return license.Entitlements{}, err
	}
	if s.license == nil {
		return license.Entitlements{Tier: "free", Source: "none", Limits: license.FreeLimits, Mode: license.EntitlementMode(), Usage: usage}, nil
	}
	return s.license.Entitlements(time.Now().UTC(), usage)
}

func (s *Server) requireEntitlement(ctx context.Context, feature string, current int, allowed bool) error {
	e, err := s.entitlement(ctx)
	if err != nil {
		return err
	}
	if e.Mode == "enforced" && !allowed {
		return domain.NewError(domain.ErrProRequired, "Pro entitlement required").WithDetails(map[string]any{"feature": feature, "limit": limitForFeature(e, feature), "current": current})
	}
	return nil
}
func limitForFeature(e license.Entitlements, feature string) any {
	switch feature {
	case "max_sync_peers":
		return e.Limits.MaxSyncPeers
	case "max_research_watches":
		return e.Limits.MaxResearchWatches
	case "max_workspaces":
		return e.Limits.MaxWorkspaces
	case "remote_acp":
		return e.Limits.RemoteACP
	case "white_label_branding":
		return e.Limits.WhiteLabelBranding
	}
	return nil
}

func (s *Server) handleLicenseStatus(w http.ResponseWriter, r *http.Request) {
	e, err := s.entitlement(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, licenseDTO(e))
}
func (s *Server) handleLicenseActivate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		LicenseKey string `json:"license_key"`
	}
	if !decodeOrErr(w, r, &req) {
		return
	}
	if s.license == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "license manager unavailable", nil)
		return
	}
	if _, err := s.license.Activate(strings.TrimSpace(req.LicenseKey), time.Now().UTC()); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventLicenseUpdated, map[string]any{"op": "activated"})
	e, err := s.entitlement(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, licenseDTO(e))
}
func (s *Server) handleLicenseTrial(w http.ResponseWriter, r *http.Request) {
	if s.license == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "license manager unavailable", nil)
		return
	}
	if _, err := s.license.StartTrial(time.Now().UTC()); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventLicenseUpdated, map[string]any{"op": "trial_started"})
	e, err := s.entitlement(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, licenseDTO(e))
}
func (s *Server) handleLicenseClear(w http.ResponseWriter, r *http.Request) {
	if s.license == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "license manager unavailable", nil)
		return
	}
	if err := s.license.Clear(time.Now().UTC()); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventLicenseUpdated, map[string]any{"op": "cleared"})
	e, err := s.entitlement(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, licenseDTO(e))
}
