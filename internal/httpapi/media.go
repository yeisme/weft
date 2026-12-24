package httpapi

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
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
	DefaultMediaCapTTL        = 10 * time.Minute
	DefaultMediaAllowedOrigin = "mygo://localhost"
)

type MediaServerOptions struct {
	AllowedOrigin       string
	ExtraAllowedOrigins []string
	TTL                 time.Duration
	Secret              []byte
	Clock               func() time.Time
}

type MediaCapability struct {
	Cap       string    `json:"cap"`
	URL       string    `json:"url"`
	AssetID   string    `json:"asset_id"`
	Variant   string    `json:"variant"`
	ExpiresAt time.Time `json:"expires_at"`
}

type MediaServer struct {
	vault          kernel.VaultStore
	defaultOrigin  string
	allowedOrigins map[string]struct{}
	ttl            time.Duration
	secret         []byte
	clock          func() time.Time
	mu             sync.RWMutex
	listener       net.Listener
	server         *http.Server
	addr           string
}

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
	allowed := map[string]struct{}{normDefault: {}}
	for _, extra := range opts.ExtraAllowedOrigins {
		if extra = strings.TrimSpace(extra); extra == "" {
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
	var secret []byte
	if len(opts.Secret) > 0 {
		secret = append([]byte(nil), opts.Secret...)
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
	return &MediaServer{vault: vault, defaultOrigin: normDefault, allowedOrigins: allowed, ttl: ttl, secret: secret, clock: clock}, nil
}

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
	srv := &http.Server{Handler: m, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}
	m.listener, m.server, m.addr = ln, srv, ln.Addr().String()
	go func() { _ = srv.Serve(ln) }()
	return nil
}

func (m *MediaServer) Addr() string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.addr
}

func (m *MediaServer) BaseURL() string {
	if addr := m.Addr(); addr != "" {
		return "http://" + addr
	}
	return ""
}

func (m *MediaServer) detach() (*http.Server, net.Listener) {
	m.mu.Lock()
	srv, ln := m.server, m.listener
	m.server, m.listener, m.addr = nil, nil, ""
	m.mu.Unlock()
	return srv, ln
}

func (m *MediaServer) Shutdown(ctx context.Context) error {
	srv, ln := m.detach()
	if srv != nil {
		return srv.Shutdown(ctx)
	}
	if ln != nil {
		return ln.Close()
	}
	return nil
}

func (m *MediaServer) Close() error {
	srv, ln := m.detach()
	if srv != nil {
		return srv.Close()
	}
	if ln != nil {
		return ln.Close()
	}
	return nil
}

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
	expiresAt := m.clock().UTC().Add(m.ttl).Truncate(time.Second)
	payload := fmt.Sprintf("%s|%s|%d|%s", assetID, normVariant, expiresAt.Unix(), hex.EncodeToString(nonceRaw[:]))
	payloadB64 := base64.RawURLEncoding.EncodeToString([]byte(payload))
	capToken := payloadB64 + "." + base64.RawURLEncoding.EncodeToString(m.sign(payloadB64))
	capURL := "/m/" + capToken
	if base := m.BaseURL(); base != "" {
		capURL = base + capURL
	}
	return MediaCapability{Cap: capToken, URL: capURL, AssetID: assetID, Variant: normVariant, ExpiresAt: expiresAt}, nil
}

func (m *MediaServer) VerifyCapability(capToken string) (MediaCapability, error) {
	forb := func(msg string) (MediaCapability, error) {
		return MediaCapability{}, domain.NewError(domain.ErrForbiddenOrigin, msg)
	}
	capToken = strings.TrimSpace(capToken)
	payloadB64, sigB64, ok := strings.Cut(capToken, ".")
	if !ok || payloadB64 == "" || sigB64 == "" || strings.ContainsRune(sigB64, '.') {
		return forb("invalid media capability token")
	}
	gotSig, err := base64.RawURLEncoding.DecodeString(sigB64)
	if err != nil {
		return forb("invalid media capability signature")
	}
	if !hmac.Equal(gotSig, m.sign(payloadB64)) {
		return forb("media capability signature mismatch")
	}
	rawPayload, err := base64.RawURLEncoding.DecodeString(payloadB64)
	if err != nil {
		return forb("invalid media capability payload")
	}
	parts := strings.Split(string(rawPayload), "|")
	if len(parts) != 4 || parts[0] == "" || parts[3] == "" {
		return forb("malformed media capability payload")
	}
	normVariant, err := normalizeMediaVariant(parts[1])
	if err != nil {
		return forb("unsupported variant in media capability")
	}
	expUnix, err := strconv.ParseInt(parts[2], 10, 64)
	if err != nil {
		return forb("invalid expiry in media capability")
	}
	expTime := time.Unix(expUnix, 0).UTC()
	if m.clock().UTC().After(expTime) {
		return forb("media capability expired")
	}
	return MediaCapability{Cap: capToken, AssetID: parts[0], Variant: normVariant, ExpiresAt: expTime}, nil
}

func (m *MediaServer) sign(payloadB64 string) []byte {
	mac := hmac.New(sha256.New, m.secret)
	_, _ = mac.Write([]byte(payloadB64))
	return mac.Sum(nil)
}

func (m *MediaServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !isStrictLoopbackIPv4Host(r.Host) {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "disallowed Host header on media server", nil)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Add("Vary", "Origin")
	if rawOrigin := strings.TrimSpace(r.Header.Get("Origin")); rawOrigin != "" {
		norm, ok := normalizeOrigin(rawOrigin)
		m.mu.RLock()
		_, allowed := m.allowedOrigins[norm]
		m.mu.RUnlock()
		if !ok || !allowed {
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
	capToken := strings.TrimPrefix(r.URL.Path, "/m/")
	if hasPathTraversal(r) || !strings.HasPrefix(r.URL.Path, "/m/") || capToken == "" || strings.ContainsRune(capToken, '/') {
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
	var formatID, name string
	if asset, aErr := m.vault.GetAsset(r.Context(), capInfo.AssetID); aErr == nil {
		if asset.Blob != nil {
			formatID, name = asset.Blob.Format, asset.OriginalName
		}
		if asset.Blob != nil && !asset.Blob.CreatedAt.IsZero() {
			modTime = asset.Blob.CreatedAt
		} else {
			modTime = asset.CreatedAt
		}
		if asset.BlobSHA256 != "" {
			w.Header().Set("ETag", fmt.Sprintf(`"sha256:%s:%s"`, asset.BlobSHA256, capInfo.Variant))
		}
	}
	if mimeType == "video/quicktime" {
		mimeType = "video/mp4"
	}
	if mimeType != "" {
		w.Header().Set("Content-Type", mimeType)
	}
	// Capability URLs are short-lived and bearer-like, so they must never be
	// stored by intermediaries; the ETag still lets the WebView revalidate an
	// in-flight media element with If-None-Match and get a cheap 304.
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Accept-Ranges", "bytes")
	setMediaSecurity(w, mimeType)
	contentDisposition(w, r, capInfo.Variant, formatID, name, mimeType)
	http.ServeContent(w, r, "", modTime, rsc)
}

func isStrictLoopbackIPv4Host(rawHost string) bool {
	host := strings.TrimSpace(rawHost)
	if host == "" || strings.ContainsAny(host, " \t\r\n/@\\") {
		return false
	}
	if strings.Contains(host, ":") {
		h, p, err := net.SplitHostPort(host)
		return err == nil && isValidPort(p) && h == "127.0.0.1"
	}
	return host == "127.0.0.1"
}

func normalizeMediaVariant(variant string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(variant)) {
	case "", "original":
		return "original", nil
	case "thumb256", "preview1024", "display", "sheet", "text", "turntable", "strip":
		return strings.ToLower(strings.TrimSpace(variant)), nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, "unknown content variant")
	}
}
