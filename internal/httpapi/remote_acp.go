package httpapi

import (
	"net/http"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/acp/remote"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) toRemoteACPNodeDTO(n domain.RemoteACPNode) apitypes.RemoteACPNodeDTO {
	hasToken := false
	if s.remoteHub != nil {
		hasToken = s.remoteHub.HasToken(n.ID)
	}
	return apitypes.RemoteACPNodeDTO{
		ID:              n.ID,
		NodeID:          n.NodeID,
		Name:            SanitizeString(n.Name),
		EndpointURL:     n.EndpointURL,
		Transport:       string(n.Transport),
		State:           string(n.State),
		Engines:         nonNilStrs(n.Engines),
		SandboxTier:     string(n.SandboxTier),
		AllowedRiskTier: string(n.AllowedRiskTier),
		TLSCAPath:       remote.MaskHomePath(n.TLSCAPath, ""),
		RedactionCount:  n.RedactionCount,
		HasToken:        hasToken,
		LastHeartbeatAt: n.LastHeartbeatAt,
		LastError:       SanitizeString(n.LastError),
		CreatedAt:       n.CreatedAt,
		UpdatedAt:       n.UpdatedAt,
	}
}

func (s *Server) handleListRemoteACPEngines(w http.ResponseWriter, _ *http.Request) {
	reg := remote.NewRegistry("")
	if s.remoteHub != nil && s.remoteHub.Registry() != nil {
		reg = s.remoteHub.Registry()
	}
	atts := reg.Discover()
	engines := make([]apitypes.RemoteACPEngineDTO, len(atts))
	for i, a := range atts {
		engines[i] = apitypes.RemoteACPEngineDTO{
			EngineID:           string(a.EngineID),
			Family:             a.Family,
			Label:              a.Label,
			Installed:          a.Installed,
			ResolvedPath:       a.ResolvedPath,
			BinarySHA256:       a.BinarySHA256,
			DefaultArgs:        nonNilStrs(a.DefaultArgs),
			LocalOnlyNonRoute:  a.LocalOnlyNonRoute,
			DefaultSandboxTier: string(a.DefaultSandboxTier),
			SubprocessRequired: a.SubprocessRequired,
			ComplianceNotes:    a.ComplianceNotes,
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.ListRemoteACPEnginesResponse{
		Protocol:     remote.ProtocolV2,
		NodeProtocol: remote.NodeProtocolV2,
		Engines:      engines,
	})
}

func (s *Server) handleListRemoteACPNodes(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	list, err := st.ListRemoteACPNodes(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	nodes := make([]apitypes.RemoteACPNodeDTO, len(list))
	for i, n := range list {
		nodes[i] = s.toRemoteACPNodeDTO(n)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListRemoteACPNodesResponse{
		Protocol: remote.ProtocolV2,
		Nodes:    nodes,
		Items:    nodes,
	})
}

func (s *Server) handleCreateRemoteACPNode(w http.ResponseWriter, r *http.Request) {
	e, eErr := s.entitlement(r.Context())
	if eErr != nil {
		WriteError(w, eErr)
		return
	}
	if err := s.requireEntitlement(r.Context(), "remote_acp", 0, e.Limits.RemoteACP); err != nil {
		WriteError(w, err)
		return
	}
	if s.remoteHub == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "remote ACP hub unavailable", nil)
		return
	}
	var req apitypes.CreateRemoteACPNodeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	saved, err := s.remoteHub.RegisterNode(r.Context(), remote.RegisterNodeRequest{
		NodeID:          req.NodeID,
		Name:            req.Name,
		EndpointURL:     req.EndpointURL,
		Transport:       domain.RemoteACPTransport(strings.TrimSpace(req.Transport)),
		Engines:         req.Engines,
		SandboxTier:     domain.RemoteACPSandboxTier(strings.TrimSpace(req.SandboxTier)),
		AllowedRiskTier: domain.RemoteACPRiskTier(strings.TrimSpace(req.AllowedRiskTier)),
		TLSCAPath:       req.TLSCAPath,
		Token:           req.Token,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, s.toRemoteACPNodeDTO(saved))
}

func (s *Server) handleEnrollRemoteACPNode(w http.ResponseWriter, r *http.Request) {
	e, eErr := s.entitlement(r.Context())
	if eErr != nil {
		WriteError(w, eErr)
		return
	}
	if err := s.requireEntitlement(r.Context(), "remote_acp", 0, e.Limits.RemoteACP); err != nil {
		WriteError(w, err)
		return
	}
	if s.remoteHub == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "remote ACP hub unavailable", nil)
		return
	}
	var req apitypes.EnrollRemoteACPNodeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	hubURL := strings.TrimSpace(req.HubURL)
	if hubURL == "" && strings.TrimSpace(r.Host) != "" {
		scheme := "http"
		if r.TLS != nil {
			scheme = "https"
		}
		hubURL = scheme + "://" + r.Host
	}
	res, err := s.remoteHub.EnrollNode(r.Context(), remote.EnrollRequest{
		NodeID:          req.NodeID,
		Name:            req.Name,
		HubURL:          hubURL,
		EndpointURL:     req.EndpointURL,
		Transport:       domain.RemoteACPTransport(strings.TrimSpace(req.Transport)),
		Engines:         req.Engines,
		SandboxTier:     domain.RemoteACPSandboxTier(strings.TrimSpace(req.SandboxTier)),
		AllowedRiskTier: domain.RemoteACPRiskTier(strings.TrimSpace(req.AllowedRiskTier)),
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, apitypes.EnrollRemoteACPNodeResponse{
		Node:            s.toRemoteACPNodeDTO(res.Node),
		EnrollmentToken: res.EnrollmentToken,
		ExpiresAt:       res.ExpiresAt.UTC().Format(time.RFC3339Nano),
		Protocol:        res.Protocol,
		ConnectCommand:  res.ConnectCommand,
	})
}

func (s *Server) handleRemoteACPNodeAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || strings.TrimSpace(id) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown remote ACP node action", nil)
		return
	}
	if s.remoteHub == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "remote ACP hub unavailable", nil)
		return
	}
	switch action {
	case "health":
		node, res, err := s.remoteHub.CheckNodeHealth(r.Context(), id)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, apitypes.RemoteACPNodeHealthResponse{
			Node:      s.toRemoteACPNodeDTO(node),
			OK:        res.OK,
			State:     string(res.State),
			LatencyMS: res.LatencyMS,
			Message:   SanitizeString(res.Message),
			CheckedAt: res.CheckedAt.UTC().Format(time.RFC3339Nano),
		})
	case "revoke":
		rev, err := s.remoteHub.RevokeNode(r.Context(), id)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, apitypes.RemoteACPNodeRevokeResponse{
			Node:      s.toRemoteACPNodeDTO(rev.Node),
			Revoked:   rev.Revoked,
			CloseCode: rev.CloseCode,
			ErrorCode: rev.ErrorCode,
		})
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown remote ACP node action", nil)
	}
}

func (s *Server) handleDeleteRemoteACPNode(w http.ResponseWriter, r *http.Request) {
	if s.remoteHub == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "remote ACP hub unavailable", nil)
		return
	}
	id := r.PathValue("id")
	if err := s.remoteHub.DeleteNode(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleClassifyRemoteACPRisk(w http.ResponseWriter, r *http.Request) {
	var req apitypes.ClassifyRiskRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	dec := remote.ClassifyToolCall(remote.ToolCallContext{
		EngineID:          remote.EngineID(strings.TrimSpace(req.EngineID)),
		Remote:            req.Remote,
		ToolName:          req.ToolName,
		TargetPaths:       req.TargetPaths,
		Command:           req.Command,
		SelfApproval:      req.SelfApproval,
		DisablesAudit:     req.DisablesAudit,
		ReverseProxyAGY:   req.ReverseProxyAGY,
		ProfileAllowsR1:   req.ProfileAllowsR1,
		WaitModePreferred: remote.WaitMode(strings.TrimSpace(req.WaitModePreferred)),
	})
	WriteJSON(w, http.StatusOK, apitypes.ClassifyRiskResponse{
		RiskTier:           string(dec.RiskTier),
		HardBlocked:        dec.HardBlocked,
		AutoAllow:          dec.AutoAllow,
		RequiresApproval:   dec.RequiresApproval,
		StripAllowAlways:   dec.StripAllowAlways,
		AllowAlwaysAllowed: dec.AllowAlwaysAllowed,
		WaitMode:           string(dec.WaitMode),
		ReasonCode:         dec.ReasonCode,
	})
}

func (s *Server) handleScrubPreviewRemoteACP(w http.ResponseWriter, r *http.Request) {
	var req apitypes.ScrubPreviewRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	sc := remote.NewScrubber()
	scrubbed, sum := sc.ScrubText(req.Text)
	resp := apitypes.ScrubPreviewResponse{
		ScrubbedText: scrubbed,
	}
	if strings.TrimSpace(req.Path) != "" || strings.TrimSpace(req.Patch) != "" {
		safeP, safePatch, dSum := sc.ScrubDiffEntry(req.Path, req.Patch)
		resp.SafePath = safeP
		resp.SafePatch = safePatch
		sum = remote.MergeRedactionSummaries(sum, dSum)
	}
	hits := make([]apitypes.RedactionRuleHitDTO, len(sum.RulesHit))
	for i, h := range sum.RulesHit {
		hits[i] = apitypes.RedactionRuleHitDTO{
			RuleKind: h.RuleKind,
			Action:   h.Action,
			Count:    h.Count,
		}
	}
	resp.Summary = apitypes.RedactionSummaryDTO{
		TotalRedactions: sum.TotalRedactions,
		RulesHit:        hits,
	}
	resp.TotalHitCount = sum.TotalRedactions
	WriteJSON(w, http.StatusOK, resp)
}
