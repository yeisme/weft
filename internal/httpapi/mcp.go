package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/pack"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/pkg/apitypes"
)

// NewMCPServerForServices constructs the 10-tool MCP 2.0 server backed by Vault, Index, Capture & Skills.
func NewMCPServerForServices(
	vaultSvc *ingest.Service,
	idx *index.Engine,
	capSvc *capture.Service,
	skillEng *skills.Engine,
	allowWrite bool,
	allowIngestDirs []string,
	telemetry mcpserver.TelemetryFunc,
) (*mcpserver.Server, error) {
	roots, err := phash.CanonicalizeAllowedDirs(allowIngestDirs)
	if err != nil {
		return nil, err
	}
	return mcpserver.NewServer(mcpserver.Config{
		Store: vaultSvc.Store(), Index: idx, AllowWrite: allowWrite,
		AllowedIngestDirs: roots, Telemetry: telemetry,
		Capture: func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
			var a struct {
				Mode     string   `json:"mode"`
				Title    string   `json:"title"`
				Content  string   `json:"content"`
				URL      string   `json:"url"`
				Path     string   `json:"local_path"`
				AltPath  string   `json:"path"`
				Language string   `json:"language"`
				Filename string   `json:"filename"`
				Stage    string   `json:"stage"`
				Tags     []string `json:"tags"`
				AutoTag  bool     `json:"auto_tag"`
			}
			if err := json.Unmarshal(rawArgs, &a); err != nil {
				return nil, domain.NewError(domain.ErrInvalidArgument, "invalid capture arguments")
			}
			localPath := strings.TrimSpace(a.Path)
			if localPath == "" {
				localPath = strings.TrimSpace(a.AltPath)
			}
			switch strings.ToLower(strings.TrimSpace(a.Mode)) {
			case "url":
				res, err := capSvc.CaptureURL(ctx, apitypes.CaptureURLRequest{URL: a.URL, Title: a.Title, Tags: a.Tags, Stage: a.Stage, AutoTag: a.AutoTag})
				if err != nil {
					return nil, err
				}
				return map[string]any{"asset": toAssetDTO(res.Asset), "fetched": res.Fetched, "auto_tags": res.AutoTags}, nil
			case "thought":
				res, err := capSvc.CaptureThought(ctx, apitypes.CaptureThoughtRequest{Title: a.Title, Content: a.Content, SourceType: "mcp", Tags: a.Tags, Stage: a.Stage, AutoTag: a.AutoTag, AutoSummarize: true})
				if err != nil {
					return nil, err
				}
				return map[string]any{"asset": toAssetDTO(res.Asset), "auto_tags": res.AutoTags, "summary": res.Summary}, nil
			case "snippet":
				res, err := capSvc.CaptureSnippet(ctx, apitypes.CaptureSnippetRequest{Title: a.Title, Content: a.Content, Language: a.Language, Tags: a.Tags, Stage: a.Stage, AutoTag: a.AutoTag})
				if err != nil {
					return nil, err
				}
				return map[string]any{"asset": toAssetDTO(res.Asset), "auto_tags": res.AutoTags}, nil
			case "file":
				safe, err := phash.ValidateAllowedFile(localPath, roots)
				if err != nil {
					return nil, err
				}
				f, err := os.Open(safe)
				if err != nil {
					return nil, domain.WrapError(domain.ErrNotFound, "open file", err)
				}
				defer f.Close()
				tags, _ := parseTagStrings(a.Tags)
				asset, dup, err := vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{
					FilenameHint: filepath.Base(safe), Reader: f, Title: a.Title, Stage: domain.AssetStage(a.Stage), SourceType: domain.SourceMCP, SourceLabel: "mcp", Tags: tags,
				})
				if err != nil {
					return nil, err
				}
				return map[string]any{"asset": toAssetDTO(asset), "deduplicated": dup}, nil
			case "base64":
				raw, err := mcpserver.DecodeBoundedBase64(a.Content, mcpserver.MaxBase64IngestBytes)
				if err != nil {
					return nil, err
				}
				tags, _ := parseTagStrings(a.Tags)
				asset, dup, err := vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{
					FilenameHint: a.Filename, Reader: bytes.NewReader(raw), Title: a.Title, Stage: domain.AssetStage(a.Stage), SourceType: domain.SourceMCP, SourceLabel: "mcp", Tags: tags,
				})
				if err != nil {
					return nil, err
				}
				return map[string]any{"asset": toAssetDTO(asset), "deduplicated": dup}, nil
			default:
				return nil, domain.NewError(domain.ErrInvalidArgument, "mode must be file, base64, url, thought, or snippet")
			}
		},
		SkillRun: func(ctx context.Context, slug string, req apitypes.RunSkillRequest, apply bool) (any, error) {
			run, err := skillEng.Run(ctx, slug, req)
			if err != nil {
				return nil, err
			}
			var changeIDs []string
			if apply {
				for _, p := range run.Proposals {
					if upd, chgID, _, aErr := skillEng.ApplyProposal(ctx, run.ID, p.ID); aErr == nil {
						run = upd
						if chgID != "" {
							changeIDs = append(changeIDs, chgID)
						}
					}
				}
			}
			return map[string]any{"run": toSkillRunDTO(run), "applied": apply, "change_ids": changeIDs}, nil
		},
		PackExport: func(ctx context.Context, projectID, collectionID, outputPath string, includePrivate bool) (any, error) {
			packer, err := pack.NewPackerFromService(vaultSvc)
			if err != nil {
				return nil, err
			}
			if out := strings.TrimSpace(outputPath); out != "" && len(roots) > 0 {
				if phash.IsSensitivePath(out) {
					return nil, domain.NewError(domain.ErrPathDenied, "sensitive path is denied")
				}
				absOut, err := filepath.Abs(out)
				if err != nil {
					return nil, domain.NewError(domain.ErrPathDenied, "output path cannot be resolved")
				}
				realDir, err := filepath.EvalSymlinks(filepath.Dir(absOut))
				if err != nil {
					return nil, domain.NewError(domain.ErrPathDenied, "output parent directory is not accessible")
				}
				allowed := false
				for _, root := range roots {
					if rel, err := filepath.Rel(root, realDir); err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
						allowed = true
						break
					}
				}
				if !allowed {
					return nil, domain.NewError(domain.ErrPathDenied, "output path is outside allowlisted directories")
				}
				return packer.Export(ctx, pack.ExportOptions{ProjectID: projectID, CollectionID: collectionID, OutputPath: filepath.Join(realDir, filepath.Base(absOut)), IncludePrivate: includePrivate})
			}
			var buf bytes.Buffer
			return packer.ExportToWriter(ctx, &buf, pack.ExportOptions{ProjectID: projectID, CollectionID: collectionID, IncludePrivate: includePrivate})
		},
	})
}

func (s *Server) mcpActivity(ctx context.Context, name, status string, elapsed time.Duration) {
	s.recordTelemetry(ctx, "mcp_call", name, status, elapsed)
}

func (s *Server) newMCPServer(allowWrite bool) (*mcpserver.Server, error) {
	if s.vaultSvc == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "vault unavailable")
	}
	return NewMCPServerForServices(s.vaultSvc, s.index, s.capture, s.skills, allowWrite, nil, s.mcpActivity)
}

func (s *Server) handleMCP(w http.ResponseWriter, r *http.Request) {
	b, err := readAllBody(r)
	if err != nil {
		WriteError(w, err)
		return
	}
	authorized := !s.requireAuth || (s.auth != nil && s.auth.AuthenticateRequest(r))
	if !authorized && !mcpserver.ReadOnlyRPC(b) {
		if name := mcpserver.CallName(b); name != "" {
			s.mcpActivity(r.Context(), name, "error", 0)
		}
		writeErrorCode(w, domain.ErrForbiddenOrigin, "authentication required for mutating MCP request", nil)
		return
	}
	srv, err := s.newMCPServer(authorized)
	if err != nil {
		WriteError(w, err)
		return
	}
	data, ok := srv.HandleJSONRPC(r.Context(), b)
	if !ok {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(data)
}

func (s *Server) handleMCPStatus(w http.ResponseWriter, r *http.Request) {
	srv, err := s.newMCPServer(false)
	if err != nil {
		WriteError(w, err)
		return
	}
	schemas := mcpserver.ListToolSchemas(false)
	tools := make([]apitypes.MCPToolDetailDTO, len(schemas))
	for i, sc := range schemas {
		tools[i] = apitypes.MCPToolDetailDTO{Name: sc.Name, Description: sc.Description, ReadOnly: sc.ReadOnly, InputSchema: sc.InputSchema}
	}
	endpoint := "http://" + r.Host + "/api/v1/mcp"
	snippets := map[string]string{}
	for _, clientName := range []string{"claude", "cursor", "codex", "agy", "http"} {
		if sn, err := mcpserver.ClientSnippet(clientName, endpoint, clientName == "http", false); err == nil {
			snippets[clientName] = sn
		}
	}
	recent := []apitypes.TelemetryEventDTO{}
	if st, err := s.metadataStore(); err == nil {
		if evs, err := st.RecentTelemetry(r.Context(), "mcp_call", 15); err == nil {
			for _, ev := range evs {
				recent = append(recent, apitypes.TelemetryEventDTO{ID: ev.ID, Kind: ev.Kind, Name: ev.Name, Status: ev.Status, DurationMS: ev.DurationMS, CreatedAt: ev.CreatedAt})
			}
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.MCPStatusResponse{
		ProtocolVersion: mcpserver.DefaultProtocolVersion, HTTPEndpoint: "/api/v1/mcp",
		ToolCount: len(tools), ResourcesCount: len(srv.ListResources(r.Context())),
		PromptsCount: len(srv.ListPrompts(r.Context())), Tools: tools, ClientSnippets: snippets, RecentCalls: recent,
	})
}
