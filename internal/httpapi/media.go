package httpapi

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
)

const (
	// DefaultMediaCapTTL is the default 10-minute lifetime for scoped media capability URLs.
	DefaultMediaCapTTL = 10 * time.Minute
	// DefaultMediaAllowedOrigin is the exact MyGo desktop origin permitted on the media server.
	DefaultMediaAllowedOrigin = "mygo://localhost"
)

// MediaServerOptions configures the loopback-only Scoped HMAC Capability Media Server.
type MediaServerOptions struct {
	// AllowedOrigin is the exact Access-Control-Allow-Origin emitted (NEVER "*").
	// Defaults to "mygo://localhost".
	AllowedOrigin string
	// ExtraAllowedOrigins optionally allows additional exact local origins (never "*").
	ExtraAllowedOrigins []string
	// TTL sets the capability expiry window (defaults to DefaultMediaCapTTL = 10m).
	TTL time.Duration
	// Secret sets the HMAC-SHA256 signing key (random 32 bytes generated if empty).
	Secret []byte
	// Clock optionally overrides time.Now for deterministic expiry tests.
	Clock func() time.Time
}

// MediaCapability represents a short-lived, single-asset, read-only HMAC capability.
type MediaCapability struct {
	Cap       string    `json:"cap"`
	URL       string    `json:"url"`
	AssetID   string    `json:"asset_id"`
	Variant   string    `json:"variant"`
	ExpiresAt time.Time `json:"expires_at"`
}

// MediaServer is the private loopback-only (127.0.0.1:0) media server serving
// GET /m/{cap} for large originals and native HTTP 206 Range streaming without
// routing bulk bytes through WebView custom protocol main-thread hops.
type MediaServer struct {
	vault          kernel.VaultStore
	defaultOrigin  string
	allowedOrigins map[string]struct{}
	ttl            time.Duration
	secret         []byte
	clock          func() time.Time

	mu       sync.RWMutex
	listener net.Listener
	server   *http.Server
	addr     string
}

// NewMediaServer constructs a hardened MediaServer backed by vault.
// It rejects wildcard "*" or non-local AllowedOrigin values immediately.
func NewMediaServer(vault kernel.VaultStore, opts MediaServerOptions) (*MediaServer, error) {
	if vault == nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault store is required for MediaServer")
	}

	rawOrigin := strings.TrimSpace(opts.AllowedOrigin)
	if rawOrigin == "" {
		rawOrigin = DefaultMediaAllowedOrigin
	}
	normDefault, ok := normalizeOrigin(rawOrigin)
	if !ok {
		return nil, domain.NewError(domain.ErrInvalidArgument, "MediaServer AllowedOrigin must be a valid local origin (wildcard '*' is forbidden)")
	}

	allowed := map[string]struct{}{
		normDefault: {},
	}
	for _, extra := range opts.ExtraAllowedOrigins {
		extra = strings.TrimSpace(extra)
		if extra == "" {
			continue
		}
		norm, ok := normalizeOrigin(extra)
		if !ok {
			return nil, domain.NewError(domain.ErrInvalidArgument, "MediaServer ExtraAllowedOrigins contains an invalid or non-local origin")
		}
		allowed[norm] = struct{}{}
	}

	ttl := opts.TTL
	if ttl <= 0 {
		ttl = DefaultMediaCapTTL
	}

	secret := make([]byte, len(opts.Secret))
	if len(opts.Secret) > 0 {
		copy(secret, opts.Secret)
	} else {
		secret = make([]byte, 32)
		if _, err := rand.Read(secret); err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to generate media server HMAC secret", err)
		}
	}

	clock := opts.Clock
	if clock == nil {
		clock = func() time.Time { return time.Now().UTC() }
	}

	return &MediaServer{
		vault:          vault,
		defaultOrigin:  normDefault,
		allowedOrigins: allowed,
		ttl:            ttl,
		secret:         secret,
		clock:          clock,
	}, nil
}

// AddAllowedOrigin dynamically registers an additional exact local origin
// (for example an ephemeral browser origin bound on 127.0.0.1:<port>).
// Wildcards ("*") and non-local origins are rejected.
func (m *MediaServer) AddAllowedOrigin(rawOrigin string) error {
	norm, ok := normalizeOrigin(rawOrigin)
	if !ok {
		return domain.NewError(domain.ErrInvalidArgument, "MediaServer allowed origin must be a valid local origin")
	}
	m.mu.Lock()
	m.allowedOrigins[norm] = struct{}{}
	m.mu.Unlock()
	return nil
}

// Start binds strictly to loopback 127.0.0.1:0 and begins serving GET /m/{cap}.
func (m *MediaServer) Start() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.listener != nil {
		return nil
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to listen on loopback media server", err)
	}

	srv := &http.Server{
		Handler:           m,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	m.listener = ln
	m.server = srv
	m.addr = ln.Addr().String()

	go func() {
		_ = srv.Serve(ln)
	}()
	return nil
}

// Addr returns the bound 127.0.0.1:<port> address, or empty if not started.
func (m *MediaServer) Addr() string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.addr
}

// BaseURL returns "http://127.0.0.1:<port>" once started, or empty otherwise.
func (m *MediaServer) BaseURL() string {
	addr := m.Addr()
	if addr == "" {
		return ""
	}
	return "http://" + addr
}

// Shutdown gracefully stops the loopback media HTTP server.
func (m *MediaServer) Shutdown(ctx context.Context) error {
	m.mu.Lock()
	srv := m.server
	ln := m.listener
	m.server = nil
	m.listener = nil
	m.addr = ""
	m.mu.Unlock()

	if srv != nil {
		return srv.Shutdown(ctx)
	}
	if ln != nil {
		return ln.Close()
	}
	return nil
}

// Close immediately closes the loopback media HTTP server and active listeners.
func (m *MediaServer) Close() error {
	m.mu.Lock()
	srv := m.server
	ln := m.listener
	m.server = nil
	m.listener = nil
	m.addr = ""
	m.mu.Unlock()

	if srv != nil {
		return srv.Close()
	}
	if ln != nil {
		return ln.Close()
	}
	return nil
}

// IssueCapability mints a short-lived scoped HMAC-SHA256 capability token and URL:
// cap = b64url(asset_id|variant|exp|nonce).b64url(HMAC-SHA256).
func (m *MediaServer) IssueCapability(assetID, variant string) (MediaCapability, error) {
	assetID = strings.TrimSpace(assetID)
	if assetID == "" || strings.ContainsAny(assetID, "|/\\ \t\r\n") {
		return MediaCapability{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset_id for media capability")
	}
	normVariant, err := normalizeMediaVariant(variant)
	if err != nil {
		return MediaCapability{}, err
	}

	var nonceRaw [16]byte
	if _, err := rand.Read(nonceRaw[:]); err != nil {
		return MediaCapability{}, domain.WrapError(domain.ErrInternal, "failed to generate capability nonce", err)
	}
	nonce := hex.EncodeToString(nonceRaw[:])

	expiresAt := m.clock().UTC().Add(m.ttl).Truncate(time.Second)
	payload := fmt.Sprintf("%s|%s|%d|%s", assetID, normVariant, expiresAt.Unix(), nonce)
	payloadB64 := base64.RawURLEncoding.EncodeToString([]byte(payload))
	sigB64 := base64.RawURLEncoding.EncodeToString(m.sign(payloadB64))
	capToken := payloadB64 + "." + sigB64

	capURL := "/m/" + capToken
	if base := m.BaseURL(); base != "" {
		capURL = base + capURL
	}

	return MediaCapability{
		Cap:       capToken,
		URL:       capURL,
		AssetID:   assetID,
		Variant:   normVariant,
		ExpiresAt: expiresAt,
	}, nil
}

// VerifyCapability verifies the HMAC-SHA256 signature, format, and expiry of capToken.
func (m *MediaServer) VerifyCapability(capToken string) (MediaCapability, error) {
	capToken = strings.TrimSpace(capToken)
	payloadB64, sigB64, ok := strings.Cut(capToken, ".")
	if !ok || payloadB64 == "" || sigB64 == "" || strings.ContainsRune(sigB64, '.') {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, "invalid media capability token")
	}

	gotSig, err := base64.RawURLEncoding.DecodeString(sigB64)
	if err != nil {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, "invalid media capability signature")
	}
	wantSig := m.sign(payloadB64)
	if !hmac.Equal(gotSig, wantSig) {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, "media capability signature mismatch")
	}

	rawPayload, err := base64.RawURLEncoding.DecodeString(payloadB64)
	if err != nil {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, "invalid media capability payload")
	}
	parts := strings.Split(string(rawPayload), "|")
	if len(parts) != 4 {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, "malformed media capability payload")
	}

	assetID, rawVariant, expStr, nonce := parts[0], parts[1], parts[2], parts[3]
	if assetID == "" || nonce == "" {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, "incomplete media capability payload")
	}
	normVariant, err := normalizeMediaVariant(rawVariant)
	if err != nil {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, "unsupported variant in media capability")
	}
	expUnix, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, "invalid expiry in media capability")
	}
	expTime := time.Unix(expUnix, 0).UTC()
	if m.clock().UTC().After(expTime) {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, "media capability expired")
	}

	return MediaCapability{
		Cap:       capToken,
		AssetID:   assetID,
		Variant:   normVariant,
		ExpiresAt: expTime,
	}, nil
}

func (m *MediaServer) sign(payloadB64 string) []byte {
	mac := hmac.New(sha256.New, m.secret)
	_, _ = mac.Write([]byte(payloadB64))
	return mac.Sum(nil)
}

// ServeHTTP handles GET/HEAD/OPTIONS /m/{cap} with strict 127.0.0.1 Host
// allowlist, exact Access-Control-Allow-Origin (never "*"), Cache-Control:
// no-store, X-Content-Type-Options: nosniff, and native http.ServeContent 206 Range.
func (m *MediaServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// 1. Strict 127.0.0.1 Host allowlist (blocks DNS rebinding).
	if !isStrictLoopbackIPv4Host(r.Host) {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "disallowed Host header on media server", nil)
		return
	}

	// 2. Exact Access-Control-Allow-Origin (NEVER "*").
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Add("Vary", "Origin")

	rawOrigin := strings.TrimSpace(r.Header.Get("Origin"))
	if rawOrigin != "" {
		norm, ok := normalizeOrigin(rawOrigin)
		if !ok {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "cross-origin media request forbidden", nil)
			return
		}
		m.mu.RLock()
		_, allowed := m.allowedOrigins[norm]
		m.mu.RUnlock()
		if !allowed {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "cross-origin media request forbidden", nil)
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", rawOrigin)
	} else {
		w.Header().Set("Access-Control-Allow-Origin", m.defaultOrigin)
	}

	if r.Method == http.MethodOptions {
		w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Range, If-None-Match")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD, OPTIONS")
		writeErrorCode(w, domain.ErrInvalidArgument, "method not allowed on media server", nil)
		return
	}

	if hasPathTraversal(r) || !strings.HasPrefix(r.URL.Path, "/m/") {
		writeErrorCode(w, domain.ErrNotFound, "media resource not found", nil)
		return
	}
	capToken := strings.TrimPrefix(r.URL.Path, "/m/")
	if capToken == "" || strings.ContainsRune(capToken, '/') {
		writeErrorCode(w, domain.ErrNotFound, "media resource not found", nil)
		return
	}

	capInfo, err := m.VerifyCapability(capToken)
	if err != nil {
		WriteError(w, err)
		return
	}

	rsc, mimeType, _, err := m.vault.OpenAssetContent(r.Context(), capInfo.AssetID, capInfo.Variant)
	if err != nil {
		WriteError(w, err)
		return
	}
	defer rsc.Close()

	var modTime time.Time
	if asset, aErr := m.vault.GetAsset(r.Context(), capInfo.AssetID); aErr == nil {
		if asset.Blob != nil && !asset.Blob.CreatedAt.IsZero() {
			modTime = asset.Blob.CreatedAt
		} else {
			modTime = asset.CreatedAt
		}
		if asset.BlobSHA256 != "" {
			w.Header().Set("ETag", fmt.Sprintf(`"sha256:%s:%s"`, asset.BlobSHA256, capInfo.Variant))
		}
	}
	if mimeType != "" {
		w.Header().Set("Content-Type", mimeType)
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	setMediaSecurity(w, mimeType)
	http.ServeContent(w, r, "", modTime, rsc)
}

func isStrictLoopbackIPv4Host(rawHost string) bool {
	host := strings.TrimSpace(rawHost)
	if host == "" || strings.ContainsAny(host, " \t\r\n/@\\") {
		return false
	}
	if strings.Contains(host, ":") {
		h, p, err := net.SplitHostPort(host)
		if err != nil || !isValidPort(p) {
			return false
		}
		return h == "127.0.0.1"
	}
	return host == "127.0.0.1"
}

func normalizeMediaVariant(variant string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(variant)) {
	case "", "original":
		return "original", nil
	case "thumb256":
		return "thumb256", nil
	case "preview1024":
		return "preview1024", nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, "variant must be one of original, thumb256, preview1024")
	}
}

// Helper for verifying errors.Is in tests if needed.
var _ = errors.Is
