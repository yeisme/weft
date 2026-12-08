package remote_test

import (
	"bufio"
	"context"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/acp/remote"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
)

func TestProtoV2ConstantsAnd17Events(t *testing.T) {
	if remote.ProtocolV2 != "acp.remote.v1" || remote.NodeProtocolV2 != "lares.node.v2" {
		t.Fatalf("unexpected protocol constants: %q / %q", remote.ProtocolV2, remote.NodeProtocolV2)
	}
	if remote.MaxFrameV2 != 1<<20 || remote.WSCloseRevoked != 4003 || remote.WSCloseSuperseded != 4009 {
		t.Fatalf("unexpected frame/close constants")
	}
	if len(remote.AllEngineIDs) != 6 {
		t.Fatalf("expected 6 locked engines, got %d", len(remote.AllEngineIDs))
	}
	if len(remote.AllEventTypes) != 17 {
		t.Fatalf("expected 17 canonical events, got %d", len(remote.AllEventTypes))
	}
	for _, et := range remote.AllEventTypes {
		if !remote.IsValidEventType(et) {
			t.Fatalf("expected valid event type %q", et)
		}
	}
	if err := remote.ValidateFrameSize(make([]byte, remote.MaxFrameV2+1)); err == nil || !strings.Contains(err.Error(), remote.CodePayloadTooLarge) {
		t.Fatalf("expected payload_too_large error, got %v", err)
	}
}

func TestRegistrySixEnginesSHA256AndHomeMasking(t *testing.T) {
	home := t.TempDir()
	binDir := filepath.Join(home, ".local", "bin")
	if err := os.MkdirAll(binDir, 0o755); err != nil {
		t.Fatal(err)
	}
	fakeCodex := filepath.Join(binDir, "codex-acp")
	content := []byte("#!/bin/sh\necho codex\n")
	if err := os.WriteFile(fakeCodex, content, 0o755); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(content)
	wantHash := hex.EncodeToString(sum[:])

	reg := remote.NewRegistry(home)
	reg.SetLookPathForTest(func(bin string) (string, error) {
		if bin == "codex-acp" {
			return fakeCodex, nil
		}
		return "", os.ErrNotExist
	})

	atts := reg.Discover()
	if len(atts) != 6 {
		t.Fatalf("expected 6 engines, got %d", len(atts))
	}
	var foundCodex, foundAGY, foundMCP bool
	for _, a := range atts {
		if a.EngineID == remote.EngineCodexACP {
			foundCodex = true
			if !a.Installed || a.BinarySHA256 != wantHash {
				t.Fatalf("codex attestation mismatch: %+v", a)
			}
			if !strings.HasPrefix(a.ResolvedPath, "~/") || strings.Contains(a.ResolvedPath, home) {
				t.Fatalf("resolved path was not masked to ~/: %q", a.ResolvedPath)
			}
		}
		if a.EngineID == remote.EngineAGYACP {
			foundAGY = true
			if !a.LocalOnlyNonRoute {
				t.Fatalf("agy-acp MUST set local_only_non_route=true")
			}
		}
		if a.EngineID == remote.EngineMCPNative {
			foundMCP = true
			if !a.Installed {
				t.Fatalf("mcp-native should always report installed=true")
			}
		}
	}
	if !foundCodex || !foundAGY || !foundMCP {
		t.Fatalf("missing expected engines: codex=%v agy=%v mcp=%v", foundCodex, foundAGY, foundMCP)
	}

	// Enforce AGY local-only compliance
	if err := remote.ValidateRemoteEngine(remote.EngineAGYACP); err == nil || !strings.Contains(err.Error(), remote.CodeAGYReverseProxyProhibited) {
		t.Fatalf("expected agy_reverse_proxy_prohibited, got %v", err)
	}
}

func TestRiskClassifierR0ToR4(t *testing.T) {
	// R0
	d0 := remote.ClassifyToolCall(remote.ToolCallContext{ToolName: "fs/read_text_file"})
	if d0.RiskTier != remote.RiskR0 || !d0.AutoAllow {
		t.Fatalf("expected R0 auto-allow, got %+v", d0)
	}
	// R1
	d1 := remote.ClassifyToolCall(remote.ToolCallContext{ToolName: "fs/write_text_file", ProfileAllowsR1: true})
	if d1.RiskTier != remote.RiskR1 || !d1.AutoAllow {
		t.Fatalf("expected R1 profile auto-allow, got %+v", d1)
	}
	// R2
	d2 := remote.ClassifyToolCall(remote.ToolCallContext{ToolName: "mcp.write.create_issue"})
	if d2.RiskTier != remote.RiskR2 || !d2.RequiresApproval || d2.AllowAlwaysAllowed {
		t.Fatalf("expected R2 requiring approval with allow_always stripped, got %+v", d2)
	}
	// R3
	d3 := remote.ClassifyToolCall(remote.ToolCallContext{ToolName: "deploy.production"})
	if d3.RiskTier != remote.RiskR3 || !d3.RequiresApproval || !d3.StripAllowAlways || d3.AllowAlwaysAllowed {
		t.Fatalf("expected R3 step-up with allow_always_permitted=false, got %+v", d3)
	}
	// R4: AGY remote reverse proxy
	dAGY := remote.ClassifyToolCall(remote.ToolCallContext{EngineID: remote.EngineAGYACP, Remote: true, ToolName: "shell"})
	if dAGY.RiskTier != remote.RiskR4 || !dAGY.HardBlocked || dAGY.ReasonCode != remote.CodeAGYReverseProxyProhibited {
		t.Fatalf("expected R4 agy_reverse_proxy_prohibited, got %+v", dAGY)
	}
	// R4: self-approval
	dSelf := remote.ClassifyToolCall(remote.ToolCallContext{ToolName: "edit_file", SelfApproval: true})
	if dSelf.RiskTier != remote.RiskR4 || dSelf.ReasonCode != remote.CodeSelfApprovalForbidden {
		t.Fatalf("expected R4 self_approval_forbidden, got %+v", dSelf)
	}
	// R4: go test -race
	dRace := remote.ClassifyToolCall(remote.ToolCallContext{ToolName: "shell", Command: "go test -race ./..."})
	if dRace.RiskTier != remote.RiskR4 || !dRace.HardBlocked {
		t.Fatalf("expected R4 block for go test -race, got %+v", dRace)
	}
	// R4: denied path
	dPath := remote.ClassifyToolCall(remote.ToolCallContext{ToolName: "fs/read_text_file", TargetPaths: []string{"~/.ssh/id_ed25519"}})
	if dPath.RiskTier != remote.RiskR4 || dPath.ReasonCode != remote.CodePolicyR4Forbidden {
		t.Fatalf("expected R4 policy_r4_forbidden on ~/.ssh, got %+v", dPath)
	}
}

func TestScrubberAll14RulesAndZeroPlaintext(t *testing.T) {
	sc := remote.NewScrubber()
	if sc.RuleCount() != 14 {
		t.Fatalf("expected 14 compiled RE2 rules, got %d", sc.RuleCount())
	}
	raw := strings.Join([]string{
		"-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtoken\n-----END RSA PRIVATE KEY-----",
		"Authorization: Bearer super_secret_token_999",
		"Cookie: sid=abcdef123456",
		"X-API-Key: my_header_secret_123",
		"aig_live_1234567890abcdef",
		"enr_ab12cd.secretpayload1234567890",
		"sk-ant-api03-abcdefghijklmno12345",
		"sk-proj-abcdefghijklmnopqrstuvwxyz1234",
		"ghp_1234567890abcdefghij1234567890abcd",
		"AKIAIOSFODNN7EXAMPLE",
		"AIzaSyD1234567890abcdef1234567890abcdef",
		"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123456",
		"https://example.com/file?X-Amz-Signature=deadbeef12345&foo=bar",
		`password="my_super_secret_pw"`,
	}, "\n")

	scrubbed, sum := sc.ScrubText(raw)
	if sum.TotalRedactions < 14 || len(sum.RulesHit) < 14 {
		t.Fatalf("expected all 14 rules hit, got total=%d rules=%+v", sum.TotalRedactions, sum.RulesHit)
	}
	for _, secret := range []string{
		"super_secret_token_999", "abcdef123456", "my_header_secret_123",
		"aig_live_1234567890abcdef", "enr_ab12cd.secretpayload1234567890",
		"sk-ant-api03", "sk-proj-abcdef", "ghp_1234567890", "AKIAIOSFODNN7EXAMPLE",
		"AIzaSyD123456", "signaturepart123456", "deadbeef12345", "my_super_secret_pw",
	} {
		if strings.Contains(scrubbed, secret) {
			t.Fatalf("secret %q leaked into scrubbed output!", secret)
		}
	}
	summaryJSON, _ := json.Marshal(sum)
	if strings.Contains(string(summaryJSON), "AKIAIOSFODNN7EXAMPLE") || strings.Contains(string(summaryJSON), "super_secret") {
		t.Fatalf("plaintext secret leaked into RedactionSummary JSON: %s", string(summaryJSON))
	}
}

type memNodeStore struct {
	nodes map[string]domain.RemoteACPNode
}

func (m *memNodeStore) ListRemoteACPNodes(context.Context) ([]domain.RemoteACPNode, error) {
	out := make([]domain.RemoteACPNode, 0, len(m.nodes))
	for _, n := range m.nodes {
		out = append(out, n)
	}
	return out, nil
}
func (m *memNodeStore) GetRemoteACPNode(_ context.Context, idOrNodeID string) (domain.RemoteACPNode, error) {
	if n, ok := m.nodes[idOrNodeID]; ok {
		return n, nil
	}
	for _, n := range m.nodes {
		if n.NodeID == idOrNodeID {
			return n, nil
		}
	}
	return domain.RemoteACPNode{}, domain.NewError(domain.ErrNotFound, "node not found")
}
func (m *memNodeStore) SaveRemoteACPNode(_ context.Context, n domain.RemoteACPNode) (domain.RemoteACPNode, error) {
	if n.ID == "" {
		n.ID = "rnp_test_" + n.NodeID
	}
	m.nodes[n.ID] = n
	return n, nil
}
func (m *memNodeStore) UpdateRemoteACPNodeState(_ context.Context, id string, state domain.RemoteACPNodeState, hb, lastErr string, engines []string) error {
	n := m.nodes[id]
	n.State = state
	n.LastHeartbeatAt = hb
	n.LastError = lastErr
	if len(engines) > 0 {
		n.Engines = engines
	}
	m.nodes[id] = n
	return nil
}
func (m *memNodeStore) IncrementRemoteACPNodeRedactions(_ context.Context, id string, delta int64) error {
	n := m.nodes[id]
	n.RedactionCount += delta
	m.nodes[id] = n
	return nil
}
func (m *memNodeStore) DeleteRemoteACPNode(_ context.Context, id string) error {
	delete(m.nodes, id)
	return nil
}

func TestHubEnrollHealthExecuteTurnScrubbingAndRevoke(t *testing.T) {
	var seenPrompt string
	var seenAuth string
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenAuth = r.Header.Get("Authorization")
		if r.URL.Path == "/health" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true,"protocol":"acp.remote.v1","engines":["codex-acp","claude-acp"]}`))
			return
		}
		var env remote.EnvelopeV2
		_ = json.NewDecoder(r.Body).Decode(&env)
		if env.Method == "session/prompt" {
			var p map[string]any
			_ = json.Unmarshal(env.Params, &p)
			seenPrompt, _ = p["prompt"].(string)
			w.Header().Set("Content-Type", "text/event-stream")
			fl, _ := w.(http.Flusher)
			fmt.Fprintf(w, "data: {\"event_type\":\"text.delta\",\"delta\":\"Hello \"}\n\n")
			if fl != nil {
				fl.Flush()
			}
			fmt.Fprintf(w, "data: {\"event_type\":\"text.delta\",\"delta\":\"from remote\"}\n\n")
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer ts.Close()

	st := &memNodeStore{nodes: map[string]domain.RemoteACPNode{}}
	creds := agent.NewCredentials(t.TempDir())
	evHub := events.NewHub(16)
	hub := remote.NewHub(st, creds, remote.NewClient(ts.Client()), remote.NewRegistry(t.TempDir()), evHub)

	// 1. Enroll generates enr_... token and connect command
	enr, err := hub.EnrollNode(context.Background(), remote.EnrollRequest{
		Name: "Studio Mac", HubURL: "http://127.0.0.1:7420",
	})
	if err != nil {
		t.Fatalf("EnrollNode: %v", err)
	}
	if !strings.HasPrefix(enr.EnrollmentToken, "enr_") || !strings.Contains(enr.ConnectCommand, "lares-node connect") || !strings.Contains(enr.ConnectCommand, remote.ProtocolV2) {
		t.Fatalf("unexpected enroll result: %+v", enr)
	}
	if !hub.HasToken(enr.Node.ID) {
		t.Fatalf("expected enrollment token stored in 0600 credentials")
	}

	// 2. Register live endpoint + bearer token, probe health, execute scrubbed turn
	node, err := hub.RegisterNode(context.Background(), remote.RegisterNodeRequest{
		Name: "Worker 1", EndpointURL: ts.URL, Transport: domain.RemoteTransportHTTPSSSE,
		Engines: []string{"codex-acp"}, Token: "bearer_node_tok_123",
	})
	if err != nil {
		t.Fatalf("RegisterNode: %v", err)
	}
	updated, health, err := hub.CheckNodeHealth(context.Background(), node.ID)
	if err != nil || !health.OK || updated.State != domain.RemoteNodeOnline {
		t.Fatalf("CheckNodeHealth failed: updated=%+v health=%+v err=%v", updated, health, err)
	}
	if seenAuth != "Bearer bearer_node_tok_123" {
		t.Fatalf("expected bearer header on health probe, got %q", seenAuth)
	}

	var streamed strings.Builder
	turnRes, err := hub.ExecuteTurn(context.Background(), node.ID, remote.EngineCodexACP, "ses_1",
		"Analyze key AKIAIOSFODNN7EXAMPLE please", 5*time.Second, func(d string) { streamed.WriteString(d) })
	if err != nil {
		t.Fatalf("ExecuteTurn: %v", err)
	}
	if turnRes.Output != "Hello from remote" || streamed.String() != "Hello from remote" {
		t.Fatalf("unexpected output=%q streamed=%q", turnRes.Output, streamed.String())
	}
	if strings.Contains(seenPrompt, "AKIAIOSFODNN7EXAMPLE") || !strings.Contains(seenPrompt, "[redacted:aws_access_key]") {
		t.Fatalf("prompt was not scrubbed before transmission: %q", seenPrompt)
	}
	if st.nodes[node.ID].RedactionCount != 1 {
		t.Fatalf("expected redaction_count=1, got %d", st.nodes[node.ID].RedactionCount)
	}

	// 3. Reject AGY over remote
	if _, err := hub.ExecuteTurn(context.Background(), node.ID, remote.EngineAGYACP, "ses_1", "hi", time.Second, nil); err == nil || !strings.Contains(err.Error(), remote.CodeAGYReverseProxyProhibited) {
		t.Fatalf("expected agy_reverse_proxy_prohibited, got %v", err)
	}

	// 4. Revoke sets state=revoked, wipes 0600 credentials, blocks future turns
	rev, err := hub.RevokeNode(context.Background(), node.ID)
	if err != nil || !rev.Revoked || rev.CloseCode != 4003 || rev.Node.State != domain.RemoteNodeRevoked {
		t.Fatalf("RevokeNode failed: %+v err=%v", rev, err)
	}
	if hub.HasToken(node.ID) {
		t.Fatalf("expected tokens wiped after revoke")
	}
	if _, err := hub.ExecuteTurn(context.Background(), node.ID, remote.EngineCodexACP, "ses_1", "hi", time.Second, nil); err == nil || !strings.Contains(err.Error(), remote.CodeNodeRevoked) {
		t.Fatalf("expected node_revoked on turn after revoke, got %v", err)
	}
}

func TestClientWSSStreamAndRevoke4003(t *testing.T) {
	writeServerFrame := func(w io.Writer, opcode byte, payload []byte) {
		hdr := []byte{0x80 | (opcode & 0x0F)}
		if len(payload) < 126 {
			hdr = append(hdr, byte(len(payload)))
		} else {
			hdr = append(hdr, 126, byte(len(payload)>>8), byte(len(payload)))
		}
		_, _ = w.Write(hdr)
		_, _ = w.Write(payload)
	}
	readClientFrame := func(r *bufio.Reader) []byte {
		var b [2]byte
		_, _ = io.ReadFull(r, b[:])
		ln := int(b[1] & 0x7F)
		if ln == 126 {
			var ext [2]byte
			_, _ = io.ReadFull(r, ext[:])
			ln = int(binary.BigEndian.Uint16(ext[:]))
		}
		var mask [4]byte
		_, _ = io.ReadFull(r, mask[:])
		data := make([]byte, ln)
		_, _ = io.ReadFull(r, data)
		for i := range data {
			data[i] ^= mask[i%4]
		}
		return data
	}

	wsSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get("Sec-WebSocket-Key")
		h := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
		accept := base64.StdEncoding.EncodeToString(h[:])
		hj, ok := w.(http.Hijacker)
		if !ok {
			http.Error(w, "no hijack", 500)
			return
		}
		conn, rw, err := hj.Hijack()
		if err != nil {
			return
		}
		defer conn.Close()
		_, _ = fmt.Fprintf(rw, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n", accept)
		_ = rw.Flush()

		_ = readClientFrame(rw.Reader)
		if r.URL.Path == "/revoked" {
			var cp [2]byte
			binary.BigEndian.PutUint16(cp[:], uint16(remote.WSCloseRevoked))
			writeServerFrame(conn, 0x8, cp[:])
			return
		}
		writeServerFrame(conn, 0x1, []byte(`{"event_type":"text.delta","delta":"WS "}`))
		writeServerFrame(conn, 0x1, []byte(`{"event_type":"turn.completed","text":"WS done"}`))
	}))
	defer wsSrv.Close()

	wsURL := "ws" + strings.TrimPrefix(wsSrv.URL, "http")
	cli := remote.NewClient(wsSrv.Client())
	res, err := cli.ExecuteTurn(context.Background(), remote.TurnRequest{
		Node: domain.RemoteACPNode{
			ID: "rnp_ws", NodeID: "node_ws", Name: "WS Worker",
			EndpointURL: wsURL + "/stream", Transport: domain.RemoteTransportWSS, State: domain.RemoteNodeOnline,
		},
		EngineID: remote.EngineClaudeACP, SessionID: "ses_ws", Prompt: "hello ws", Timeout: 5 * time.Second,
	})
	if err != nil || !strings.Contains(res.Output, "WS") {
		t.Fatalf("WSS ExecuteTurn failed: res=%+v err=%v", res, err)
	}

	_, revErr := cli.ExecuteTurn(context.Background(), remote.TurnRequest{
		Node: domain.RemoteACPNode{
			ID: "rnp_ws2", NodeID: "node_ws2", Name: "WS Revoked",
			EndpointURL: wsURL + "/revoked", Transport: domain.RemoteTransportWSS, State: domain.RemoteNodeOnline,
		},
		EngineID: remote.EngineClaudeACP, SessionID: "ses_ws2", Prompt: "hello", Timeout: 5 * time.Second,
	})
	if revErr == nil || !strings.Contains(revErr.Error(), remote.CodeNodeRevoked) {
		t.Fatalf("expected node_revoked on WS 4003 close frame, got %v", revErr)
	}
}
