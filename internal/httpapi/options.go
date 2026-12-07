// Package httpapi implements the hardened /api/v1 REST and SSE HTTP transport
// for Weft, programmed strictly against kernel.Service and kernel.EventHub.
package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	// DefaultMaxBodyBytes caps mutating JSON/text request bodies at 4 MiB (S6).
	DefaultMaxBodyBytes int64 = 4 << 20
	// DefaultSSEHeartbeat is the keepalive comment interval for GET /api/v1/events.
	DefaultSSEHeartbeat = 15 * time.Second
	// SessionCookieName is the HttpOnly SameSite=Strict browser session cookie.
	SessionCookieName = "weft_session"
	// TokenHeaderName carries the local API token for non-browser clients.
	TokenHeaderName = "X-Weft-Token"
	// IdempotencyHeaderName deduplicates retried solution creation requests.
	IdempotencyHeaderName = "Idempotency-Key"
)

// DependencyStatus reports sanitized local toolchain availability without
// exposing any host binary or filesystem paths (S8).
type DependencyStatus struct {
	Name    string `json:"name"`
	Found   bool   `json:"found"`
	Version string `json:"version,omitempty"`
	Source  string `json:"source,omitempty"` // "bundled" | "env" | "path" | "missing"
	Detail  string `json:"detail,omitempty"`
}

// DependenciesResponse is returned by GET /api/v1/dependencies.
type DependenciesResponse struct {
	Items []DependencyStatus `json:"items"`
}

// RepoDeleter is an optional capability interface implemented by services that
// support removing a registered repository.
type RepoDeleter interface {
	DeleteRepo(ctx context.Context, repoID string) error
}

// SolutionDeleter is an optional capability interface implemented by services
// that support trashing a solution with optimistic-locking verification.
type SolutionDeleter interface {
	DeleteSolution(ctx context.Context, key domain.SolutionKey, expectedRev string) error
}

// AdminDrainer is an optional capability interface implemented by daemon
// services supporting graceful version-skew drain.
type AdminDrainer interface {
	Drain(ctx context.Context) (apitypes.DrainResponse, error)
}

// TrustedRepoRegistrar is an optional capability interface implemented by
// services supporting trusted native local directory registration over an
// authenticated UDS or token-bearing admin call.
type TrustedRepoRegistrar interface {
	RegisterTrustedLocalRepo(ctx context.Context, absRoot string, in kernel.RegisterRepoInput) (domain.RepoSummary, error)
}

// Options configures HTTP security policies, auth, SSE, and optional handlers.
type Options struct {
	OnTelemetry     func(context.Context, domain.TelemetryEvent)
	AgentHTTPClient *http.Client
	DigestResolver  evidence.DigestResolver
	DataDir         string
	// AllowedOrigins lists extra trusted origins beyond the server's own local
	// origin (for example --dev-origin http://127.0.0.1:5178 or mygo://localhost).
	// Wildcards such as "*" are rejected and never emitted.
	AllowedOrigins []string

	// RequireToken enables authentication for mutating /api/v1/* requests
	// (valid session cookie from /auth/login or X-Weft-Token header).
	RequireToken bool

	// APIToken configures a static token accepted via X-Weft-Token when Auth is nil.
	APIToken string

	// Auth provides explicit one-time login token and session cookie management.
	// If non-nil, token auth is automatically enabled.
	Auth *AuthManager

	// MaxBodyBytes overrides DefaultMaxBodyBytes (4 MiB) when > 0.
	MaxBodyBytes int64

	// SSEHeartbeatInterval overrides DefaultSSEHeartbeat (15s) when > 0.
	SSEHeartbeatInterval time.Duration

	// EventHub optionally overrides svc.Events() for SSE streaming.
	EventHub kernel.EventHub

	// UIHandler serves non-/api and non-/auth routes (e.g. internal/webui).
	UIHandler http.Handler

	// DependencyChecker overrides the default sanitized dependency probe.
	DependencyChecker func(ctx context.Context) []DependencyStatus

	// Optional hooks for capabilities not directly on kernel.Service.
	DeleteRepo          func(ctx context.Context, repoID string) error
	DeleteSolution      func(ctx context.Context, key domain.SolutionKey, expectedRev string) error
	Drain               func(ctx context.Context) (apitypes.DrainResponse, error)
	RegisterTrustedRepo func(ctx context.Context, absRoot string, in kernel.RegisterRepoInput) (domain.RepoSummary, error)
	VaultGC             func(ctx context.Context, retention time.Duration) ([]string, error)
	OnSSEStream         func() func()

	// MediaServer optionally enables POST /api/v1/vault/media-cap capability minting.
	MediaServer *MediaServer
}

// NewHTTPServer constructs an *http.Server with hardened timeouts (S7).
// WriteTimeout is intentionally left unset so long-lived SSE streams are not
// prematurely terminated.
func NewHTTPServer(addr string, handler http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
}
