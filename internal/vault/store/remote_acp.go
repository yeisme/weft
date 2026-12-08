package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const remoteACPNodeCols = `id,node_id,name,endpoint_url,transport,state,engines_json,sandbox_tier,allowed_risk_tier,tls_ca_path,redaction_count,last_heartbeat_at,last_error,created_at,updated_at`

func scanRemoteACPNode(sc rowScanner) (domain.RemoteACPNode, error) {
	var n domain.RemoteACPNode
	var transport, state, enginesRaw, sandbox, risk, cr, up string
	if err := sc.Scan(
		&n.ID, &n.NodeID, &n.Name, &n.EndpointURL, &transport, &state, &enginesRaw,
		&sandbox, &risk, &n.TLSCAPath, &n.RedactionCount, &n.LastHeartbeatAt, &n.LastError, &cr, &up,
	); err != nil {
		return domain.RemoteACPNode{}, err
	}
	n.Transport = domain.RemoteACPTransport(transport)
	n.State = domain.RemoteACPNodeState(state)
	n.SandboxTier = domain.RemoteACPSandboxTier(sandbox)
	n.AllowedRiskTier = domain.RemoteACPRiskTier(risk)
	_ = json.Unmarshal([]byte(enginesRaw), &n.Engines)
	if n.Engines == nil {
		n.Engines = []string{}
	}
	n.CreatedAt = parseTime(cr)
	n.UpdatedAt = parseTime(up)
	return n, nil
}

func (s *Store) ListRemoteACPNodes(ctx context.Context) ([]domain.RemoteACPNode, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+remoteACPNodeCols+` FROM remote_acp_nodes ORDER BY created_at DESC, id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.RemoteACPNode{}
	for rows.Next() {
		n, err := scanRemoteACPNode(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

func (s *Store) GetRemoteACPNode(ctx context.Context, idOrNodeID string) (domain.RemoteACPNode, error) {
	key := strings.TrimSpace(idOrNodeID)
	if key == "" {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "remote node id is required")
	}
	n, err := scanRemoteACPNode(s.db.QueryRowContext(ctx, `SELECT `+remoteACPNodeCols+` FROM remote_acp_nodes WHERE id=? OR node_id=?`, key, key))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrNotFound, "remote ACP node not found")
	}
	return n, err
}

func (s *Store) SaveRemoteACPNode(ctx context.Context, n domain.RemoteACPNode) (domain.RemoteACPNode, error) {
	if err := s.requireWritable(); err != nil {
		return domain.RemoteACPNode{}, err
	}
	n.NodeID = strings.TrimSpace(n.NodeID)
	n.Name = strings.TrimSpace(n.Name)
	if n.NodeID == "" || n.Name == "" {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "node_id and name are required")
	}
	if n.Transport == "" {
		n.Transport = domain.RemoteTransportHTTPSSSE
	}
	if !n.Transport.Valid() {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "invalid remote ACP transport")
	}
	if n.State == "" {
		n.State = domain.RemoteNodeEnrolling
	}
	if !n.State.Valid() {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "invalid remote ACP node state")
	}
	if n.SandboxTier == "" {
		n.SandboxTier = domain.RemoteSandboxTier1OS
	}
	if !n.SandboxTier.Valid() {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "invalid remote ACP sandbox_tier")
	}
	if n.AllowedRiskTier == "" {
		n.AllowedRiskTier = domain.RemoteRiskR1
	}
	if !n.AllowedRiskTier.ValidAllowed() {
		return domain.RemoteACPNode{}, domain.NewError(domain.ErrInvalidArgument, "allowed_risk_tier must be R0, R1, R2, or R3")
	}
	n.Engines = normalizeStringSlice(n.Engines)
	for _, eng := range n.Engines {
		if strings.EqualFold(eng, "agy-acp") {
			return domain.RemoteACPNode{}, domain.NewError(domain.ErrPathDenied, "agy_reverse_proxy_prohibited: agy-acp cannot be registered on a remote node")
		}
	}
	now := time.Now().UTC()
	if strings.TrimSpace(n.ID) == "" {
		n.ID = NewRemoteACPNodeID()
	}
	if n.CreatedAt.IsZero() {
		n.CreatedAt = now
	}
	n.UpdatedAt = now
	enginesJSON, _ := json.Marshal(n.Engines)
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO remote_acp_nodes(
  id,node_id,name,endpoint_url,transport,state,engines_json,sandbox_tier,
  allowed_risk_tier,tls_ca_path,redaction_count,last_heartbeat_at,last_error,created_at,updated_at
) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(id) DO UPDATE SET
  node_id=excluded.node_id,name=excluded.name,endpoint_url=excluded.endpoint_url,
  transport=excluded.transport,state=excluded.state,engines_json=excluded.engines_json,
  sandbox_tier=excluded.sandbox_tier,allowed_risk_tier=excluded.allowed_risk_tier,
  tls_ca_path=excluded.tls_ca_path,redaction_count=excluded.redaction_count,
  last_heartbeat_at=excluded.last_heartbeat_at,last_error=excluded.last_error,updated_at=excluded.updated_at`,
			n.ID, n.NodeID, n.Name, strings.TrimSpace(n.EndpointURL), string(n.Transport), string(n.State),
			string(enginesJSON), string(n.SandboxTier), string(n.AllowedRiskTier), strings.TrimSpace(n.TLSCAPath),
			n.RedactionCount, n.LastHeartbeatAt, n.LastError, formatTime(n.CreatedAt), formatTime(n.UpdatedAt),
		)
		if err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "duplicate remote node_id or invalid fields", err)
		}
		return nil
	})
	return n, err
}

func (s *Store) UpdateRemoteACPNodeState(ctx context.Context, id string, state domain.RemoteACPNodeState, heartbeatAt, lastErr string, engines []string) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	if !state.Valid() {
		return domain.NewError(domain.ErrInvalidArgument, "invalid remote ACP node state")
	}
	cleanEngines := normalizeStringSlice(engines)
	for _, eng := range cleanEngines {
		if strings.EqualFold(eng, "agy-acp") {
			return domain.NewError(domain.ErrPathDenied, "agy_reverse_proxy_prohibited: agy-acp cannot be registered on a remote node")
		}
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if len(cleanEngines) > 0 {
			engJSON, _ := json.Marshal(cleanEngines)
			_, err := conn.ExecContext(ctx, `
UPDATE remote_acp_nodes SET state=?, last_heartbeat_at=?, last_error=?, engines_json=?, updated_at=? WHERE id=?`,
				string(state), heartbeatAt, lastErr, string(engJSON), formatTime(time.Now().UTC()), strings.TrimSpace(id),
			)
			return err
		}
		_, err := conn.ExecContext(ctx, `
UPDATE remote_acp_nodes SET state=?, last_heartbeat_at=?, last_error=?, updated_at=? WHERE id=?`,
			string(state), heartbeatAt, lastErr, formatTime(time.Now().UTC()), strings.TrimSpace(id),
		)
		return err
	})
}

func (s *Store) IncrementRemoteACPNodeRedactions(ctx context.Context, id string, delta int64) error {
	if err := s.requireWritable(); err != nil || delta <= 0 {
		return err
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
UPDATE remote_acp_nodes SET redaction_count = redaction_count + ?, updated_at=? WHERE id=?`,
			delta, formatTime(time.Now().UTC()), strings.TrimSpace(id),
		)
		return err
	})
}

func (s *Store) DeleteRemoteACPNode(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM remote_acp_nodes WHERE id=?`, strings.TrimSpace(id))
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "remote ACP node not found")
		}
		return nil
	})
}
