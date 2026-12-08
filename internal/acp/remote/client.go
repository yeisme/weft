package remote

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// TurnRequest defines one bounded remote ACP prompt turn over acp.remote.v1.
type TurnRequest struct {
	Node      domain.RemoteACPNode
	EngineID  EngineID
	SessionID string
	Prompt    string
	Token     string
	Timeout   time.Duration
	OnDelta   func(string)
}

// TurnResult captures the scrubbed remote reply and zero-plaintext redaction attribution.
type TurnResult struct {
	Output     string           `json:"output"`
	Redactions RedactionSummary `json:"redactions"`
	FrameID    string           `json:"frame_id"`
	DurationMS int64            `json:"duration_ms"`
}

// HealthResult summarizes one remote node health probe.
type HealthResult struct {
	OK        bool                      `json:"ok"`
	State     domain.RemoteACPNodeState `json:"state"`
	Engines   []string                  `json:"engines,omitempty"`
	LatencyMS int64                     `json:"latency_ms"`
	Message   string                    `json:"message"`
	CheckedAt time.Time                 `json:"checked_at"`
}

// Client executes acp.remote.v1 frames over HTTPS/SSE or pure-Go RFC 6455 WSS.
type Client struct {
	httpClient *http.Client
	scrubber   *Scrubber
}

func NewClient(cli *http.Client) *Client {
	if cli == nil {
		cli = &http.Client{Timeout: 60 * time.Second}
	}
	return &Client{
		httpClient: cli,
		scrubber:   NewScrubber(),
	}
}

// CheckToolPermission enforces R0-R4 classification and node allowed_risk_tier boundaries.
func (c *Client) CheckToolPermission(node domain.RemoteACPNode, toolCtx ToolCallContext) (RiskDecision, error) {
	toolCtx.Remote = true
	dec := ClassifyToolCall(toolCtx)
	if dec.HardBlocked {
		return dec, NewWireError(dec.ReasonCode, "tool invocation hard-blocked by R4 remote ACP policy")
	}
	maxTier := RiskTier(node.AllowedRiskTier)
	if maxTier == "" {
		maxTier = RiskR1
	}
	if RiskTierRank(dec.RiskTier) > RiskTierRank(maxTier) {
		return dec, NewWireError(CodePolicyR4Forbidden, fmt.Sprintf("tool risk tier %s exceeds node allowed tier %s", dec.RiskTier, maxTier))
	}
	return dec, nil
}

// ExecuteTurn scrubs the prompt, enforces AGY local-only & node state policies, validates frame size,
// and dispatches an acp.remote.v1 session/prompt frame over HTTPS+SSE or WSS.
func (c *Client) ExecuteTurn(ctx context.Context, req TurnRequest) (TurnResult, error) {
	started := time.Now()
	if err := ValidateRemoteEngine(req.EngineID); err != nil {
		return TurnResult{}, err
	}
	switch req.Node.State {
	case domain.RemoteNodeRevoked:
		return TurnResult{}, NewWireError(CodeNodeRevoked, "remote ACP node is revoked (close code 4003)")
	case domain.RemoteNodeOffline:
		return TurnResult{}, NewWireError(CodeAuthorityUnavailable, "remote ACP node is offline")
	case domain.RemoteNodeDraining:
		return TurnResult{}, NewWireError(CodeAuthorityUnavailable, "remote ACP node is draining")
	}
	if strings.TrimSpace(req.Node.EndpointURL) == "" {
		return TurnResult{}, NewWireError(CodeAuthorityUnavailable, "remote ACP node is awaiting enrollment connection (no endpoint configured)")
	}

	scrubber := c.scrubber
	if scrubber == nil {
		scrubber = NewScrubber()
	}
	cleanPrompt, inSummary := scrubber.ScrubText(req.Prompt)
	frameID := "frm_" + randomHex(8)

	paramsRaw, err := json.Marshal(map[string]any{
		"engine_id":  string(req.EngineID),
		"session_id": req.SessionID,
		"prompt":     cleanPrompt,
		"protocol":   ProtocolV2,
	})
	if err != nil {
		return TurnResult{}, err
	}
	env := EnvelopeV2{
		JSONRPC: "2.0",
		V:       ProtocolV2,
		ID:      json.RawMessage(`"1"`),
		Method:  "session/prompt",
		Meta: FrameMeta{
			FrameID:   frameID,
			TsMs:      time.Now().UTC().UnixMilli(),
			NodeID:    req.Node.NodeID,
			ConnEpoch: 1,
		},
		Params: paramsRaw,
	}
	payload, err := json.Marshal(env)
	if err != nil {
		return TurnResult{}, err
	}
	if err := ValidateFrameSize(payload); err != nil {
		return TurnResult{}, err
	}

	timeout := req.Timeout
	if timeout <= 0 {
		timeout = 60 * time.Second
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	var rawOutput string
	switch req.Node.Transport {
	case domain.RemoteTransportWSS:
		rawOutput, err = c.executeWSS(runCtx, req.Node, req.Token, payload, req.OnDelta)
	default:
		rawOutput, err = c.executeHTTPSSSE(runCtx, req.Node, req.Token, payload, req.OnDelta)
	}
	if err != nil {
		return TurnResult{Redactions: inSummary, FrameID: frameID, DurationMS: time.Since(started).Milliseconds()}, err
	}
	cleanOut, outSummary := scrubber.ScrubText(rawOutput)
	merged := MergeRedactionSummaries(inSummary, outSummary)
	return TurnResult{
		Output:     cleanOut,
		Redactions: merged,
		FrameID:    frameID,
		DurationMS: time.Since(started).Milliseconds(),
	}, nil
}

// CheckHealth probes a remote ACP node endpoint without leaking secrets.
func (c *Client) CheckHealth(ctx context.Context, node domain.RemoteACPNode, token string) HealthResult {
	started := time.Now()
	now := started.UTC()
	if node.State == domain.RemoteNodeRevoked {
		return HealthResult{
			OK: false, State: domain.RemoteNodeRevoked, LatencyMS: 0,
			Message: "node revoked (close code 4003)", CheckedAt: now,
		}
	}
	endpoint := strings.TrimSpace(node.EndpointURL)
	if endpoint == "" {
		return HealthResult{
			OK: false, State: node.State, LatencyMS: 0,
			Message: "awaiting lares-node connect handshake", CheckedAt: now,
		}
	}

	probeURL := healthProbeURL(endpoint)
	httpCli, err := c.clientForNode(node, 8*time.Second)
	if err != nil {
		return HealthResult{
			OK: false, State: domain.RemoteNodeDegraded, LatencyMS: time.Since(started).Milliseconds(),
			Message: "TLS configuration error: " + domain.RedactSensitiveText(err.Error()), CheckedAt: now,
		}
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, probeURL, nil)
	if err != nil {
		return HealthResult{
			OK: false, State: domain.RemoteNodeOffline, LatencyMS: time.Since(started).Milliseconds(),
			Message: "invalid remote endpoint URL", CheckedAt: now,
		}
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("X-ACP-Protocol", ProtocolV2)
	if strings.TrimSpace(token) != "" {
		req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(token))
	}

	resp, err := httpCli.Do(req)
	if err != nil {
		return HealthResult{
			OK: false, State: domain.RemoteNodeOffline, LatencyMS: time.Since(started).Milliseconds(),
			Message: "remote node unreachable: " + domain.RedactSensitiveText(err.Error()), CheckedAt: now,
		}
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return HealthResult{
			OK: false, State: domain.RemoteNodeDegraded, LatencyMS: time.Since(started).Milliseconds(),
			Message: fmt.Sprintf("remote authentication rejected (HTTP %d)", resp.StatusCode), CheckedAt: now,
		}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return HealthResult{
			OK: false, State: domain.RemoteNodeDegraded, LatencyMS: time.Since(started).Milliseconds(),
			Message: fmt.Sprintf("remote health probe returned HTTP %d", resp.StatusCode), CheckedAt: now,
		}
	}

	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	var parsed struct {
		OK       *bool    `json:"ok"`
		Protocol string   `json:"protocol"`
		Engines  []string `json:"engines"`
		Message  string   `json:"message"`
	}
	_ = json.Unmarshal(raw, &parsed)
	engines := node.Engines
	if len(parsed.Engines) > 0 {
		filtered, fErr := FilterRemoteEngines(parsed.Engines)
		if fErr != nil {
			return HealthResult{
				OK: false, State: domain.RemoteNodeDegraded, LatencyMS: time.Since(started).Milliseconds(),
				Message: fErr.Error(), CheckedAt: now,
			}
		}
		engines = filtered
	}
	if parsed.OK != nil && !*parsed.OK {
		return HealthResult{
			OK: false, State: domain.RemoteNodeDegraded, Engines: engines,
			LatencyMS: time.Since(started).Milliseconds(),
			Message:   firstNonEmpty(parsed.Message, "remote node reported unhealthy"), CheckedAt: now,
		}
	}
	msg := firstNonEmpty(parsed.Message, "remote acp.remote.v1 node online")
	return HealthResult{
		OK: true, State: domain.RemoteNodeOnline, Engines: engines,
		LatencyMS: time.Since(started).Milliseconds(), Message: msg, CheckedAt: now,
	}
}

// SendRevoke makes a best-effort revoke notification carrying close code 4003.
func (c *Client) SendRevoke(ctx context.Context, node domain.RemoteACPNode, token string) {
	endpoint := strings.TrimSpace(node.EndpointURL)
	if endpoint == "" {
		return
	}
	revCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if node.Transport == domain.RemoteTransportWSS {
		_ = c.sendWSSRevoke(revCtx, node, token)
		return
	}
	httpCli, err := c.clientForNode(node, 3*time.Second)
	if err != nil {
		return
	}
	paramsRaw, _ := json.Marshal(map[string]any{"close_code": WSCloseRevoked, "code": CodeNodeRevoked})
	payload, _ := json.Marshal(EnvelopeV2{
		JSONRPC: "2.0", V: ProtocolV2, Method: "node/revoke",
		Meta:   FrameMeta{FrameID: "frm_" + randomHex(6), TsMs: time.Now().UTC().UnixMilli(), NodeID: node.NodeID, ConnEpoch: 1},
		Params: paramsRaw,
	})
	req, err := http.NewRequestWithContext(revCtx, http.MethodPost, rpcURL(endpoint), bytes.NewReader(payload))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-ACP-Protocol", ProtocolV2)
	if strings.TrimSpace(token) != "" {
		req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(token))
	}
	resp, err := httpCli.Do(req)
	if err == nil && resp != nil {
		_ = resp.Body.Close()
	}
}

func (c *Client) executeHTTPSSSE(ctx context.Context, node domain.RemoteACPNode, token string, payload []byte, onDelta func(string)) (string, error) {
	httpCli, err := c.clientForNode(node, 0)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, rpcURL(node.EndpointURL), bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream, application/json")
	req.Header.Set("X-ACP-Protocol", ProtocolV2)
	if strings.TrimSpace(token) != "" {
		req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(token))
	}

	resp, err := httpCli.Do(req)
	if err != nil {
		return "", NewWireError(CodeAuthorityUnavailable, "remote ACP request failed: "+domain.RedactSensitiveText(err.Error()))
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return "", NewWireError(CodeNodeRevoked, fmt.Sprintf("remote ACP rejected credentials (HTTP %d)", resp.StatusCode))
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<10))
		var env EnvelopeV2
		if json.Unmarshal(body, &env) == nil && env.Error != nil {
			return "", env.Error
		}
		return "", NewWireError(CodeAuthorityUnavailable, fmt.Sprintf("remote ACP returned HTTP %d", resp.StatusCode))
	}

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "text/event-stream") {
		return readSSERemoteStream(resp.Body, onDelta)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, MaxFrameV2+1))
	if err != nil {
		return "", err
	}
	if err := ValidateFrameSize(raw); err != nil {
		return "", err
	}
	return parseEnvelopeOutput(raw, onDelta)
}

func readSSERemoteStream(r io.Reader, onDelta func(string)) (string, error) {
	var out strings.Builder
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 0, 64<<10), MaxFrameV2)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" || data == "[DONE]" {
			continue
		}
		delta, doneText, wireErr := extractDeltaFromFrame([]byte(data))
		if wireErr != nil {
			return out.String(), wireErr
		}
		if delta != "" {
			out.WriteString(delta)
			if onDelta != nil {
				onDelta(delta)
			}
		}
		if doneText != "" && out.Len() == 0 {
			out.WriteString(doneText)
			if onDelta != nil {
				onDelta(doneText)
			}
		}
	}
	if err := sc.Err(); err != nil {
		return out.String(), err
	}
	return out.String(), nil
}

func parseEnvelopeOutput(raw []byte, onDelta func(string)) (string, error) {
	var env EnvelopeV2
	if err := json.Unmarshal(raw, &env); err == nil {
		if env.Error != nil {
			return "", env.Error
		}
		if len(env.Result) > 0 {
			var res struct {
				Text   string `json:"text"`
				Output string `json:"output"`
			}
			if json.Unmarshal(env.Result, &res) == nil {
				txt := firstNonEmpty(res.Output, res.Text)
				if txt != "" {
					if onDelta != nil {
						onDelta(txt)
					}
					return txt, nil
				}
			}
		}
	}
	var fallback struct {
		Text   string `json:"text"`
		Output string `json:"output"`
	}
	if json.Unmarshal(raw, &fallback) == nil {
		txt := firstNonEmpty(fallback.Output, fallback.Text)
		if txt != "" {
			if onDelta != nil {
				onDelta(txt)
			}
			return txt, nil
		}
	}
	return "", nil
}

func extractDeltaFromFrame(raw []byte) (delta string, finalText string, wireErr error) {
	var env EnvelopeV2
	if json.Unmarshal(raw, &env) == nil {
		if env.Error != nil {
			return "", "", env.Error
		}
		if len(env.Params) > 0 {
			var ev SessionEventParams
			if json.Unmarshal(env.Params, &ev) == nil && ev.EventType != "" {
				var p struct {
					Delta string `json:"delta"`
					Text  string `json:"text"`
				}
				_ = json.Unmarshal(ev.Payload, &p)
				switch ev.EventType {
				case EventTextDelta, EventTurnSummaryDelta:
					return firstNonEmpty(p.Delta, p.Text), "", nil
				case EventTurnCompleted:
					return "", firstNonEmpty(p.Text, p.Delta), nil
				}
			}
		}
		if len(env.Result) > 0 {
			var res struct {
				Text   string `json:"text"`
				Output string `json:"output"`
			}
			if json.Unmarshal(env.Result, &res) == nil {
				return "", firstNonEmpty(res.Output, res.Text), nil
			}
		}
	}
	var flat struct {
		EventType EventType `json:"event_type"`
		Delta     string    `json:"delta"`
		Text      string    `json:"text"`
		Output    string    `json:"output"`
	}
	if json.Unmarshal(raw, &flat) == nil {
		if flat.Delta != "" {
			return flat.Delta, "", nil
		}
		if flat.EventType == EventTextDelta {
			return flat.Text, "", nil
		}
		return "", firstNonEmpty(flat.Output, flat.Text), nil
	}
	return "", "", nil
}

// --- Pure-Go RFC 6455 minimal WSS client (zero external dependencies) ---

func (c *Client) executeWSS(ctx context.Context, node domain.RemoteACPNode, token string, payload []byte, onDelta func(string)) (string, error) {
	conn, br, err := c.dialWS(ctx, node, token)
	if err != nil {
		return "", err
	}
	defer conn.Close()

	if dl, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(dl)
	}
	if err := writeWSFrame(conn, 0x1, payload); err != nil {
		return "", err
	}

	var out strings.Builder
	for {
		opcode, data, err := readWSFrame(br)
		if err != nil {
			if err == io.EOF && out.Len() > 0 {
				return out.String(), nil
			}
			return out.String(), err
		}
		switch opcode {
		case 0x8: // Close
			if len(data) >= 2 {
				code := int(binary.BigEndian.Uint16(data[:2]))
				if code == WSCloseRevoked {
					return out.String(), NewWireError(CodeNodeRevoked, "remote tunnel closed: revoked (4003)")
				}
				if code == WSCloseSuperseded {
					return out.String(), NewWireError(CodeSuperseded, "remote tunnel superseded (4009)")
				}
			}
			return out.String(), nil
		case 0x9: // Ping -> Pong
			_ = writeWSFrame(conn, 0xA, data)
		case 0x1: // Text frame
			if err := ValidateFrameSize(data); err != nil {
				return out.String(), err
			}
			delta, finalText, wErr := extractDeltaFromFrame(data)
			if wErr != nil {
				return out.String(), wErr
			}
			if delta != "" {
				out.WriteString(delta)
				if onDelta != nil {
					onDelta(delta)
				}
			}
			if finalText != "" {
				if out.Len() == 0 {
					out.WriteString(finalText)
					if onDelta != nil {
						onDelta(finalText)
					}
				}
				return out.String(), nil
			}
		}
	}
}

func (c *Client) sendWSSRevoke(ctx context.Context, node domain.RemoteACPNode, token string) error {
	conn, _, err := c.dialWS(ctx, node, token)
	if err != nil {
		return err
	}
	defer conn.Close()
	_ = conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
	var closePayload [2]byte
	binary.BigEndian.PutUint16(closePayload[:], uint16(WSCloseRevoked))
	return writeWSFrame(conn, 0x8, append(closePayload[:], []byte("node_revoked")...))
}

func (c *Client) dialWS(ctx context.Context, node domain.RemoteACPNode, token string) (net.Conn, *bufio.Reader, error) {
	u, err := url.Parse(strings.TrimSpace(node.EndpointURL))
	if err != nil || u.Host == "" {
		return nil, nil, NewWireError(CodeInvalidArgument, "invalid remote wss endpoint")
	}
	host := u.Host
	useTLS := strings.EqualFold(u.Scheme, "wss") || strings.EqualFold(u.Scheme, "https")
	if !strings.Contains(host, ":") {
		if useTLS {
			host += ":443"
		} else {
			host += ":80"
		}
	}
	dialer := &net.Dialer{Timeout: 8 * time.Second}
	var conn net.Conn
	if useTLS {
		tlsCfg, err := buildTLSConfig(node.TLSCAPath)
		if err != nil {
			return nil, nil, err
		}
		tlsCfg.ServerName = u.Hostname()
		rawConn, err := dialer.DialContext(ctx, "tcp", host)
		if err != nil {
			return nil, nil, NewWireError(CodeAuthorityUnavailable, "remote wss dial failed")
		}
		tConn := tls.Client(rawConn, tlsCfg)
		if err := tConn.HandshakeContext(ctx); err != nil {
			_ = rawConn.Close()
			return nil, nil, NewWireError(CodeAuthorityUnavailable, "remote wss TLS handshake failed")
		}
		conn = tConn
	} else {
		rawConn, err := dialer.DialContext(ctx, "tcp", host)
		if err != nil {
			return nil, nil, NewWireError(CodeAuthorityUnavailable, "remote ws dial failed")
		}
		conn = rawConn
	}

	var keyRaw [16]byte
	_, _ = rand.Read(keyRaw[:])
	wsKey := base64.StdEncoding.EncodeToString(keyRaw[:])
	path := u.RequestURI()
	if path == "" {
		path = "/"
	}
	var reqBuf bytes.Buffer
	fmt.Fprintf(&reqBuf, "GET %s HTTP/1.1\r\n", path)
	fmt.Fprintf(&reqBuf, "Host: %s\r\n", u.Host)
	reqBuf.WriteString("Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n")
	fmt.Fprintf(&reqBuf, "Sec-WebSocket-Key: %s\r\n", wsKey)
	fmt.Fprintf(&reqBuf, "Sec-WebSocket-Protocol: %s\r\n", ProtocolV2)
	if strings.TrimSpace(token) != "" {
		fmt.Fprintf(&reqBuf, "Authorization: Bearer %s\r\n", strings.TrimSpace(token))
	}
	reqBuf.WriteString("\r\n")
	if _, err := conn.Write(reqBuf.Bytes()); err != nil {
		_ = conn.Close()
		return nil, nil, err
	}
	br := bufio.NewReader(conn)
	resp, err := http.ReadResponse(br, &http.Request{Method: http.MethodGet})
	if err != nil {
		_ = conn.Close()
		return nil, nil, err
	}
	if resp.StatusCode != http.StatusSwitchingProtocols {
		_ = conn.Close()
		return nil, nil, NewWireError(CodeAuthorityUnavailable, fmt.Sprintf("websocket upgrade failed (HTTP %d)", resp.StatusCode))
	}
	expected := computeWSAccept(wsKey)
	if got := strings.TrimSpace(resp.Header.Get("Sec-WebSocket-Accept")); got != expected {
		_ = conn.Close()
		return nil, nil, NewWireError(CodeAuthorityUnavailable, "invalid Sec-WebSocket-Accept")
	}
	return conn, br, nil
}

func computeWSAccept(key string) string {
	h := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	return base64.StdEncoding.EncodeToString(h[:])
}

func writeWSFrame(w io.Writer, opcode byte, payload []byte) error {
	var hdr [14]byte
	hdr[0] = 0x80 | (opcode & 0x0F)
	n := len(payload)
	idx := 2
	switch {
	case n < 126:
		hdr[1] = 0x80 | byte(n)
	case n <= 65535:
		hdr[1] = 0x80 | 126
		binary.BigEndian.PutUint16(hdr[2:4], uint16(n))
		idx = 4
	default:
		hdr[1] = 0x80 | 127
		binary.BigEndian.PutUint64(hdr[2:10], uint64(n))
		idx = 10
	}
	var mask [4]byte
	_, _ = rand.Read(mask[:])
	copy(hdr[idx:idx+4], mask[:])
	idx += 4
	if _, err := w.Write(hdr[:idx]); err != nil {
		return err
	}
	masked := make([]byte, n)
	for i := 0; i < n; i++ {
		masked[i] = payload[i] ^ mask[i%4]
	}
	_, err := w.Write(masked)
	return err
}

func readWSFrame(r *bufio.Reader) (byte, []byte, error) {
	var b [2]byte
	if _, err := io.ReadFull(r, b[:]); err != nil {
		return 0, nil, err
	}
	opcode := b[0] & 0x0F
	masked := (b[1] & 0x80) != 0
	length := uint64(b[1] & 0x7F)
	switch length {
	case 126:
		var ext [2]byte
		if _, err := io.ReadFull(r, ext[:]); err != nil {
			return 0, nil, err
		}
		length = uint64(binary.BigEndian.Uint16(ext[:]))
	case 127:
		var ext [8]byte
		if _, err := io.ReadFull(r, ext[:]); err != nil {
			return 0, nil, err
		}
		length = binary.BigEndian.Uint64(ext[:])
	}
	if length > MaxFrameV2+1024 {
		return 0, nil, NewWireError(CodePayloadTooLarge, "websocket frame exceeds 1 MiB limit")
	}
	var mask [4]byte
	if masked {
		if _, err := io.ReadFull(r, mask[:]); err != nil {
			return 0, nil, err
		}
	}
	data := make([]byte, length)
	if _, err := io.ReadFull(r, data); err != nil {
		return 0, nil, err
	}
	if masked {
		for i := range data {
			data[i] ^= mask[i%4]
		}
	}
	return opcode, data, nil
}

func (c *Client) clientForNode(node domain.RemoteACPNode, timeout time.Duration) (*http.Client, error) {
	if strings.TrimSpace(node.TLSCAPath) == "" {
		if timeout > 0 && c.httpClient != nil && c.httpClient.Timeout != timeout {
			cp := *c.httpClient
			cp.Timeout = timeout
			return &cp, nil
		}
		if c.httpClient != nil {
			return c.httpClient, nil
		}
		return &http.Client{Timeout: timeout}, nil
	}
	tlsCfg, err := buildTLSConfig(node.TLSCAPath)
	if err != nil {
		return nil, err
	}
	tr := &http.Transport{TLSClientConfig: tlsCfg}
	return &http.Client{Transport: tr, Timeout: timeout}, nil
}

func buildTLSConfig(caPath string) (*tls.Config, error) {
	cfg := &tls.Config{MinVersion: tls.VersionTLS12}
	p := strings.TrimSpace(caPath)
	if p == "" {
		return cfg, nil
	}
	pemBytes, err := os.ReadFile(p)
	if err != nil {
		return nil, NewWireError(CodeInvalidArgument, "cannot read tls_ca_path")
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(pemBytes) {
		return nil, NewWireError(CodeInvalidArgument, "invalid PEM certificate in tls_ca_path")
	}
	cfg.RootCAs = pool
	return cfg, nil
}

func healthProbeURL(endpoint string) string {
	ep := strings.TrimRight(strings.TrimSpace(endpoint), "/")
	if strings.HasPrefix(ep, "wss://") {
		ep = "https://" + strings.TrimPrefix(ep, "wss://")
	} else if strings.HasPrefix(ep, "ws://") {
		ep = "http://" + strings.TrimPrefix(ep, "ws://")
	}
	if strings.HasSuffix(ep, "/health") {
		return ep
	}
	return ep + "/health"
}

func rpcURL(endpoint string) string {
	ep := strings.TrimRight(strings.TrimSpace(endpoint), "/")
	if strings.HasPrefix(ep, "wss://") {
		ep = "https://" + strings.TrimPrefix(ep, "wss://")
	} else if strings.HasPrefix(ep, "ws://") {
		ep = "http://" + strings.TrimPrefix(ep, "ws://")
	}
	return ep
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}
