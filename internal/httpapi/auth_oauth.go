package httpapi

import (
	"context"
	"net/http"
	"strings"

	identity "github.com/yeisme/weft/internal/auth"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	api "github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerIdentity() {
	m := s.mux
	for _, path := range []string{"GET /api/v1/auth/me", "POST /api/v1/auth/users", "POST /api/v1/auth/users/switch", "POST /api/v1/auth/workspaces", "POST /api/v1/auth/workspaces/switch", "POST /api/v1/auth/claim-local"} {
		m.HandleFunc(path, s.handleIdentity)
	}
	m.HandleFunc("GET /api/v1/auth/oauth/providers", s.handleProviders)
	m.HandleFunc("PUT /api/v1/auth/oauth/providers/{provider}", s.handleProviders)
	m.HandleFunc("POST /api/v1/auth/oauth/{action}", s.handleOAuthStart)
	m.HandleFunc("GET /api/v1/auth/oauth/{provider}/callback", s.handleOAuthCallback)
}
func (s *Server) currentIdentity(r *http.Request) identity.Identity {
	if c, err := r.Cookie(SessionCookieName); err == nil && s.auth.ValidateSession(c.Value) {
		s.auth.mu.Lock()
		p, ok := s.auth.profiles[c.Value]
		s.auth.mu.Unlock()
		if ok {
			return p
		}
	}
	return identity.Local()
}
func (s *Server) issueIdentity(w http.ResponseWriter, r *http.Request, v identity.Identity) error {
	id, err := s.auth.IssueSession()
	if err != nil {
		return err
	}
	if c, err := r.Cookie(SessionCookieName); err == nil {
		s.auth.RevokeSession(c.Value)
	}
	s.auth.mu.Lock()
	s.auth.profiles[id] = v
	s.auth.mu.Unlock()
	setSessionCookie(w, r, id)
	return nil
}
func badRequest(w http.ResponseWriter, msg string) {
	writeErrorCode(w, domain.ErrInvalidArgument, msg, nil)
}
func answer(w http.ResponseWriter, status int, value any, err error) {
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, status, value)
}
func (s *Server) handleIdentity(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	ctx := r.Context()
	p := s.currentIdentity(r)
	var req struct {
		ID, Handle, Name, Slug, Role string
		DisplayName                  string `json:"display_name"`
		UserID                       string `json:"user_id"`
		WorkspaceID                  string `json:"workspace_id"`
		Email                        string `json:"email"`
	}
	if r.Method == "POST" && !decodeOrErr(w, r, &req) {
		return
	}
	switch strings.TrimPrefix(r.URL.Path, "/api/v1/auth/") {
	case "me":
		s.identitySummary(w, ctx, st, p)
	case "users":
		if req.Handle == "" {
			req.Handle = req.DisplayName
		}
		if req.DisplayName == "" {
			req.DisplayName = req.Handle
		}
		u, err := st.SaveIdentity(ctx, api.UserDTO{Handle: req.Handle, DisplayName: req.DisplayName, Email: req.Email, Role: req.Role})
		answer(w, 201, map[string]any{"user": u}, err)
	case "workspaces":
		_, err := st.Workspaces(ctx)
		if err != nil {
			WriteError(w, err)
			return
		}
		ws, err := st.NewWorkspace(ctx, p.UserID, req.Name, req.Slug)
		answer(w, 201, map[string]any{"workspace": ws}, err)
	case "claim-local":
		claimLocalData(w, ctx, st, p)
	case "users/switch":
		if req.UserID == "" {
			req.UserID = req.ID
		}
		u, err := st.User(ctx, req.UserID)
		if err != nil {
			WriteError(w, err)
			return
		}
		if u.AuthKind != "local" {
			badRequest(w, "use OAuth to sign in to this identity")
			return
		}
		p.UserID = u.ID
		ws, err := st.Workspace(ctx, p.WorkspaceID)
		if err == nil {
			err = s.issueIdentity(w, r, p)
		}
		answer(w, 200, map[string]any{"user": u, "workspace": ws}, err)
	case "workspaces/switch":
		if req.WorkspaceID == "" {
			req.WorkspaceID = req.ID
		}
		ws, err := st.Workspace(ctx, req.WorkspaceID)
		if err == nil {
			p.WorkspaceID = ws.ID
			err = s.issueIdentity(w, r, p)
		}
		answer(w, 200, map[string]any{"workspace": ws}, err)
	}
}

func (s *Server) identitySummary(w http.ResponseWriter, ctx context.Context, st *store.Store, p identity.Identity) {
	u, err := st.User(ctx, p.UserID)
	if err != nil {
		WriteError(w, err)
		return
	}
	ws, err := st.Workspace(ctx, p.WorkspaceID)
	if err != nil {
		WriteError(w, err)
		return
	}
	users, err := st.Users(ctx)
	if err != nil {
		WriteError(w, err)
		return
	}
	spaces, err := st.Workspaces(ctx)
	if err != nil {
		WriteError(w, err)
		return
	}
	v, err := s.replica.Info(ctx)
	hasUnclaimed, claimErr := st.HasUnclaimedLocal(ctx, p.UserID)
	if err == nil {
		err = claimErr
	}
	answer(w, 200, map[string]any{"user": u, "workspace": ws, "users": users, "workspaces": spaces, "device_id": v.DeviceID, "runtime_mode": v.Mode, "has_unclaimed_local": hasUnclaimed}, err)
}

func claimLocalData(w http.ResponseWriter, ctx context.Context, st *store.Store, p identity.Identity) {
	if p.UserID == identity.LocalOwner {
		badRequest(w, "sign in before claiming local data")
		return
	}
	claim, err := st.ClaimLocal(ctx, p.UserID)
	u, uErr := st.User(ctx, p.UserID)
	if err == nil {
		err = uErr
	}
	ws, wErr := st.Workspace(ctx, p.WorkspaceID)
	if err == nil {
		err = wErr
	}
	answer(w, 200, map[string]any{"claimed": err == nil, "claim": claim, "user": u, "workspace": ws}, err)
}

func (s *Server) handleProviders(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	ctx := r.Context()
	if r.Method == "GET" {
		ps, err := st.OAuthProviders(ctx)
		if err == nil {
			for i := range ps {
				ps[i].HasSecret, err = s.creds.HasToken("oauth-secret-" + ps[i].Provider)
				if err != nil {
					break
				}
			}
		}
		answer(w, 200, map[string]any{"providers": ps}, err)
		return
	}
	s.providerMu.Lock()
	defer s.providerMu.Unlock()
	key := r.PathValue("provider")
	v, err := st.OAuthProvider(ctx, key)
	if err != nil {
		WriteError(w, err)
		return
	}
	req := struct {
		api.OAuthProviderDTO
		Secret *string `json:"client_secret"`
	}{OAuthProviderDTO: v}
	if !decodeOrErr(w, r, &req) {
		return
	}
	v = req.OAuthProviderDTO
	v.ID, v.Provider = key, key
	for _, raw := range []string{v.IssuerURL, v.AuthURL, v.TokenURL, v.UserinfoURL, v.RedirectURI} {
		if raw != "" && !identity.SafeURL(raw) {
			badRequest(w, "invalid provider URL")
			return
		}
	}
	if v.Enabled && (strings.TrimSpace(v.ClientID) == "" || v.RedirectURI == "" || key == "oidc" && v.IssuerURL == "") {
		badRequest(w, "enabled provider requires client ID, redirect URI and OIDC issuer when applicable")
		return
	}
	oldSecret, err := s.creds.GetToken("oauth-secret-" + key)
	if err != nil {
		WriteError(w, err)
		return
	}
	redact := []string{oldSecret}
	if req.Secret != nil {
		redact = append(redact, *req.Secret)
	}
	if err := domain.ValidatePublicData(v, redact...); err != nil {
		WriteError(w, err)
		return
	}
	if req.Secret != nil {
		if err = s.creds.SetToken("oauth-secret-"+key, *req.Secret); err != nil {
			WriteError(w, err)
			return
		}
	}
	v, err = st.SaveOAuthProvider(ctx, v)
	if err != nil && req.Secret != nil {
		if restore := s.creds.SetToken("oauth-secret-"+key, oldSecret); restore != nil {
			err = restore
		}
	}
	if err == nil {
		v.HasSecret, err = s.creds.HasToken("oauth-secret-" + key)
	}
	answer(w, 200, map[string]any{"provider": v}, err)
}
func (s *Server) handleOAuthStart(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	key, ok := strings.CutSuffix(r.PathValue("action"), ":start")
	if !ok {
		badRequest(w, "unknown OAuth action")
		return
	}
	p, err := st.OAuthProvider(r.Context(), key)
	if err != nil {
		WriteError(w, err)
		return
	}
	browser, err := GenerateRandomToken()
	if err != nil {
		WriteError(w, err)
		return
	}
	result, err := s.oauth.Start(r.Context(), p, browser)
	if err == nil {
		http.SetCookie(w, &http.Cookie{Name: "weft_oauth_" + key, Value: browser, Path: "/api/v1/auth/oauth/", HttpOnly: true, Secure: r.TLS != nil, SameSite: http.SameSiteLaxMode, MaxAge: 600})
	}
	answer(w, 200, result, err)
}
func (s *Server) handleOAuthCallback(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	ctx := r.Context()
	key := r.PathValue("provider")
	c, err := r.Cookie("weft_oauth_" + key)
	if err != nil {
		badRequest(w, "authorization cookie required")
		return
	}
	p, err := st.OAuthProvider(ctx, key)
	if err != nil || !p.Enabled {
		badRequest(w, "provider unavailable")
		return
	}
	u, tokens, err := s.oauth.Callback(ctx, p, r.URL.Query().Get("state"), c.Value, r.URL.Query().Get("code"))
	if err != nil {
		WriteError(w, err)
		return
	}
	u, err = st.SaveIdentity(ctx, u)
	if err == nil {
		err = s.oauth.StoreTokens(u.ID, tokens)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	ws, err := st.Workspace(ctx, identity.DefaultWorkspace)
	if err == nil {
		err = s.issueIdentity(w, r, identity.Identity{UserID: u.ID, WorkspaceID: ws.ID})
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: c.Name, Path: "/api/v1/auth/oauth/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: r.TLS != nil})
	w.Header().Set("Referrer-Policy", "no-referrer")
	if strings.Contains(r.Header.Get("Accept"), "text/html") {
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	WriteJSON(w, 200, map[string]any{"user": u, "workspace": ws, "session_issued": true})
}
