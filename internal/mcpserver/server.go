package mcpserver

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/phash"
)

const (
	// DefaultProtocolVersion is the MCP protocol version negotiated on initialize.
	DefaultProtocolVersion = "2024-11-05"

	// maxStdioMessageBytes bounds a single JSON-RPC line at 32 MiB (accommodates
	// <=20 MiB base64 weft_asset_ingest payloads without unbounded allocation).
	maxStdioMessageBytes = 32 << 20

	serverInstructions = "Use Weft to inspect the Vault, drama projects, and templates. Translation previews are read-only. Mutating tools require write permission."
)

// Config configures the 14-tool MCP server.
type Config struct {
	Studio            StudioFunc
	Telemetry         TelemetryFunc
	Version           string
	Vault             kernel.AssetStore
	Evidence          kernel.EvidenceStore
	DigestResolver    evidence.DigestResolver
	AllowWrite        bool
	AllowedIngestDirs []string
	Audit             AuditLogger
}

// Server is Weft's 14-tool JSON-RPC 2.0 MCP server.
type Server struct {
	studio            StudioFunc
	telemetry         TelemetryFunc
	version           string
	vault             kernel.AssetStore
	evidence          kernel.EvidenceStore
	resolver          evidence.DigestResolver
	allowWrite        bool
	allowedIngestDirs []string
	audit             AuditLogger
}

// NewServer constructs a pure-stdio Weft MCP server. Any configured
// AllowedIngestDirs are canonicalized and validated (rejecting roots and
// sensitive directories) at startup.
func NewServer(cfg Config) (*Server, error) {
	version := strings.TrimSpace(cfg.Version)
	if version == "" {
		version = "0.3.0"
	}
	roots, err := phash.CanonicalizeAllowedDirs(cfg.AllowedIngestDirs)
	if err != nil {
		return nil, err
	}
	return &Server{studio: cfg.Studio, telemetry: cfg.Telemetry,
		version:           version,
		vault:             cfg.Vault,
		evidence:          cfg.Evidence,
		resolver:          cfg.DigestResolver,
		allowWrite:        cfg.AllowWrite,
		allowedIngestDirs: roots,
		audit:             cfg.Audit,
	}, nil
}

// AllowWrite reports whether write MCP tools (weft_asset_ingest and
// weft_evidence_record) are enabled on this server instance.
func (s *Server) AllowWrite() bool {
	return s != nil && s.allowWrite
}

// Serve runs the MCP server over os.Stdin and os.Stdout until EOF or ctx cancellation.
func (s *Server) Serve(ctx context.Context) error {
	return s.ServeStdio(ctx, os.Stdin, os.Stdout)
}

// ServeStdio reads newline-delimited JSON-RPC 2.0 messages from r and writes
// responses to w. It opens ZERO network listeners.
func (s *Server) ServeStdio(ctx context.Context, r io.Reader, w io.Writer) error {
	if r == nil || w == nil {
		return domain.NewError(domain.ErrInvalidArgument, "stdio reader and writer are required")
	}
	br := bufio.NewReaderSize(r, 64*1024)
	bw := bufio.NewWriter(w)

	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		line, err := readBoundedLine(br, maxStdioMessageBytes)
		if err != nil {
			if errors.Is(err, io.EOF) {
				return nil
			}
			if errors.Is(err, errLineTooLong) {
				resp := encodeRPCError(nil, -32600, "request exceeds maximum stdio frame size")
				_, _ = bw.Write(resp)
				_ = bw.WriteByte('\n')
				_ = bw.Flush()
				continue
			}
			return err
		}

		trimmed := bytes.TrimSpace(line)
		if len(trimmed) == 0 {
			continue
		}

		respBytes, shouldRespond := s.HandleJSONRPC(ctx, trimmed)
		if !shouldRespond {
			continue
		}
		if _, err := bw.Write(respBytes); err != nil {
			return err
		}
		if err := bw.WriteByte('\n'); err != nil {
			return err
		}
		if err := bw.Flush(); err != nil {
			return err
		}
	}
}

type jsonRPCRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type jsonRPCResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *jsonRPCError   `json:"error,omitempty"`
}

type jsonRPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// HandleJSONRPC processes a single JSON-RPC 2.0 request or notification and
// returns the serialized JSON response and whether a response should be emitted.
func (s *Server) HandleJSONRPC(ctx context.Context, raw []byte) (reply []byte, respond bool) {
	var req jsonRPCRequest
	if err := json.Unmarshal(raw, &req); err != nil {
		return encodeRPCError(json.RawMessage("null"), -32700, "parse error"), true
	}

	isNotification := len(bytes.TrimSpace(req.ID)) == 0
	if !isNotification {
		var id any
		if e := json.Unmarshal(req.ID, &id); e != nil {
			return encodeRPCError(nil, -32600, "invalid request ID"), true
		}
		switch id.(type) {
		case string, float64:
			if domain.ValidatePublicData(id) != nil {
				return encodeRPCError(nil, -32600, "invalid request ID"), true
			}
		default:
			return encodeRPCError(nil, -32600, "invalid request ID"), true
		}
	}
	if req.JSONRPC != "2.0" || strings.TrimSpace(req.Method) == "" {
		if isNotification {
			return nil, false
		}
		return encodeRPCError(req.ID, -32600, "invalid JSON-RPC 2.0 request"), true
	}

	switch req.Method {
	case "initialize", "ping", "tools/list", "prompts/list", "prompts/get", "resources/list", "resources/read":
		if !isNotification && s.telemetry != nil {
			start := time.Now()
			defer func() {
				var result struct{ Error *jsonRPCError }
				status := "ok"
				if json.Unmarshal(reply, &result) != nil || result.Error != nil {
					status = "error"
				}
				s.telemetry(ctx, req.Method, status, time.Since(start))
			}()
		}
	}

	switch req.Method {
	case "notifications/initialized", "notifications/cancelled", "initialized":
		return nil, false

	case "initialize":
		if isNotification {
			return nil, false
		}
		var initParams struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		if len(bytes.TrimSpace(req.Params)) > 0 {
			_ = json.Unmarshal(req.Params, &initParams)
		}
		proto := DefaultProtocolVersion
		switch strings.TrimSpace(initParams.ProtocolVersion) {
		case "2024-11-05", "2025-03-26", "2025-06-18":
			proto = strings.TrimSpace(initParams.ProtocolVersion)
		}
		return encodeRPCResult(req.ID, map[string]any{
			"protocolVersion": proto,
			"capabilities": map[string]any{
				"resources": map[string]any{}, "prompts": map[string]any{},
				"tools": map[string]any{
					"listChanged": false,
				},
			},
			"serverInfo": map[string]any{
				"name":    "weft",
				"version": SanitizeString(s.version),
			},
			"instructions": serverInstructions,
		}), true

	case "ping":
		if isNotification {
			return nil, false
		}
		return encodeRPCResult(req.ID, map[string]any{}), true

	case "tools/list":
		if isNotification {
			return nil, false
		}
		return encodeRPCResult(req.ID, map[string]any{
			"tools": ListToolSchemas(s.allowWrite),
		}), true

	case "resources/list", "resources/read", "prompts/list", "prompts/get":
		if isNotification {
			return nil, false
		}
		out, e := s.studioResult(ctx, req.Method, req.Params)
		if e != nil {
			return encodeRPCError(req.ID, -32602, "resource or prompt unavailable"), true
		}
		return encodeRPCResult(req.ID, out), true
	case "tools/call":
		if isNotification {
			return nil, false
		}
		var callParams struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &callParams); err != nil {
			return encodeRPCError(req.ID, -32602, "invalid tools/call params"), true
		}
		toolName := strings.TrimSpace(callParams.Name)
		if !IsWhitelistedTool(toolName) {
			return encodeRPCError(req.ID, -32602, "unknown or disallowed tool name"), true
		}
		result := s.CallTool(ctx, toolName, callParams.Arguments)
		return encodeRPCResult(req.ID, result), true

	default:
		if isNotification {
			return nil, false
		}
		return encodeRPCError(req.ID, -32601, "method not found"), true
	}
}

// CallTool dispatches directly to one of the whitelisted MCP tools.
func (s *Server) CallTool(ctx context.Context, name string, rawArgs json.RawMessage) (result ToolResult) {
	started := time.Now()
	if s.telemetry != nil && IsWhitelistedTool(name) {
		defer func() {
			status := "ok"
			if result.IsError {
				status = "error"
			}
			s.telemetry(ctx, name, status, time.Since(started))
		}()
	}
	switch name {
	case ToolAssetGet:
		return s.handleAssetGet(ctx, rawArgs)
	case ToolAssetIngest:
		return s.handleAssetIngest(ctx, rawArgs)
	case ToolAssetSearch:
		return s.handleAssetSearch(ctx, rawArgs)
	case ToolEvidenceRecord:
		return s.handleEvidenceRecord(ctx, rawArgs)
	case ToolKitResolve:
		return s.handleKitResolve(ctx, rawArgs)
	case ToolTemplateAssets:
		return s.handleTemplateAssets(ctx, rawArgs)
	default:
		if IsWhitelistedTool(name) {
			if !s.allowWrite && RequiresWrite(name, rawArgs) {
				return errorToolResultWithCode(ErrCodeWriteDisabled, "write permission required", nil)
			}
			out, e := s.studioResult(ctx, name, rawArgs)
			if e != nil {
				return errorToolResult(e)
			}
			return okToolResult(out)
		}
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "unknown or disallowed tool name"))
	}
}

func (s *Server) auditLog(entry AuditEntry) {
	if s == nil || s.audit == nil {
		return
	}
	_ = s.audit.Log(entry)
}

func encodeRPCResult(id json.RawMessage, result any) []byte {
	if len(bytes.TrimSpace(id)) == 0 {
		id = json.RawMessage("null")
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(jsonRPCResponse{
		JSONRPC: "2.0",
		ID:      id,
		Result:  result,
	})
	return bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
}

func encodeRPCError(id json.RawMessage, code int, msg string) []byte {
	if len(bytes.TrimSpace(id)) == 0 {
		id = json.RawMessage("null")
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(jsonRPCResponse{
		JSONRPC: "2.0",
		ID:      id,
		Error: &jsonRPCError{
			Code:    code,
			Message: SanitizeString(msg),
		},
	})
	return bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
}

var errLineTooLong = errors.New("stdio frame exceeds maximum size")

func readBoundedLine(br *bufio.Reader, maxBytes int) ([]byte, error) {
	var buf bytes.Buffer
	for {
		chunk, err := br.ReadSlice('\n')
		if buf.Len()+len(chunk) > maxBytes {
			// Drain remainder of oversized line so stream stays synchronized.
			for errors.Is(err, bufio.ErrBufferFull) {
				_, err = br.ReadSlice('\n')
			}
			return nil, errLineTooLong
		}
		buf.Write(chunk)
		if errors.Is(err, bufio.ErrBufferFull) {
			continue
		}
		if err != nil {
			if errors.Is(err, io.EOF) && buf.Len() > 0 {
				return buf.Bytes(), nil
			}
			return nil, err
		}
		return buf.Bytes(), nil
	}
}
