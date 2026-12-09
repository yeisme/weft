// Package httpapi implements the hardened /api/v1 REST, Streamable MCP HTTP,
// and SSE transport for the Weft Creator Workbench.
package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/acp/remote"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/deploy"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/engine"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/license"
	"github.com/yeisme/weft/internal/research"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	DefaultMaxBodyBytes   int64 = 4 << 20
	MaxUploadBodyBytes    int64 = 516 << 20
	DefaultSSEHeartbeat         = 15 * time.Second
	SessionCookieName           = "weft_session"
	TokenHeaderName             = "X-Weft-Token"
	IdempotencyHeaderName       = "Idempotency-Key"
)

// Options configures HTTP security policies, auth, SSE, RAM index, capture, and skills.
type Options struct {
	DataDir              string
	AllowedOrigins       []string
	RequireToken         bool
	APIToken             string
	Auth                 *AuthManager
	MaxBodyBytes         int64
	SSEHeartbeatInterval time.Duration
	EventHub             kernel.EventHub
	UIHandler            http.Handler
	VaultService         *ingest.Service
	Index                *index.Engine
	Capture              *capture.Service
	Skills               *skills.Engine
	ACP                  *acp.Manager
	RemoteACP            *remote.Hub
	Research             *research.Runner
	Translate            *translate.Service
	Engine               *engine.Engine
	Deploy               *deploy.Engine
	Credentials          *agent.Credentials
	AgentHTTPClient      *http.Client
	MediaServer          *MediaServer
	Drain                func(ctx context.Context) (apitypes.DrainResponse, error)
	VaultGC              func(ctx context.Context, retention time.Duration) ([]string, error)
	OnSSEStream          func() func()
	OnTelemetry          func(context.Context, domain.TelemetryEvent)
	License              *license.Manager
}

// NewHTTPServer constructs an *http.Server with hardened timeouts (leaving
// WriteTimeout unset so long-lived SSE streams are not terminated).
func NewHTTPServer(addr string, handler http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
}
