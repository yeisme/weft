package remote

import (
	"context"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
)

// NodeStore is the minimal persistence contract required by Hub (implemented by *store.Store).
type NodeStore interface {
	ListRemoteACPNodes(ctx context.Context) ([]domain.RemoteACPNode, error)
	GetRemoteACPNode(ctx context.Context, idOrNodeID string) (domain.RemoteACPNode, error)
	SaveRemoteACPNode(ctx context.Context, node domain.RemoteACPNode) (domain.RemoteACPNode, error)
	UpdateRemoteACPNodeState(ctx context.Context, id string, state domain.RemoteACPNodeState, heartbeatAt, lastErr string, engines []string) error
	IncrementRemoteACPNodeRedactions(ctx context.Context, id string, delta int64) error
	DeleteRemoteACPNode(ctx context.Context, id string) error
}

// EnrollRequest specifies options for issuing a one-time lares-node enrollment token.
type EnrollRequest struct {
	NodeID          string
	Name            string
	HubURL          string
	EndpointURL     string
	Transport       domain.RemoteACPTransport
	Engines         []string
	SandboxTier     domain.RemoteACPSandboxTier
	AllowedRiskTier domain.RemoteACPRiskTier
}

// EnrollResult returns the newly created node record plus the one-time enrollment token
// and ready-to-copy `lares-node connect` CLI command.
type EnrollResult struct {
	Node            domain.RemoteACPNode
	EnrollmentToken string
	ExpiresAt       time.Time
	Protocol        string
	ConnectCommand  string
}

// RegisterNodeRequest pairs an existing remote ACP endpoint + bearer token.
type RegisterNodeRequest struct {
	NodeID          string
	Name            string
	EndpointURL     string
	Transport       domain.RemoteACPTransport
	Engines         []string
	SandboxTier     domain.RemoteACPSandboxTier
	AllowedRiskTier domain.RemoteACPRiskTier
	TLSCAPath       string
	Token           string
}

// RevokeResult captures node revocation metadata aligned with WSCloseRevoked (4003).
type RevokeResult struct {
	Node      domain.RemoteACPNode
	Revoked   bool
	CloseCode int
	ErrorCode string
}

// Hub orchestrates remote ACP node enrollment, 0600 credential storage, health checks,
// revocation (4003), and pre-scrubbed remote turn execution.
type Hub struct {
	store    NodeStore
	creds    *agent.Credentials
	client   *Client
	registry *Registry
	hub      events.Publisher
}

func NewHub(st NodeStore, creds *agent.Credentials, client *Client, reg *Registry, evHub events.Publisher) *Hub {
	if client == nil {
		client = NewClient(nil)
	}
	if reg == nil {
		reg = NewRegistry("")
	}
	return &Hub{
		store:    st,
		creds:    creds,
		client:   client,
		registry: reg,
		hub:      evHub,
	}
}

func (h *Hub) Registry() *Registry { return h.registry }
func (h *Hub) Client() *Client     { return h.client }

// TokenCredKey returns the 0600 credential-store key for a node's bearer token (<= 64 chars).
func TokenCredKey(recordID string) string {
	return buildCredKey("racp_tok_", recordID)
}

// EnrollCredKey returns the 0600 credential-store key for a node's enrollment token (<= 64 chars).
func EnrollCredKey(recordID string) string {
	return buildCredKey("racp_enr_", recordID)
}

func buildCredKey(prefix, raw string) string {
	clean := strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' || r == '.' {
			return r
		}
		return '_'
	}, strings.TrimSpace(raw))
	if clean == "" {
		clean = "default"
	}
	key := prefix + clean
	if len(key) > 64 {
		key = key[:64]
	}
	return key
}

// GenerateEnrollmentToken issues a cryptographically random `enr_<id>.<secret>` token.
func GenerateEnrollmentToken() string {
	return fmt.Sprintf("enr_%s.%s", randomHex(5), randomHex(18))
}

// HasToken reports whether a node has a bearer or enrollment token in the 0600 credential store.
func (h *Hub) HasToken(recordID string) bool {
	if h == nil || h.creds == nil || strings.TrimSpace(recordID) == "" {
		return false
	}
	if ok, _ := h.creds.HasToken(TokenCredKey(recordID)); ok {
		return true
	}
	if ok, _ := h.creds.HasToken(EnrollCredKey(recordID)); ok {
		return true
	}
	return false
}

// EnrollNode creates an enrolling RemoteACPNode, saves a one-time `enr_...` token ONLY in
// Weft's 0600 credential store, and returns the exact `lares-node connect` command.
func (h *Hub) EnrollNode(ctx context.Context, req EnrollRequest) (EnrollResult, error) {
	if h == nil || h.store == nil {
		return EnrollResult{}, domain.NewError(domain.ErrDaemonRequired, "remote ACP store unavailable")
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = "Remote Worker Node"
	}
	nodeID := strings.TrimSpace(req.NodeID)
	if nodeID == "" {
		nodeID = "node_" + randomHex(6)
	}
	engines, err := validateNodeEngines(req.Engines)
	if err != nil {
		return EnrollResult{}, err
	}
	transport := req.Transport
	if transport == "" {
		transport = domain.RemoteTransportWSS
	}
	if !transport.Valid() {
		return EnrollResult{}, domain.NewError(domain.ErrInvalidArgument, "transport must be wss or https_sse")
	}
	sandbox := req.SandboxTier
	if sandbox == "" {
		sandbox = domain.RemoteSandboxTier1OS
	}
	if !sandbox.Valid() {
		return EnrollResult{}, domain.NewError(domain.ErrInvalidArgument, "invalid sandbox_tier")
	}
	riskTier := req.AllowedRiskTier
	if riskTier == "" {
		riskTier = domain.RemoteRiskR1
	}
	if !riskTier.ValidAllowed() {
		return EnrollResult{}, domain.NewError(domain.ErrInvalidArgument, "allowed_risk_tier must be R0, R1, R2, or R3 (R4 is never permitted)")
	}
	if ep := strings.TrimSpace(req.EndpointURL); ep != "" {
		if err := validateRemoteEndpointURL(ep); err != nil {
			return EnrollResult{}, err
		}
	}

	saved, err := h.store.SaveRemoteACPNode(ctx, domain.RemoteACPNode{
		NodeID:          nodeID,
		Name:            name,
		EndpointURL:     strings.TrimSpace(req.EndpointURL),
		Transport:       transport,
		State:           domain.RemoteNodeEnrolling,
		Engines:         engines,
		SandboxTier:     sandbox,
		AllowedRiskTier: riskTier,
	})
	if err != nil {
		return EnrollResult{}, err
	}

	token := GenerateEnrollmentToken()
	if h.creds != nil {
		if err := h.creds.SetToken(EnrollCredKey(saved.ID), token); err != nil {
			return EnrollResult{}, err
		}
	}
	hubURL := strings.TrimSpace(req.HubURL)
	if hubURL == "" {
		hubURL = "http://127.0.0.1:7420"
	}
	cmd := fmt.Sprintf("lares-node connect --hub %s --token %s --protocol %s", hubURL, token, ProtocolV2)
	h.publish(ctx, map[string]any{
		"op":      "enrolled",
		"id":      saved.ID,
		"node_id": saved.NodeID,
		"state":   string(saved.State),
	})
	return EnrollResult{
		Node:            saved,
		EnrollmentToken: token,
		ExpiresAt:       time.Now().UTC().Add(15 * time.Minute),
		Protocol:        ProtocolV2,
		ConnectCommand:  cmd,
	}, nil
}

// RegisterNode pairs a remote ACP node with an explicit endpoint URL and optional bearer token.
func (h *Hub) RegisterNode(ctx context.Context, req RegisterNodeRequest) (domain.RemoteACPNode, error) {
	if h == nil || h.store == nil {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrDaemonRequired, "remote ACP store unavailable")
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "node name is required")
	}
	endpoint := strings.TrimSpace(req.EndpointURL)
	if endpoint == "" {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "endpoint_url is required")
	}
	if err := validateRemoteEndpointURL(endpoint); err != nil {
		return domain.RemoteACPNode{}, err
	}
	nodeID := strings.TrimSpace(req.NodeID)
	if nodeID == "" {
		nodeID = "node_" + randomHex(6)
	}
	engines, err := validateNodeEngines(req.Engines)
	if err != nil {
		return domain.RemoteACPNode{}, err
	}
	transport := req.Transport
	if transport == "" {
		if strings.HasPrefix(strings.ToLower(endpoint), "ws") {
			transport = domain.RemoteTransportWSS
		} else {
			transport = domain.RemoteTransportHTTPSSSE
		}
	}
	if !transport.Valid() {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "transport must be wss or https_sse")
	}
	sandbox := req.SandboxTier
	if sandbox == "" {
		sandbox = domain.RemoteSandboxTier1OS
	}
	if !sandbox.Valid() {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "invalid sandbox_tier")
	}
	riskTier := req.AllowedRiskTier
	if riskTier == "" {
		riskTier = domain.RemoteRiskR1
	}
	if !riskTier.ValidAllowed() {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "allowed_risk_tier must be R0, R1, R2, or R3")
	}

	saved, err := h.store.SaveRemoteACPNode(ctx, domain.RemoteACPNode{
		NodeID:          nodeID,
		Name:            name,
		EndpointURL:     endpoint,
		Transport:       transport,
		State:           domain.RemoteNodeOnline,
		Engines:         engines,
		SandboxTier:     sandbox,
		AllowedRiskTier: riskTier,
		TLSCAPath:       strings.TrimSpace(req.TLSCAPath),
	})
	if err != nil {
		return domain.RemoteACPNode{}, err
	}
	if tok := strings.TrimSpace(req.Token); tok != "" && h.creds != nil {
		if err := h.creds.SetToken(TokenCredKey(saved.ID), tok); err != nil {
			return domain.RemoteACPNode{}, err
		}
	}
	h.publish(ctx, map[string]any{
		"op":      "created",
		"id":      saved.ID,
		"node_id": saved.NodeID,
		"state":   string(saved.State),
	})
	return saved, nil
}

// CheckNodeHealth probes the node, persists updated state/heartbeat/error/engines, and emits SSE.
func (h *Hub) CheckNodeHealth(ctx context.Context, idOrNodeID string) (domain.RemoteACPNode, HealthResult, error) {
	if h == nil || h.store == nil {
		return domain.RemoteACPNode{}, HealthResult{}, domain.NewError(domain.ErrDaemonRequired, "remote ACP store unavailable")
	}
	node, err := h.store.GetRemoteACPNode(ctx, idOrNodeID)
	if err != nil {
		return domain.RemoteACPNode{}, HealthResult{}, err
	}
	token := h.resolveToken(node.ID)
	res := h.client.CheckHealth(ctx, node, token)

	heartbeat := node.LastHeartbeatAt
	lastErr := ""
	if res.OK {
		heartbeat = res.CheckedAt.UTC().Format(time.RFC3339Nano)
	} else {
		lastErr = res.Message
	}
	engines := node.Engines
	if len(res.Engines) > 0 {
		engines = res.Engines
	}
	if err := h.store.UpdateRemoteACPNodeState(ctx, node.ID, res.State, heartbeat, lastErr, engines); err != nil {
		return domain.RemoteACPNode{}, res, err
	}
	updated, err := h.store.GetRemoteACPNode(ctx, node.ID)
	if err != nil {
		updated = node
		updated.State = res.State
		updated.LastHeartbeatAt = heartbeat
		updated.LastError = lastErr
		updated.Engines = engines
	}
	h.publish(ctx, map[string]any{
		"op":      "health",
		"id":      updated.ID,
		"node_id": updated.NodeID,
		"state":   string(updated.State),
		"ok":      res.OK,
	})
	return updated, res, nil
}

// RevokeNode transitions a node to revoked, sends best-effort close 4003, wipes stored tokens from 0600 credentials, and emits SSE.
func (h *Hub) RevokeNode(ctx context.Context, idOrNodeID string) (RevokeResult, error) {
	if h == nil || h.store == nil {
		return RevokeResult{}, domain.NewError(domain.ErrDaemonRequired, "remote ACP store unavailable")
	}
	node, err := h.store.GetRemoteACPNode(ctx, idOrNodeID)
	if err != nil {
		return RevokeResult{}, err
	}
	tok := h.resolveToken(node.ID)
	h.client.SendRevoke(ctx, node, tok)
	if h.creds != nil {
		_ = h.creds.DeleteToken(TokenCredKey(node.ID))
		_ = h.creds.DeleteToken(EnrollCredKey(node.ID))
	}
	if err := h.store.UpdateRemoteACPNodeState(ctx, node.ID, domain.RemoteNodeRevoked, node.LastHeartbeatAt, "revoked (close code 4003)", node.Engines); err != nil {
		return RevokeResult{}, err
	}
	updated, err := h.store.GetRemoteACPNode(ctx, node.ID)
	if err != nil {
		updated = node
		updated.State = domain.RemoteNodeRevoked
	}
	h.publish(ctx, map[string]any{
		"op":         "revoked",
		"id":         updated.ID,
		"node_id":    updated.NodeID,
		"state":      string(updated.State),
		"close_code": WSCloseRevoked,
	})
	return RevokeResult{
		Node:      updated,
		Revoked:   true,
		CloseCode: WSCloseRevoked,
		ErrorCode: CodeNodeRevoked,
	}, nil
}

// DeleteNode wipes credentials from the 0600 store and deletes the node row.
func (h *Hub) DeleteNode(ctx context.Context, idOrNodeID string) error {
	if h == nil || h.store == nil {
		return domain.NewError(domain.ErrDaemonRequired, "remote ACP store unavailable")
	}
	node, err := h.store.GetRemoteACPNode(ctx, idOrNodeID)
	if err != nil {
		return err
	}
	if h.creds != nil {
		_ = h.creds.DeleteToken(TokenCredKey(node.ID))
		_ = h.creds.DeleteToken(EnrollCredKey(node.ID))
	}
	if err := h.store.DeleteRemoteACPNode(ctx, node.ID); err != nil {
		return err
	}
	h.publish(ctx, map[string]any{
		"op":      "deleted",
		"id":      node.ID,
		"node_id": node.NodeID,
	})
	return nil
}

// ExecuteTurn dispatches a scrubbed prompt to a paired remote ACP node and records redaction metrics.
func (h *Hub) ExecuteTurn(ctx context.Context, nodeIDOrRef string, engineID EngineID, sessionID, prompt string, timeout time.Duration, onDelta func(string)) (TurnResult, error) {
	if err := ValidateRemoteEngine(engineID); err != nil {
		return TurnResult{}, err
	}
	if h == nil || h.store == nil {
		return TurnResult{}, domain.NewError(domain.ErrDaemonRequired, "remote ACP store unavailable")
	}
	node, err := h.store.GetRemoteACPNode(ctx, nodeIDOrRef)
	if err != nil {
		return TurnResult{}, err
	}
	res, runErr := h.client.ExecuteTurn(ctx, TurnRequest{
		Node:      node,
		EngineID:  engineID,
		SessionID: sessionID,
		Prompt:    prompt,
		Token:     h.resolveToken(node.ID),
		Timeout:   timeout,
		OnDelta:   onDelta,
	})
	if res.Redactions.TotalRedactions > 0 {
		_ = h.store.IncrementRemoteACPNodeRedactions(ctx, node.ID, int64(res.Redactions.TotalRedactions))
	}
	return res, runErr
}

func (h *Hub) resolveToken(recordID string) string {
	if h == nil || h.creds == nil || recordID == "" {
		return ""
	}
	if tok, err := h.creds.GetToken(TokenCredKey(recordID)); err == nil && tok != "" {
		return tok
	}
	if tok, err := h.creds.GetToken(EnrollCredKey(recordID)); err == nil && tok != "" {
		return tok
	}
	return ""
}

func (h *Hub) publish(ctx context.Context, payload any) {
	if h != nil && h.hub != nil {
		_, _ = h.hub.Publish(ctx, domain.EventRemoteACPNode, payload)
	}
}

func validateNodeEngines(raw []string) ([]string, error) {
	if len(raw) == 0 {
		return []string{string(EngineClaudeACP), string(EngineCodexACP)}, nil
	}
	filtered, err := FilterRemoteEngines(raw)
	if err != nil {
		return nil, domain.NewError(domain.ErrPathDenied, err.Error())
	}
	return filtered, nil
}

func validateRemoteEndpointURL(raw string) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return domain.NewError(domain.ErrInvalidArgument, "invalid remote endpoint_url")
	}
	switch strings.ToLower(u.Scheme) {
	case "http", "https", "ws", "wss":
		return nil
	default:
		return domain.NewError(domain.ErrInvalidArgument, "endpoint_url scheme must be https, http, wss, or ws")
	}
}
