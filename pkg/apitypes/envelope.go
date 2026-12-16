// Package apitypes defines the stable, path-free /api/v1 HTTP and SSE DTOs
// shared across the Weft daemon, typed clients, MyGo desktop host, and Studio.
package apitypes

import "time"

// APIVersion is the current major /api/v1 protocol version.
const APIVersion = 1

// StudioV2Accept is the negotiated response media type used by the Studio UI.
const StudioV2Accept = "application/vnd.weft.studio.v2+json"

// ReleaseVersion identifies builds made without a packaging version override.
const ReleaseVersion = "0.1.0"

// ErrorDetail is the canonical error body inside ErrorEnvelope.
type ErrorDetail struct {
	Code      string         `json:"code"`
	Message   string         `json:"message"`
	Details   map[string]any `json:"details,omitempty"`
	Retryable bool           `json:"retryable"`
}

// ErrorEnvelope is returned for all non-2xx /api/v1 responses.
type ErrorEnvelope struct {
	Error ErrorDetail `json:"error"`
}

// StudioResponseMeta carries response-level information without changing the
// existing DTOs consumed by older clients.
type StudioResponseMeta struct {
	API       int    `json:"api"`
	RequestID string `json:"request_id,omitempty"`
}

// StudioResponseEnvelope is the negotiated success response for Studio.
type StudioResponseEnvelope struct {
	Data any                `json:"data"`
	Meta StudioResponseMeta `json:"meta"`
}

// StudioErrorEnvelope is the negotiated error response for Studio.
type StudioErrorEnvelope struct {
	Error ErrorDetail        `json:"error"`
	Meta  StudioResponseMeta `json:"meta"`
}

// HealthResponse is returned by GET /api/v1/health.
type HealthResponse struct {
	OK            bool      `json:"ok"`
	Version       string    `json:"version"`
	API           int       `json:"api"`
	Role          string    `json:"role"` // "leader" | "client" | "readonly"
	Mode          string    `json:"mode"` // "rw" | "ro"
	ActiveJobs    int       `json:"active_jobs"`
	IndexedAssets int       `json:"indexed_assets"`
	IndexGen      uint64    `json:"index_gen"`
	StartedAt     time.Time `json:"started_at"`
}

// DrainResponse is returned by POST /api/v1/admin/drain.
type DrainResponse struct {
	Draining   bool `json:"draining"`
	ActiveJobs int  `json:"active_jobs"`
}

// AuthStatusResponse is returned by GET /api/v1/auth/status, POST /api/v1/auth/session, and logout.
type AuthStatusResponse struct {
	AuthRequired  bool `json:"auth_required"`
	Authenticated bool `json:"authenticated"`
	ReadonlyMode  bool `json:"readonly_mode"`
}

// AuthSessionRequest exchanges a one-time or API token for a session cookie.
type AuthSessionRequest struct {
	Token string `json:"token"`
}

// FacetBucketDTO holds one value and count for facets/tags.
type FacetBucketDTO struct {
	Value string `json:"value"`
	Count int    `json:"count"`
}

// MCPToolDetailDTO describes one MCP tool in GET /api/v1/mcp/status.
type MCPToolDetailDTO struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	ReadOnly    bool           `json:"read_only"`
	InputSchema map[string]any `json:"input_schema"`
}

// MCPStatusResponse is returned by GET /api/v1/mcp/status.
type MCPStatusResponse struct {
	ProtocolVersion string              `json:"protocol_version"`
	HTTPEndpoint    string              `json:"http_endpoint"`
	ToolCount       int                 `json:"tool_count"`
	ResourcesCount  int                 `json:"resources_count"`
	PromptsCount    int                 `json:"prompts_count"`
	Tools           []MCPToolDetailDTO  `json:"tools"`
	ClientSnippets  map[string]string   `json:"client_snippets"`
	RecentCalls     []TelemetryEventDTO `json:"recent_calls"`
}
