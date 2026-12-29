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
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	DefaultProtocolVersion = "2024-11-05"
	maxStdioMessageBytes   = 32 << 20
	serverInstructions     = "Use Weft as the creator's local design & visual memory workbench: start with weft_workspace_snapshot, read TASTE.md (weft://playbook/taste) and DESIGN.md before designing or writing UI, inspect visual references with weft_asset_get(include_image=true), and preview batch edits with dry_run=true."
)

type (
	TelemetryFunc     func(ctx context.Context, name, status string, elapsed time.Duration)
	CaptureHandler    func(ctx context.Context, rawArgs json.RawMessage) (any, error)
	SkillRunHandler   func(ctx context.Context, slug string, req apitypes.RunSkillRequest, apply bool) (any, error)
	PackExportHandler func(ctx context.Context, projectID, collectionID, outputPath string, includePrivate bool) (any, error)
	ActionHandler     func(ctx context.Context, rawArgs json.RawMessage) (any, error)
)

type Config struct {
	Version           string
	DataDir           string
	Toolset           string
	Store             *store.Store
	Index             *index.Engine
	AllowWrite        bool
	AllowedIngestDirs []string
	Audit             AuditLogger
	Telemetry         TelemetryFunc
	Capture           CaptureHandler
	SkillRun          SkillRunHandler
	PackExport        PackExportHandler
	DesignSystem      ActionHandler
	PrototypeManage   ActionHandler
	PlaybookQuery     ActionHandler
	PlaybookDistill   ActionHandler
	WorkspaceSnapshot ActionHandler
	ProjectManage     ActionHandler
	CanvasManage      ActionHandler
	TaskManage        ActionHandler
	HistoryUndo       ActionHandler
	UnifiedSearch     ActionHandler
	TopicManage       ActionHandler
	AppPrototype      func(ctx context.Context, id string) (AppPrototype, error) // the screens of a prototype, ready to run
}

type Server struct {
	version           string
	dataDir           string
	toolset           string
	store             *store.Store
	index             *index.Engine
	allowWrite        bool
	allowedIngestDirs []string
	audit             AuditLogger
	telemetry         TelemetryFunc
	capture           CaptureHandler
	skillRun          SkillRunHandler
	packExport        PackExportHandler
	designSystem      ActionHandler
	prototypeManage   ActionHandler
	playbookQuery     ActionHandler
	playbookDistill   ActionHandler
	workspaceSnapshot ActionHandler
	projectManage     ActionHandler
	canvasManage      ActionHandler
	taskManage        ActionHandler
	historyUndo       ActionHandler
	unifiedSearch     ActionHandler
	topicManage       ActionHandler
	appPrototype      func(ctx context.Context, id string) (AppPrototype, error)
}

func NewServer(cfg Config) (*Server, error) {
	ver := strings.TrimSpace(cfg.Version)
	if ver == "" {
		ver = apitypes.ReleaseVersion
	}
	roots, err := phash.CanonicalizeAllowedDirs(cfg.AllowedIngestDirs)
	if err != nil {
		return nil, err
	}
	return &Server{
		version: ver, dataDir: strings.TrimSpace(cfg.DataDir), toolset: strings.TrimSpace(cfg.Toolset), store: cfg.Store, index: cfg.Index, allowWrite: cfg.AllowWrite,
		allowedIngestDirs: roots, audit: cfg.Audit, telemetry: cfg.Telemetry,
		capture: cfg.Capture, skillRun: cfg.SkillRun, packExport: cfg.PackExport,
		designSystem: cfg.DesignSystem, prototypeManage: cfg.PrototypeManage,
		playbookQuery: cfg.PlaybookQuery, playbookDistill: cfg.PlaybookDistill,
		workspaceSnapshot: cfg.WorkspaceSnapshot, projectManage: cfg.ProjectManage,
		canvasManage: cfg.CanvasManage, taskManage: cfg.TaskManage, historyUndo: cfg.HistoryUndo,
		unifiedSearch: cfg.UnifiedSearch, topicManage: cfg.TopicManage, appPrototype: cfg.AppPrototype,
	}, nil
}

func (s *Server) AllowWrite() bool                { return s != nil && s.allowWrite }
func (s *Server) Serve(ctx context.Context) error { return s.ServeStdio(ctx, os.Stdin, os.Stdout) }

func (s *Server) ServeStdio(ctx context.Context, r io.Reader, w io.Writer) error {
	if r == nil || w == nil {
		return domain.NewError(domain.ErrInvalidArgument, "stdio reader and writer are required")
	}
	br, bw := bufio.NewReaderSize(r, 64*1024), bufio.NewWriter(w)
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
				_, _ = bw.Write(encodeRPC(nil, nil, -32600, "request exceeds maximum stdio frame size"))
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
		if resp, ok := s.HandleJSONRPC(ctx, trimmed); ok {
			if _, err := bw.Write(resp); err != nil {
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
}

type jsonRPCRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

func (s *Server) HandleJSONRPC(ctx context.Context, raw []byte) ([]byte, bool) {
	var req jsonRPCRequest
	if err := json.Unmarshal(raw, &req); err != nil {
		return encodeRPC(json.RawMessage("null"), nil, -32700, "parse error"), true
	}
	isNotif := len(bytes.TrimSpace(req.ID)) == 0
	if !isNotif {
		var id any
		if err := json.Unmarshal(req.ID, &id); err != nil {
			return encodeRPC(nil, nil, -32600, "invalid request ID"), true
		}
		switch id.(type) {
		case string, float64:
			if domain.ValidatePublicData(id) != nil {
				return encodeRPC(nil, nil, -32600, "invalid request ID"), true
			}
		default:
			return encodeRPC(nil, nil, -32600, "invalid request ID"), true
		}
	}
	if req.JSONRPC != "2.0" || strings.TrimSpace(req.Method) == "" {
		if isNotif {
			return nil, false
		}
		return encodeRPC(req.ID, nil, -32600, "invalid JSON-RPC 2.0 request"), true
	}
	if isNotif || req.Method == "notifications/initialized" || req.Method == "notifications/cancelled" || req.Method == "initialized" {
		return nil, false
	}

	switch req.Method {
	case "initialize":
		var p struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(req.Params, &p)
		proto := DefaultProtocolVersion
		if pv := strings.TrimSpace(p.ProtocolVersion); pv == "2024-11-05" || pv == "2025-03-26" || pv == "2025-06-18" || pv == "2026-07-28" {
			proto = pv
		}
		return encodeRPC(req.ID, map[string]any{
			"protocolVersion": proto,
			"capabilities": map[string]any{
				"resources": map[string]any{},
				"prompts":   map[string]any{},
				"tools":     map[string]any{"listChanged": false},
				"extensions": map[string]any{
					MCPAppExtensionKey: map[string]any{"version": MCPAppExtensionVersion},
				},
			},
			"serverInfo":   map[string]any{"name": "weft", "version": SanitizeString(s.version)},
			"instructions": serverInstructions,
		}, 0, ""), true
	case "ping":
		return encodeRPC(req.ID, map[string]any{}, 0, ""), true
	case "tools/list":
		return encodeRPC(req.ID, map[string]any{"tools": ListToolSchemasForProfile(s.allowWrite, s.toolset)}, 0, ""), true
	case "resources/list":
		return encodeRPC(req.ID, map[string]any{"resources": s.listAllResources(ctx)}, 0, ""), true
	case "resources/templates/list":
		return encodeRPC(req.ID, map[string]any{"resourceTemplates": ListAllResourceTemplates()}, 0, ""), true
	case "resources/read":
		var p struct {
			URI string `json:"uri"`
		}
		if json.Unmarshal(req.Params, &p) != nil {
			return encodeRPC(req.ID, nil, -32602, "invalid resource URI"), true
		}
		var (
			out any
			err error
		)
		if IsMCPAppURI(p.URI) {
			out, err = s.ReadMCPAppResource(ctx, p.URI)
		} else {
			out, err = s.ReadResource(ctx, p.URI)
		}
		if err != nil {
			return encodeRPC(req.ID, nil, -32602, err.Error()), true
		}
		return encodeRPC(req.ID, out, 0, ""), true
	case "prompts/list":
		return encodeRPC(req.ID, map[string]any{"prompts": s.ListPrompts(ctx)}, 0, ""), true
	case "prompts/get":
		var p struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if json.Unmarshal(req.Params, &p) != nil {
			return encodeRPC(req.ID, nil, -32602, "invalid prompt request"), true
		}
		out, err := s.GetPrompt(ctx, p.Name, p.Arguments)
		if err != nil {
			return encodeRPC(req.ID, nil, -32602, err.Error()), true
		}
		return encodeRPC(req.ID, out, 0, ""), true
	case "tools/call":
		var p struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if json.Unmarshal(req.Params, &p) != nil {
			return encodeRPC(req.ID, nil, -32602, "invalid tools/call params"), true
		}
		name := strings.TrimSpace(p.Name)
		if !IsWhitelistedTool(name) {
			return encodeRPC(req.ID, nil, -32602, "unknown or disallowed tool name"), true
		}
		return encodeRPC(req.ID, s.CallTool(ctx, name, p.Arguments), 0, ""), true
	default:
		return encodeRPC(req.ID, nil, -32601, "method not found"), true
	}
}

func (s *Server) auditLog(entry AuditEntry) {
	if s != nil && s.audit != nil {
		_ = s.audit.Log(entry)
	}
}

func encodeRPC(id json.RawMessage, result any, errCode int, errMsg string) []byte {
	if len(bytes.TrimSpace(id)) == 0 {
		id = json.RawMessage("null")
	}
	resp := map[string]any{"jsonrpc": "2.0", "id": id}
	if errCode != 0 {
		resp["error"] = map[string]any{"code": errCode, "message": SanitizeString(errMsg)}
	} else {
		resp["result"] = result
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(resp)
	return bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
}

var errLineTooLong = errors.New("stdio frame exceeds maximum size")

func readBoundedLine(br *bufio.Reader, maxBytes int) ([]byte, error) {
	var buf bytes.Buffer
	for {
		chunk, err := br.ReadSlice('\n')
		if buf.Len()+len(chunk) > maxBytes {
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
