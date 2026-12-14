package httpapi

import (
	"bytes"
	"context"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	replica "github.com/yeisme/weft/internal/sync"
	"github.com/yeisme/weft/internal/vault/cas"
	api "github.com/yeisme/weft/pkg/apitypes"
)

type protocolAuthKey struct{}

func (s *Server) StartDiscovery(ctx context.Context) error {
	if s.replica == nil {
		return nil
	}
	return s.replica.StartLAN(ctx)
}
func (s *Server) Close() {
	if s.acpMgr != nil {
		s.acpMgr.Close()
	}
	if s.replica != nil {
		s.replica.Close()
	}
}
func (s *Server) registerSync() {
	for _, pattern := range []string{"GET /api/v1/runtime/info", "PUT /api/v1/runtime/sync-config", "GET /api/v1/sync/peers", "POST /api/v1/sync/peers", "DELETE /api/v1/sync/peers/{id}", "POST /api/v1/sync/peers/{id}", "POST /api/v1/sync/pairing:create", "POST /api/v1/sync/pairing:claim", "GET /api/v1/sync/pairing:hello", "POST /api/v1/sync/pairing:accept", "POST /api/v1/sync/exchange", "GET /api/v1/sync/blobs/{sha256}", "PUT /api/v1/sync/blobs/{sha256}", "GET /api/v1/sync/conflicts", "POST /api/v1/sync/conflicts/{id}"} {
		s.mux.HandleFunc(pattern, s.handleSync)
	}
}

// Headless deployments trust only their configured authority. The shared
// loopback middleware still handles origin, body limits and token enforcement.
func (s *Server) runtimeSecurity(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requestID := strings.TrimSpace(r.Header.Get("X-Request-ID"))
		if !validRequestID(requestID) {
			requestID = newRequestID()
		}
		w.Header().Set("X-Request-ID", requestID)
		if acceptsStudioV2(r.Header.Get("Accept")) {
			w.Header().Set("X-Weft-Internal-Protocol", "v2")
		}
		path := r.URL.Path
		remote := s.runtime.Mode == "headless"
		if remote && !isAllowedHost(r.Host) {
			u, _ := url.Parse(s.runtime.PublicURL)
			if u == nil || !strings.EqualFold(r.Host, u.Host) && !strings.EqualFold(r.Host, s.runtime.ListenAddr) {
				writeErrorCode(w, domain.ErrForbiddenOrigin, "unrecognized headless host", nil)
				return
			}
			origin := r.Header.Get("Origin")
			if origin != "" && origin != s.runtime.PublicURL {
				writeErrorCode(w, domain.ErrForbiddenOrigin, "unrecognized headless origin", nil)
				return
			}
			r = r.Clone(r.Context())
			r.Host = "localhost"
			if origin != "" {
				if r.Method == http.MethodOptions {
					w.Header().Set("Access-Control-Allow-Origin", origin)
					w.Header().Set("Access-Control-Allow-Credentials", "true")
					w.Header().Set("Access-Control-Expose-Headers", "ETag, X-Request-ID")
					w.Header().Set("Access-Control-Allow-Headers", "Accept, Content-Type, If-Match, Idempotency-Key, X-Request-ID, X-Weft-Token, X-Weft-Share-Passcode, Last-Event-ID")
					w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
					w.WriteHeader(204)
					return
				}
				r.Header.Del("Origin")
			}
		}
		if !isAllowedHost(r.Host) {
			next.ServeHTTP(w, r)
			return
		}
		m15 := strings.HasPrefix(path, "/api/v1/sync/") || strings.HasPrefix(path, "/api/v1/runtime/") || strings.HasPrefix(path, "/api/v1/auth/oauth/") || path == "/api/v1/auth/me" || strings.HasPrefix(path, "/api/v1/auth/users") || strings.HasPrefix(path, "/api/v1/auth/workspaces") || path == "/api/v1/auth/claim-local" || strings.HasPrefix(path, "/api/v1/license")
		callback := strings.HasPrefix(path, "/api/v1/auth/oauth/") && strings.HasSuffix(path, "/callback") && r.Method == "GET"
		if m15 && s.replica == nil {
			writeErrorCode(w, domain.ErrDaemonRequired, "vault service unavailable", nil)
			return
		}
		if m15 && s.vaultSvc.ReadOnly() && (isMutatingMethod(r.Method) || callback) {
			writeErrorCode(w, domain.ErrLocked, "read-only vault", nil)
			return
		}
		if callback && r.Header.Get("Sec-Fetch-Site") == "cross-site" {
			r = r.Clone(r.Context())
			r.Header.Del("Sec-Fetch-Site")
		}
		pairing := path == "/api/v1/sync/pairing:accept" && r.Method == "POST" || path == "/api/v1/sync/pairing:hello" && r.Method == "GET"
		verified := false
		if s.replica != nil && r.Header.Get("X-Weft-Sync-Sig") != "" {
			digest := replica.Digest(nil)
			switch {
			case r.Method == "POST" && path == "/api/v1/sync/exchange":
				data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, s.bodyLimitForRequest(r)))
				if err != nil {
					writeErrorCode(w, domain.ErrPayloadTooLarge, "invalid exchange size", nil)
					return
				}
				r.Body.Close()
				r.Body = io.NopCloser(bytes.NewReader(data))
				digest = replica.Digest(data)
				verified = s.replica.Verify(r, digest)
			case strings.HasPrefix(path, "/api/v1/sync/blobs/") && (r.Method == "PUT" || r.Method == "GET" || r.Method == "HEAD"):
				if r.Method == "PUT" {
					digest = strings.TrimPrefix(path, "/api/v1/sync/blobs/")
				}
				verified = s.replica.Verify(r, digest)
			}
			if !verified {
				writeErrorCode(w, domain.ErrForbiddenOrigin, "invalid peer signature", nil)
				return
			}
		}
		if pairing || verified {
			r = r.WithContext(context.WithValue(r.Context(), protocolAuthKey{}, true))
		}
		public := callback || path == "/api/v1/health" || path == "/api/v1/auth/session" || path == "/api/v1/auth/status" || path == "/api/v1/auth/logout" || path == "/api/v1/license/status" || strings.HasPrefix(path, "/api/v1/public/shares/")
		if (remote || m15) && s.requireAuth && strings.HasPrefix(path, "/api/") && !public && r.Method != http.MethodOptions && !s.auth.AuthenticateRequest(r) {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "authentication required", nil)
			return
		}
		if r.Method == "POST" && strings.HasPrefix(path, "/api/v1/agent/sessions/") && strings.HasSuffix(path, ":prompt") {
			r = r.Clone(r.Context())
			r.URL.Path = strings.Replace(path, "/agent/sessions/", "/acp/sessions/", 1)
			r.URL.RawPath = ""
		}
		next.ServeHTTP(w, r)
	})
}
func (s *Server) handleSync(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	e := s.replica
	switch path := r.URL.Path; path {
	case "/api/v1/runtime/info":
		v, err := e.Info(ctx)
		answer(w, 200, v, err)
	case "/api/v1/runtime/sync-config":
		v, err := e.Info(ctx)
		if err != nil {
			WriteError(w, err)
			return
		}
		if !decodeOrErr(w, r, &v) {
			return
		}
		if err = e.Configure(ctx, v); err == nil {
			v, err = e.Info(ctx)
		}
		answer(w, 200, v, err)
	case "/api/v1/sync/peers":
		if r.Method == "GET" {
			ps, err := e.Peers(ctx)
			answer(w, 200, map[string]any{"peers": ps, "lan_discovered": e.Discovered()}, err)
			return
		}
		if r.Method == "POST" {
			ps, err := e.Store.Peers(ctx)
			if err != nil {
				WriteError(w, err)
				return
			}
			en, eErr := s.entitlement(ctx)
			if eErr != nil {
				WriteError(w, eErr)
				return
			}
			if err := s.requireEntitlement(ctx, "max_sync_peers", len(ps), en.Limits.MaxSyncPeers < 0 || len(ps) < en.Limits.MaxSyncPeers); err != nil {
				WriteError(w, err)
				return
			}
		}
		var req struct {
			api.SyncDeviceDTO
			Key string `json:"shared_key"`
		}
		if !decodeOrErr(w, r, &req) {
			return
		}
		p, err := e.AddPeer(ctx, req.SyncDeviceDTO, req.Key)
		answer(w, 201, map[string]any{"peer": p}, err)
	case "/api/v1/sync/pairing:create":
		v, err := e.CreatePairing(ctx)
		answer(w, 201, v, err)
	case "/api/v1/sync/pairing:claim":
		ps, pErr := e.Store.Peers(ctx)
		if pErr != nil {
			WriteError(w, pErr)
			return
		}
		en, eErr := s.entitlement(ctx)
		if eErr != nil {
			WriteError(w, eErr)
			return
		}
		if err := s.requireEntitlement(ctx, "max_sync_peers", len(ps), en.Limits.MaxSyncPeers < 0 || len(ps) < en.Limits.MaxSyncPeers); err != nil {
			WriteError(w, err)
			return
		}
		var req struct {
			Code     string `json:"pair_code"`
			Endpoint string `json:"endpoint_url"`
		}
		if !decodeOrErr(w, r, &req) {
			return
		}
		v, err := e.ClaimPairing(ctx, req.Endpoint, req.Code)
		answer(w, 201, map[string]any{"peer": v}, err)
	case "/api/v1/sync/pairing:hello":
		v, err := e.Hello(ctx)
		answer(w, 200, v, err)
	case "/api/v1/sync/pairing:accept":
		var req replica.Handshake
		if !decodeOrErr(w, r, &req) {
			return
		}
		v, err := e.Accept(ctx, req)
		answer(w, 201, v, err)
	case "/api/v1/sync/exchange":
		var req api.SyncExchangeRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		if r.Header.Get("X-Weft-Sync-Sig") != "" && r.Header.Get("X-Weft-Device") != req.DeviceID {
			badRequest(w, "device mismatch")
			return
		}
		v, err := e.Exchange(ctx, req)
		answer(w, 200, v, err)
	case "/api/v1/sync/conflicts":
		status := r.URL.Query().Get("status")
		if status != "" && status != "open" && status != "all" {
			badRequest(w, "invalid conflict status")
			return
		}
		v, err := e.Store.Conflicts(ctx, status)
		open := 0
		for _, c := range v {
			if c.Status == "open" {
				open++
			}
		}
		answer(w, 200, map[string]any{"conflicts": v, "open_count": open}, err)
	default:
		id := r.PathValue("id")
		switch {
		case strings.HasPrefix(path, "/api/v1/sync/blobs/"):
			h := r.PathValue("sha256")
			if !cas.IsValidSHA256(h) {
				badRequest(w, "invalid blob hash")
				return
			}
			if r.Method == "PUT" {
				err := e.PutBlob(ctx, h, r.Header.Get("Content-Type"), r.Body)
				answer(w, 200, map[string]any{"sha256": h}, err)
				return
			}
			b, err := e.Store.GetBlob(ctx, h)
			if err != nil {
				WriteError(w, err)
				return
			}
			f, err := e.CAS.OpenObject(h)
			if err != nil {
				WriteError(w, err)
				return
			}
			defer f.Close()
			w.Header().Set("Content-Type", "application/octet-stream")
			w.Header().Set("X-Weft-Blob-Type", b.MIME)
			w.Header().Set("Content-Disposition", "attachment")
			w.Header().Set("ETag", `"`+h+`"`)
			http.ServeContent(w, r, h, b.CreatedAt, f)
		case r.Method == "DELETE":
			err := e.Revoke(ctx, id)
			answer(w, 200, map[string]any{"deleted": err == nil, "id": id}, err)
		case strings.HasPrefix(path, "/api/v1/sync/peers/") && strings.HasSuffix(id, ":sync"):
			v, err := e.Sync(ctx, strings.TrimSuffix(id, ":sync"))
			answer(w, 200, v, err)
		case strings.HasPrefix(path, "/api/v1/sync/conflicts/") && strings.HasSuffix(id, ":resolve"):
			var req struct {
				Strategy string
				Fields   map[string]any `json:"merged_fields"`
			}
			if !decodeOrErr(w, r, &req) {
				return
			}
			c, copyID, err := e.ResolveConflict(ctx, strings.TrimSuffix(id, ":resolve"), req.Strategy, req.Fields)
			out := map[string]any{"conflict": c}
			if copyID != "" {
				out["created_copy_id"] = copyID
			}
			answer(w, 200, out, err)
		default:
			badRequest(w, "unknown sync action")
		}
	}
}

// The opt-in embedded LAN listener exposes only pairing and signed replication.
// It cannot use the implicit local authentication of the desktop Unix socket.
func (s *Server) serveLAN(w http.ResponseWriter, r *http.Request) {
	addr, ok := r.Context().Value(http.LocalAddrContextKey).(net.Addr)
	if !ok || addr.String() != r.Host || r.Header.Get("Origin") != "" {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "invalid LAN request", nil)
		return
	}
	p := r.URL.Path
	pairing := p == "/api/v1/sync/pairing:hello" && r.Method == "GET" || p == "/api/v1/sync/pairing:accept" && r.Method == "POST"
	replication := p == "/api/v1/sync/exchange" && r.Method == "POST" || strings.HasPrefix(p, "/api/v1/sync/blobs/") && cas.IsValidSHA256(strings.TrimPrefix(p, "/api/v1/sync/blobs/")) && (r.Method == "GET" || r.Method == "HEAD" || r.Method == "PUT")
	if !pairing && !(replication && r.Header.Get("X-Weft-Sync-Sig") != "") {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "LAN pairing or signed sync required", nil)
		return
	}
	r = r.Clone(r.Context())
	r.Host = "localhost"
	s.ServeHTTP(w, r)
}
