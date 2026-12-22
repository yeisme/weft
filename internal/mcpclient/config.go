package mcpclient

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
)

const (
	TransportStdio = "stdio"
	TransportHTTP  = "http"
)

var validIDRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,47}$`)

// ServerConfig persists an external MCP server definition in ${WEFT_DATA}/mcp_clients.json.
// Secrets are never written plaintext here; they live in agent.Credentials keyed by CredentialRef.
type ServerConfig struct {
	ID            string            `json:"id"`
	Name          string            `json:"name"`
	Description   string            `json:"description,omitempty"`
	Transport     string            `json:"transport"` // "stdio" | "http"
	Command       string            `json:"command,omitempty"`
	Args          []string          `json:"args,omitempty"`
	EnvAllowlist  []string          `json:"env_allowlist,omitempty"`
	URL           string            `json:"url,omitempty"`
	Headers       map[string]string `json:"headers,omitempty"`
	CredentialRef string            `json:"credential_ref,omitempty"`
	HasSecret     bool              `json:"has_secret"`
	Enabled       bool              `json:"enabled"`
	PresetID      string            `json:"preset_id,omitempty"`
	UpdatedAt     string            `json:"updated_at,omitempty"`
}

// UpsertRequest carries configuration + optional bearer secret for creating/updating a client.
type UpsertRequest struct {
	ID           string            `json:"id"`
	Name         string            `json:"name"`
	Description  string            `json:"description,omitempty"`
	Transport    string            `json:"transport"`
	Command      string            `json:"command,omitempty"`
	Args         []string          `json:"args,omitempty"`
	EnvAllowlist []string          `json:"env_allowlist,omitempty"`
	URL          string            `json:"url,omitempty"`
	Headers      map[string]string `json:"headers,omitempty"`
	BearerToken  string            `json:"bearer_token,omitempty"`
	Enabled      *bool             `json:"enabled,omitempty"`
	PresetID     string            `json:"preset_id,omitempty"`
}

// Preset is a curated 1-click template for popular creator & engineering MCP servers.
type Preset struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Category     string   `json:"category"`
	Description  string   `json:"description"`
	Transport    string   `json:"transport"`
	Command      string   `json:"command,omitempty"`
	Args         []string `json:"args,omitempty"`
	URL          string   `json:"url,omitempty"`
	EnvAllowlist []string `json:"env_allowlist,omitempty"`
	DocsURL      string   `json:"docs_url,omitempty"`
}

// BuiltinPresets returns the 14 curated external MCP server templates.
func BuiltinPresets() []Preset {
	return []Preset{
		{
			ID:           "figma",
			Name:         "Figma Dev Mode MCP",
			Category:     "design",
			Description:  "Read Figma frames, variables, and design tokens directly from the local Figma desktop MCP server.",
			Transport:    TransportHTTP,
			URL:          "http://127.0.0.1:3845/mcp",
			EnvAllowlist: []string{"FIGMA_ACCESS_TOKEN"},
			DocsURL:      "https://help.figma.com/hc/en-us/articles/32132100833559",
		},
		{
			ID:           "stitch",
			Name:         "Google Stitch MCP",
			Category:     "design",
			Description:  "Generate and edit UI screens & design systems with Google Stitch.",
			Transport:    TransportHTTP,
			URL:          "https://stitch.googleapis.com/mcp",
			EnvAllowlist: []string{"STITCH_API_KEY"},
			DocsURL:      "https://stitch.withgoogle.com",
		},
		{
			ID:           "firecrawl",
			Name:         "Firecrawl Web MCP",
			Category:     "research",
			Description:  "Scrape, crawl, and extract clean Markdown from live web pages.",
			Transport:    TransportStdio,
			Command:      "npx",
			Args:         []string{"-y", "firecrawl-mcp"},
			EnvAllowlist: []string{"FIRECRAWL_API_KEY"},
			DocsURL:      "https://docs.firecrawl.dev/mcp",
		},
		{
			ID:           "github",
			Name:         "GitHub MCP",
			Category:     "engineering",
			Description:  "Inspect repositories, issues, pull requests, and release artifacts.",
			Transport:    TransportStdio,
			Command:      "npx",
			Args:         []string{"-y", "@modelcontextprotocol/server-github"},
			EnvAllowlist: []string{"GITHUB_PERSONAL_ACCESS_TOKEN"},
			DocsURL:      "https://github.com/modelcontextprotocol/servers",
		},
		{
			ID:           "eikona",
			Name:         "Eikona Visual MCP",
			Category:     "media",
			Description:  "Generate and manage project visual assets via Eikona CLI MCP.",
			Transport:    TransportStdio,
			Command:      "eikona",
			Args:         []string{"mcp"},
			EnvAllowlist: []string{"EIKONA_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"},
		},
		{
			ID:           "sonora",
			Name:         "Sonora Audio MCP",
			Category:     "media",
			Description:  "Voice synthesis and audio asset production via Sonora CLI MCP.",
			Transport:    TransportStdio,
			Command:      "sonora",
			Args:         []string{"mcp"},
			EnvAllowlist: []string{"SONORA_API_KEY"},
		},
		{
			ID:           "astralis",
			Name:         "Astralis Media Connector MCP",
			Category:     "distribution",
			Description:  "Query multi-platform trending boards, package visual covers, and distribute across 7-platform matrices over loopback or Tailnet.",
			Transport:    TransportHTTP,
			URL:          "http://127.0.0.1:4290/mcp",
			EnvAllowlist: []string{"ASTRALIS_MCP_TOKEN"},
		},
		{
			ID:           "muweave",
			Name:         "MuWeave Studio MCP",
			Category:     "media",
			Description:  "Connect to MuWeave local episodic drama, storyboard, and media pipeline workers.",
			Transport:    TransportHTTP,
			URL:          "http://127.0.0.1:19800/mcp",
			EnvAllowlist: []string{"MUWEAVE_MCP_TOKEN"},
		},
		{
			ID:           "layerlab",
			Name:         "LayerLab Canvas MCP",
			Category:     "design",
			Description:  "Hand off heavy pixel and vector layer compositions to LayerLab over loopback or Tailnet.",
			Transport:    TransportHTTP,
			URL:          "http://127.0.0.1:18473/mcp",
			EnvAllowlist: []string{"LAYERLAB_MCP_TOKEN"},
		},
		{
			ID:           "drivebridge",
			Name:         "DriveBridge Storage MCP",
			Category:     "storage",
			Description:  "Sync and archive project assets with external cloud drives via DriveBridge stdio MCP.",
			Transport:    TransportStdio,
			Command:      "drivebridge",
			Args:         []string{"mcp"},
			EnvAllowlist: []string{"DRIVEBRIDGE_TOKEN"},
		},
		{
			ID:           "lares",
			Name:         "Lares Orchestration MCP",
			Category:     "orchestration",
			Description:  "Coordinate routines, approval boards, and cross-app workflows via Lares MCP.",
			Transport:    TransportHTTP,
			URL:          "http://127.0.0.1:17900/mcp",
			EnvAllowlist: []string{"LARES_MCP_TOKEN"},
		},
		{
			ID:           "notion",
			Name:         "Notion Knowledge MCP",
			Category:     "knowledge",
			Description:  "Read and sync pages, databases, and specs from Notion workspaces.",
			Transport:    TransportStdio,
			Command:      "npx",
			Args:         []string{"-y", "@notionhq/notion-mcp-server"},
			EnvAllowlist: []string{"NOTION_API_KEY", "OPENAPI_MCP_HEADERS"},
			DocsURL:      "https://developers.notion.com/docs/mcp",
		},
		{
			ID:           "lark-feishu",
			Name:         "Lark / Feishu Collaboration MCP",
			Category:     "collaboration",
			Description:  "Access Feishu docs, tasks, approvals, and IM surfaces via lark-cli MCP.",
			Transport:    TransportStdio,
			Command:      "lark-cli",
			Args:         []string{"mcp"},
			EnvAllowlist: []string{"LARK_APP_ID", "LARK_APP_SECRET"},
		},
		{
			ID:           "linear",
			Name:         "Linear Engineering MCP",
			Category:     "engineering",
			Description:  "Query and update Linear issues, projects, and cycles via Streamable HTTP MCP.",
			Transport:    TransportHTTP,
			URL:          "https://mcp.linear.app/mcp",
			EnvAllowlist: []string{"LINEAR_API_KEY"},
			DocsURL:      "https://linear.app/docs/mcp",
		},
	}
}

// ValidateHTTPEndpoint validates a Streamable HTTP MCP endpoint URL.
// Both loopback (e.g. http://127.0.0.1:4290/mcp) and Tailnet/remote http(s) endpoints
// (e.g. https://host.tailnet.example/mcp or http://100.x.y.z:4290/mcp) are accepted,
// while non-http(s) schemes, empty hosts, control characters, and embedded URL credentials are rejected.
func ValidateHTTPEndpoint(raw string) error {
	endpoint := strings.TrimSpace(raw)
	if endpoint == "" || strings.ContainsAny(endpoint, "\r\n\t\x00") {
		return domain.NewError(domain.ErrInvalidArgument, "http transport requires a valid http/https URL")
	}
	for _, r := range endpoint {
		if r < 0x20 || r == 0x7f {
			return domain.NewError(domain.ErrInvalidArgument, "http transport URL must not contain control characters")
		}
	}
	u, err := url.Parse(endpoint)
	if err != nil {
		return domain.NewError(domain.ErrInvalidArgument, "http transport requires a valid http/https URL")
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return domain.NewError(domain.ErrInvalidArgument, "http transport requires an http or https URL scheme")
	}
	if u.User != nil {
		return domain.NewError(domain.ErrInvalidArgument, "http transport URL must not contain embedded credentials; use bearer_token instead")
	}
	if strings.TrimSpace(u.Hostname()) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "http transport requires a non-empty host")
	}
	return nil
}

// Store persists ServerConfig entries in ${WEFT_DATA}/mcp_clients.json.
type Store struct {
	mu    sync.Mutex
	path  string
	creds *agent.Credentials
}

// NewStore creates a local JSON config store under dataDir.
func NewStore(dataDir string) *Store {
	return &Store{
		path:  filepath.Join(dataDir, "mcp_clients.json"),
		creds: agent.NewCredentials(dataDir),
	}
}

func (s *Store) readUnlocked() ([]ServerConfig, error) {
	raw, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var list []ServerConfig
	if err := json.Unmarshal(raw, &list); err != nil {
		return nil, fmt.Errorf("parse mcp_clients.json: %w", err)
	}
	return list, nil
}

func (s *Store) writeUnlocked(list []ServerConfig) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o700); err != nil {
		return err
	}
	sort.Slice(list, func(i, j int) bool { return list[i].ID < list[j].ID })
	raw, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	raw = append(raw, '\n')
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// List returns all configured external MCP servers with secret presence flags populated.
func (s *Store) List() ([]ServerConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.readUnlocked()
	if err != nil {
		return nil, err
	}
	for i := range list {
		if list[i].CredentialRef != "" {
			has, _ := s.creds.HasToken(list[i].CredentialRef)
			list[i].HasSecret = has
		}
	}
	return list, nil
}

// Get returns a single configured external MCP server by ID.
func (s *Store) Get(id string) (ServerConfig, bool, error) {
	list, err := s.List()
	if err != nil {
		return ServerConfig{}, false, err
	}
	for _, cfg := range list {
		if cfg.ID == id {
			return cfg, true, nil
		}
	}
	return ServerConfig{}, false, nil
}

// Upsert validates and persists an external MCP server config and stores any bearer token in Credentials.
func (s *Store) Upsert(req UpsertRequest) (ServerConfig, error) {
	id := strings.ToLower(strings.TrimSpace(req.ID))
	if !validIDRe.MatchString(id) {
		return ServerConfig{}, domain.NewError(domain.ErrInvalidArgument, "server id must match ^[a-z0-9][a-z0-9_-]{0,47}$")
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = id
	}
	transport := strings.ToLower(strings.TrimSpace(req.Transport))
	if transport != TransportStdio && transport != TransportHTTP {
		return ServerConfig{}, domain.NewError(domain.ErrInvalidArgument, "transport must be 'stdio' or 'http'")
	}

	cmd := strings.TrimSpace(req.Command)
	endpoint := strings.TrimSpace(req.URL)
	if transport == TransportStdio {
		if cmd == "" || strings.ContainsAny(cmd, "\r\n\x00;|&`$()") {
			return ServerConfig{}, domain.NewError(domain.ErrInvalidArgument, "stdio transport requires a safe executable command")
		}
	} else {
		if err := ValidateHTTPEndpoint(endpoint); err != nil {
			return ServerConfig{}, err
		}
	}

	allowlist := make([]string, 0, len(req.EnvAllowlist))
	seenEnv := map[string]bool{}
	for _, k := range req.EnvAllowlist {
		k = strings.TrimSpace(k)
		if k == "" || strings.ContainsAny(k, "=\r\n\x00 ") || seenEnv[k] {
			continue
		}
		seenEnv[k] = true
		allowlist = append(allowlist, k)
	}

	headers := map[string]string{}
	for k, v := range req.Headers {
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		if k == "" || strings.ContainsAny(k+v, "\r\n\x00") {
			continue
		}
		// Never store Authorization directly in mcp_clients.json; route via bearer_token.
		if strings.EqualFold(k, "authorization") {
			continue
		}
		headers[k] = v
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.readUnlocked()
	if err != nil {
		return ServerConfig{}, err
	}

	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	credRef := "mcp-client-" + id
	if tok := strings.TrimSpace(req.BearerToken); tok != "" {
		if err := s.creds.SetToken(credRef, tok); err != nil {
			return ServerConfig{}, err
		}
	}
	hasSecret, _ := s.creds.HasToken(credRef)
	if !hasSecret {
		credRef = ""
	}

	entry := ServerConfig{
		ID:            id,
		Name:          name,
		Description:   strings.TrimSpace(req.Description),
		Transport:     transport,
		Command:       cmd,
		Args:          req.Args,
		EnvAllowlist:  allowlist,
		URL:           endpoint,
		Headers:       headers,
		CredentialRef: credRef,
		HasSecret:     hasSecret,
		Enabled:       enabled,
		PresetID:      strings.TrimSpace(req.PresetID),
		UpdatedAt:     time.Now().UTC().Format(time.RFC3339),
	}

	replaced := false
	for i := range list {
		if list[i].ID == id {
			list[i] = entry
			replaced = true
			break
		}
	}
	if !replaced {
		list = append(list, entry)
	}
	if err := s.writeUnlocked(list); err != nil {
		return ServerConfig{}, err
	}
	return entry, nil
}

// Delete removes a server configuration and deletes its stored credential if any.
func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.readUnlocked()
	if err != nil {
		return err
	}
	next := make([]ServerConfig, 0, len(list))
	found := false
	for _, item := range list {
		if item.ID == id {
			found = true
			if item.CredentialRef != "" {
				_ = s.creds.DeleteToken(item.CredentialRef)
			}
			continue
		}
		next = append(next, item)
	}
	if !found {
		return domain.NewError(domain.ErrNotFound, "external MCP client not found")
	}
	return s.writeUnlocked(next)
}

// BearerToken loads the secret token for a server config from Credentials.
func (s *Store) BearerToken(cfg ServerConfig) string {
	if cfg.CredentialRef == "" {
		return ""
	}
	tok, _ := s.creds.GetToken(cfg.CredentialRef)
	return tok
}
