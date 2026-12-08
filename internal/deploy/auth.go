// Package deploy implements dual-channel authentication (local CLI OAuth + 0600
// token vault), static bilingual showcase/hub compilation, offline deploy ZIP
// bundling, and 1-click deployment for Vercel and Cloudflare Pages.
package deploy

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	CredKeyVercel     = "deploy-vercel"
	CredKeyCloudflare = "deploy-cloudflare"

	DefaultVercelAPIBase     = "https://api.vercel.com"
	DefaultCloudflareAPIBase = "https://api.cloudflare.com"

	VercelTokenCreateURL     = "https://vercel.com/account/tokens"
	CloudflareTokenCreateURL = "https://dash.cloudflare.com/profile/api-tokens"
)

var (
	reOAuthURL  = regexp.MustCompile(`https://[^\s"'<>)\]]+`)
	reUserCode  = regexp.MustCompile(`\b[A-Z0-9]{4}-[A-Z0-9]{4}\b`)
	reTomlToken = regexp.MustCompile(`(?m)^\s*oauth_token\s*=\s*"([^"]+)"`)
)

// Config configures the deploy Engine. All external endpoints and OS probes are
// injectable so unit tests run hermetically with httptest servers.
type Config struct {
	Store             *store.Store
	Vault             *ingest.Service
	Creds             *agent.Credentials
	Hub               events.Publisher
	DataDir           string
	HTTPClient        *http.Client
	VercelAPIBase     string
	CloudflareAPIBase string
	LookPath          func(file string) (string, error)
	UserHomeDir       func() (string, error)
	UserConfigDir     func() (string, error)
	Getenv            func(key string) string
}

type cachedAccountMeta struct {
	AccountLabel      string                      `json:"account_label,omitempty"`
	Accounts          []apitypes.DeployAccountDTO `json:"accounts,omitempty"`
	SelectedAccountID string                      `json:"selected_account_id,omitempty"`
}

type cachedCLIInfo struct {
	Installed bool
	Version   string
	CheckedAt time.Time
}

// Engine coordinates provider auth detection, static site compilation, and deployments.
type Engine struct {
	store             *store.Store
	vault             *ingest.Service
	creds             *agent.Credentials
	hub               events.Publisher
	dataDir           string
	httpClient        *http.Client
	vercelAPIBase     string
	cloudflareAPIBase string
	lookPath          func(string) (string, error)
	userHomeDir       func() (string, error)
	userConfigDir     func() (string, error)
	getenv            func(string) string

	mu          sync.Mutex
	accountMeta map[string]cachedAccountMeta
	cliCache    map[string]cachedCLIInfo
	loginCancel map[string]context.CancelFunc
}

func NewEngine(cfg Config) *Engine {
	hc := cfg.HTTPClient
	if hc == nil {
		hc = &http.Client{Timeout: 30 * time.Second}
	}
	vBase := strings.TrimRight(strings.TrimSpace(cfg.VercelAPIBase), "/")
	if vBase == "" {
		vBase = DefaultVercelAPIBase
	}
	cfBase := strings.TrimRight(strings.TrimSpace(cfg.CloudflareAPIBase), "/")
	if cfBase == "" {
		cfBase = DefaultCloudflareAPIBase
	}
	lp := cfg.LookPath
	if lp == nil {
		lp = exec.LookPath
	}
	hd := cfg.UserHomeDir
	if hd == nil {
		hd = os.UserHomeDir
	}
	cd := cfg.UserConfigDir
	if cd == nil {
		cd = os.UserConfigDir
	}
	ge := cfg.Getenv
	if ge == nil {
		ge = os.Getenv
	}
	st := cfg.Store
	if st == nil && cfg.Vault != nil {
		st = cfg.Vault.Store()
	}
	e := &Engine{
		store:             st,
		vault:             cfg.Vault,
		creds:             cfg.Creds,
		hub:               cfg.Hub,
		dataDir:           strings.TrimSpace(cfg.DataDir),
		httpClient:        hc,
		vercelAPIBase:     vBase,
		cloudflareAPIBase: cfBase,
		lookPath:          lp,
		userHomeDir:       hd,
		userConfigDir:     cd,
		getenv:            ge,
		accountMeta:       make(map[string]cachedAccountMeta),
		cliCache:          make(map[string]cachedCLIInfo),
		loginCancel:       make(map[string]context.CancelFunc),
	}
	e.loadAccountPrefs()
	return e
}

func credKeyForProvider(provider string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(provider)) {
	case string(domain.DeployProviderVercel):
		return CredKeyVercel, nil
	case string(domain.DeployProviderCloudflare):
		return CredKeyCloudflare, nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, "provider must be 'vercel' or 'cloudflare'")
	}
}

func (e *Engine) prefsPath() string {
	if e.dataDir == "" {
		return ""
	}
	return filepath.Join(e.dataDir, "deploy_accounts.json")
}

func (e *Engine) loadAccountPrefs() {
	p := e.prefsPath()
	if p == "" {
		return
	}
	raw, err := os.ReadFile(p)
	if err != nil {
		return
	}
	var m map[string]cachedAccountMeta
	if json.Unmarshal(raw, &m) == nil && m != nil {
		e.mu.Lock()
		e.accountMeta = m
		e.mu.Unlock()
	}
}

func (e *Engine) saveAccountPrefsLocked() {
	p := e.prefsPath()
	if p == "" {
		return
	}
	_ = os.MkdirAll(filepath.Dir(p), 0o700)
	if raw, err := json.MarshalIndent(e.accountMeta, "", "  "); err == nil {
		_ = os.WriteFile(p, raw, 0o600)
	}
}

func (e *Engine) detectCLI(provider string) (installed bool, version string, cmdName string) {
	cmdName = "vercel"
	if provider == string(domain.DeployProviderCloudflare) {
		cmdName = "wrangler"
	}
	e.mu.Lock()
	if c, ok := e.cliCache[provider]; ok && time.Since(c.CheckedAt) < 30*time.Second {
		e.mu.Unlock()
		return c.Installed, c.Version, cmdName
	}
	e.mu.Unlock()

	bin, err := e.lookPath(cmdName)
	if err != nil || strings.TrimSpace(bin) == "" {
		e.mu.Lock()
		e.cliCache[provider] = cachedCLIInfo{Installed: false, CheckedAt: time.Now()}
		e.mu.Unlock()
		return false, "", cmdName
	}

	// Best-effort version probe with tight timeout.
	ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	defer cancel()
	out, _ := exec.CommandContext(ctx, bin, "--version").CombinedOutput()
	ver := firstCleanVersionLine(string(out))

	e.mu.Lock()
	e.cliCache[provider] = cachedCLIInfo{Installed: true, Version: ver, CheckedAt: time.Now()}
	e.mu.Unlock()
	return true, ver, cmdName
}

func firstCleanVersionLine(raw string) string {
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if len(line) > 48 {
			line = line[:48]
		}
		return domain.RedactSensitiveText(line)
	}
	return ""
}

func (e *Engine) readVercelCLIToken() string {
	candidates := []string{}
	if cfgDir, err := e.userConfigDir(); err == nil && cfgDir != "" {
		candidates = append(candidates, filepath.Join(cfgDir, "com.vercel.cli", "auth.json"))
	}
	if homeDir, err := e.userHomeDir(); err == nil && homeDir != "" {
		candidates = append(candidates,
			filepath.Join(homeDir, ".local", "share", "com.vercel.cli", "auth.json"),
			filepath.Join(homeDir, ".vercel", "auth.json"),
		)
	}
	for _, p := range candidates {
		raw, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		var doc struct {
			Token string `json:"token"`
		}
		if json.Unmarshal(raw, &doc) == nil && strings.TrimSpace(doc.Token) != "" {
			return strings.TrimSpace(doc.Token)
		}
	}
	return ""
}

func (e *Engine) hasWranglerCLISession() bool {
	candidates := []string{}
	if cfgDir, err := e.userConfigDir(); err == nil && cfgDir != "" {
		candidates = append(candidates, filepath.Join(cfgDir, ".wrangler", "config", "default.toml"))
	}
	if homeDir, err := e.userHomeDir(); err == nil && homeDir != "" {
		candidates = append(candidates,
			filepath.Join(homeDir, ".wrangler", "config", "default.toml"),
			filepath.Join(homeDir, ".config", ".wrangler", "config", "default.toml"),
		)
	}
	for _, p := range candidates {
		raw, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		if m := reTomlToken.FindSubmatch(raw); len(m) == 2 && strings.TrimSpace(string(m[1])) != "" {
			return true
		}
	}
	return false
}

// resolveAuth resolves a provider's active token and auth source without ever exposing tokens in DTOs.
func (e *Engine) resolveAuth(provider string) (token string, source string, hasCLISession bool) {
	key, err := credKeyForProvider(provider)
	if err != nil {
		return "", "none", false
	}
	if e.creds != nil {
		if tok, err := e.creds.GetToken(key); err == nil && strings.TrimSpace(tok) != "" {
			return strings.TrimSpace(tok), "token", false
		}
	}
	envName := "VERCEL_TOKEN"
	if provider == string(domain.DeployProviderCloudflare) {
		envName = "CLOUDFLARE_API_TOKEN"
	}
	if tok := strings.TrimSpace(e.getenv(envName)); tok != "" {
		return tok, "env", false
	}
	if provider == string(domain.DeployProviderVercel) {
		if tok := e.readVercelCLIToken(); tok != "" {
			return tok, "cli", true
		}
		return "", "none", false
	}
	if e.hasWranglerCLISession() {
		return "", "cli", true
	}
	return "", "none", false
}

// ListProviders returns sanitized status objects for both Vercel and Cloudflare.
func (e *Engine) ListProviders(_ context.Context) []apitypes.DeployProviderStatusDTO {
	return []apitypes.DeployProviderStatusDTO{
		e.providerStatus(string(domain.DeployProviderVercel)),
		e.providerStatus(string(domain.DeployProviderCloudflare)),
	}
}

func (e *Engine) providerStatus(provider string) apitypes.DeployProviderStatusDTO {
	cliInstalled, cliVer, cliCmd := e.detectCLI(provider)
	tok, src, hasCLI := e.resolveAuth(provider)
	connected := tok != "" || hasCLI

	tokenURL := VercelTokenCreateURL
	if provider == string(domain.DeployProviderCloudflare) {
		tokenURL = CloudflareTokenCreateURL
	}

	e.mu.Lock()
	meta := e.accountMeta[provider]
	e.mu.Unlock()

	accounts := meta.Accounts
	if accounts == nil {
		accounts = []apitypes.DeployAccountDTO{}
	}
	label := meta.AccountLabel
	selectedID := meta.SelectedAccountID
	if !connected {
		accounts = []apitypes.DeployAccountDTO{}
		label = ""
		selectedID = ""
	} else if label == "" {
		switch src {
		case "cli":
			if provider == string(domain.DeployProviderVercel) {
				label = "Vercel CLI Session"
			} else {
				label = "Wrangler CLI Session"
			}
		case "env":
			label = "Environment Token"
		case "token":
			label = "Saved API Token"
		}
	}

	return apitypes.DeployProviderStatusDTO{
		Provider:          provider,
		Connected:         connected,
		AuthSource:        src,
		CLIInstalled:      cliInstalled,
		CLIVersion:        cliVer,
		CLICommand:        cliCmd,
		AccountLabel:      label,
		Accounts:          accounts,
		SelectedAccountID: selectedID,
		TokenCreateURL:    tokenURL,
		CheckedAt:         time.Now().UTC().Format(time.RFC3339),
	}
}

// ConnectProvider verifies a Vercel or Cloudflare API token against the live API,
// persists it exclusively in the 0600 provider_credentials.json vault, and returns
// the verified, token-free DeployProviderStatusDTO.
func (e *Engine) ConnectProvider(ctx context.Context, provider, rawToken, preferredAccountID string) (apitypes.DeployProviderStatusDTO, error) {
	prov := strings.ToLower(strings.TrimSpace(provider))
	credKey, err := credKeyForProvider(prov)
	if err != nil {
		return apitypes.DeployProviderStatusDTO{}, err
	}
	tok := strings.TrimSpace(rawToken)
	prefAcc := strings.TrimSpace(preferredAccountID)
	if tok == "" {
		// Allow switching selected_account_id when already connected without re-submitting token.
		existingTok, _, hasCLI := e.resolveAuth(prov)
		if (existingTok != "" || hasCLI) && prefAcc != "" {
			e.mu.Lock()
			meta := e.accountMeta[prov]
			meta.SelectedAccountID = prefAcc
			for _, a := range meta.Accounts {
				if a.ID == prefAcc && a.Name != "" {
					meta.AccountLabel = a.Name
					break
				}
			}
			e.accountMeta[prov] = meta
			e.saveAccountPrefsLocked()
			e.mu.Unlock()
			return e.providerStatus(prov), nil
		}
		return apitypes.DeployProviderStatusDTO{}, domain.NewError(domain.ErrInvalidArgument, "API token is required")
	}
	if strings.ContainsAny(tok, "\r\n\x00") {
		return apitypes.DeployProviderStatusDTO{}, domain.NewError(domain.ErrInvalidArgument, "API token contains invalid control characters")
	}

	var meta cachedAccountMeta
	switch prov {
	case string(domain.DeployProviderVercel):
		meta, err = e.verifyVercelToken(ctx, tok, prefAcc)
	case string(domain.DeployProviderCloudflare):
		meta, err = e.verifyCloudflareToken(ctx, tok, prefAcc)
	}
	if err != nil {
		return apitypes.DeployProviderStatusDTO{}, err
	}

	if e.creds == nil {
		return apitypes.DeployProviderStatusDTO{}, domain.NewError(domain.ErrDaemonRequired, "credential store unavailable")
	}
	if err := e.creds.SetToken(credKey, tok); err != nil {
		return apitypes.DeployProviderStatusDTO{}, err
	}

	e.mu.Lock()
	e.accountMeta[prov] = meta
	e.saveAccountPrefsLocked()
	e.mu.Unlock()

	return e.providerStatus(prov), nil
}

// DisconnectProvider removes the stored token for a provider from the 0600 credential store.
func (e *Engine) DisconnectProvider(provider string) (apitypes.DisconnectDeployProviderResponse, error) {
	prov := strings.ToLower(strings.TrimSpace(provider))
	credKey, err := credKeyForProvider(prov)
	if err != nil {
		return apitypes.DisconnectDeployProviderResponse{}, err
	}
	if e.creds != nil {
		if err := e.creds.DeleteToken(credKey); err != nil {
			return apitypes.DisconnectDeployProviderResponse{}, err
		}
	}
	e.mu.Lock()
	delete(e.accountMeta, prov)
	e.saveAccountPrefsLocked()
	e.mu.Unlock()

	return apitypes.DisconnectDeployProviderResponse{
		Disconnected: true,
		Provider:     prov,
	}, nil
}

func (e *Engine) verifyVercelToken(ctx context.Context, tok, preferredAccountID string) (cachedAccountMeta, error) {
	userBody, status, err := e.doBearerJSON(ctx, http.MethodGet, e.vercelAPIBase+"/v2/user", tok, nil)
	if err != nil {
		return cachedAccountMeta{}, sanitizeTokenErr(err, tok)
	}
	if status < 200 || status >= 300 {
		return cachedAccountMeta{}, domain.NewError(domain.ErrValidationFailed, fmt.Sprintf("Vercel token verification failed (HTTP %d)", status))
	}
	var userResp struct {
		User struct {
			ID       string `json:"id"`
			Username string `json:"username"`
			Name     string `json:"name"`
			Email    string `json:"email"`
		} `json:"user"`
	}
	if err := json.Unmarshal(userBody, &userResp); err != nil {
		return cachedAccountMeta{}, domain.NewError(domain.ErrValidationFailed, "unexpected Vercel user response")
	}
	label := firstNonEmpty(userResp.User.Username, userResp.User.Name, userResp.User.Email, "Vercel Account")
	accounts := []apitypes.DeployAccountDTO{
		{ID: "", Name: label + " (Personal)"},
	}

	// Best-effort team listing.
	if teamBody, tStatus, tErr := e.doBearerJSON(ctx, http.MethodGet, e.vercelAPIBase+"/v2/teams", tok, nil); tErr == nil && tStatus >= 200 && tStatus < 300 {
		var teamsResp struct {
			Teams []struct {
				ID   string `json:"id"`
				Slug string `json:"slug"`
				Name string `json:"name"`
			} `json:"teams"`
		}
		if json.Unmarshal(teamBody, &teamsResp) == nil {
			for _, tm := range teamsResp.Teams {
				if strings.TrimSpace(tm.ID) == "" {
					continue
				}
				accounts = append(accounts, apitypes.DeployAccountDTO{
					ID:   tm.ID,
					Name: firstNonEmpty(tm.Name, tm.Slug, tm.ID),
				})
			}
		}
	}

	selected := ""
	if preferredAccountID != "" {
		for _, a := range accounts {
			if a.ID == preferredAccountID {
				selected = a.ID
				break
			}
		}
	}
	return cachedAccountMeta{
		AccountLabel:      label,
		Accounts:          accounts,
		SelectedAccountID: selected,
	}, nil
}

func (e *Engine) verifyCloudflareToken(ctx context.Context, tok, preferredAccountID string) (cachedAccountMeta, error) {
	vBody, status, err := e.doBearerJSON(ctx, http.MethodGet, e.cloudflareAPIBase+"/client/v4/user/tokens/verify", tok, nil)
	if err != nil {
		return cachedAccountMeta{}, sanitizeTokenErr(err, tok)
	}
	if status < 200 || status >= 300 {
		return cachedAccountMeta{}, domain.NewError(domain.ErrValidationFailed, fmt.Sprintf("Cloudflare token verification failed (HTTP %d)", status))
	}
	var verifyResp struct {
		Success bool `json:"success"`
		Result  struct {
			ID     string `json:"id"`
			Status string `json:"status"`
		} `json:"result"`
	}
	if err := json.Unmarshal(vBody, &verifyResp); err != nil || !verifyResp.Success || (verifyResp.Result.Status != "" && verifyResp.Result.Status != "active") {
		return cachedAccountMeta{}, domain.NewError(domain.ErrValidationFailed, "Cloudflare API token is inactive or invalid")
	}

	accounts := []apitypes.DeployAccountDTO{}
	if aBody, aStatus, aErr := e.doBearerJSON(ctx, http.MethodGet, e.cloudflareAPIBase+"/client/v4/accounts?per_page=50", tok, nil); aErr == nil && aStatus >= 200 && aStatus < 300 {
		var accResp struct {
			Success bool `json:"success"`
			Result  []struct {
				ID   string `json:"id"`
				Name string `json:"name"`
			} `json:"result"`
		}
		if json.Unmarshal(aBody, &accResp) == nil && accResp.Success {
			for _, a := range accResp.Result {
				if strings.TrimSpace(a.ID) == "" {
					continue
				}
				accounts = append(accounts, apitypes.DeployAccountDTO{
					ID:   a.ID,
					Name: firstNonEmpty(a.Name, a.ID),
				})
			}
		}
	}

	selected := ""
	label := "Cloudflare Account"
	if len(accounts) > 0 {
		selected = accounts[0].ID
		label = accounts[0].Name
		if preferredAccountID != "" {
			for _, a := range accounts {
				if a.ID == preferredAccountID {
					selected = a.ID
					label = a.Name
					break
				}
			}
		}
	}
	return cachedAccountMeta{
		AccountLabel:      label,
		Accounts:          accounts,
		SelectedAccountID: selected,
	}, nil
}

// StartCLILogin starts a non-blocking `vercel login` or `wrangler login` flow when
// the CLI is installed, parsing OAuth verification URLs/codes and streaming
// `deploy.progress` SSE updates, or returns a clear guided fallback if missing.
func (e *Engine) StartCLILogin(ctx context.Context, provider string) (apitypes.CLILoginResponse, error) {
	prov := strings.ToLower(strings.TrimSpace(provider))
	if _, err := credKeyForProvider(prov); err != nil {
		return apitypes.CLILoginResponse{}, err
	}
	cmdName, installHint := "vercel", "npm i -g vercel && vercel login"
	if prov == string(domain.DeployProviderCloudflare) {
		cmdName, installHint = "wrangler", "npm i -g wrangler && wrangler login"
	}

	bin, err := e.lookPath(cmdName)
	if err != nil || strings.TrimSpace(bin) == "" {
		return apitypes.CLILoginResponse{
			Provider:     prov,
			Started:      false,
			CLIInstalled: false,
			CommandHint:  installHint,
			Status:       "cli_missing",
			Message:      fmt.Sprintf("%s CLI is not installed in PATH. Install it (`%s`) or paste an API Token instead.", cmdName, installHint),
		}, nil
	}

	// Cancel any previous in-flight login process for the same provider.
	e.mu.Lock()
	if prev := e.loginCancel[prov]; prev != nil {
		prev()
	}
	runCtx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	e.loginCancel[prov] = cancel
	e.mu.Unlock()

	cmd := exec.CommandContext(runCtx, bin, "login")
	pr, pw := io.Pipe()
	cmd.Stdout = pw
	cmd.Stderr = pw

	if err := cmd.Start(); err != nil {
		cancel()
		_ = pr.Close()
		_ = pw.Close()
		return apitypes.CLILoginResponse{
			Provider:     prov,
			Started:      false,
			CLIInstalled: true,
			CommandHint:  cmdName + " login",
			Status:       "failed",
			Message:      domain.RedactSensitiveText(fmt.Sprintf("Failed to launch %s login: %v", cmdName, err)),
		}, nil
	}

	type discovered struct {
		url  string
		code string
	}
	foundCh := make(chan discovered, 1)
	doneCh := make(chan error, 1)

	go func() {
		defer pr.Close()
		sc := bufio.NewScanner(pr)
		var urlHit, codeHit string
		sent := false
		for sc.Scan() {
			line := domain.RedactSensitiveText(strings.TrimSpace(sc.Text()))
			if line == "" {
				continue
			}
			if u := reOAuthURL.FindString(line); u != "" && urlHit == "" {
				urlHit = strings.TrimRight(u, ".,;:")
			}
			if c := reUserCode.FindString(line); c != "" && codeHit == "" {
				codeHit = c
			}
			e.emitProgress(context.Background(), map[string]any{
				"provider":  prov,
				"step":      "cli_login",
				"status":    "awaiting_browser",
				"login_url": urlHit,
				"user_code": codeHit,
				"message":   line,
			})
			if urlHit != "" && !sent {
				sent = true
				select {
				case foundCh <- discovered{url: urlHit, code: codeHit}:
				default:
				}
			}
		}
	}()

	go func() {
		waitErr := cmd.Wait()
		_ = pw.Close()
		cancel()
		e.mu.Lock()
		delete(e.loginCancel, prov)
		delete(e.cliCache, prov)
		e.mu.Unlock()
		if waitErr == nil {
			e.emitProgress(context.Background(), map[string]any{
				"provider": prov,
				"step":     "cli_login",
				"status":   "connected",
				"message":  fmt.Sprintf("%s CLI login completed", cmdName),
			})
		} else if !errors.Is(runCtx.Err(), context.Canceled) {
			e.emitProgress(context.Background(), map[string]any{
				"provider": prov,
				"step":     "cli_login",
				"status":   "failed",
				"message":  domain.RedactSensitiveText(fmt.Sprintf("%s login exited: %v", cmdName, waitErr)),
			})
		}
		doneCh <- waitErr
	}()

	resp := apitypes.CLILoginResponse{
		Provider:     prov,
		Started:      true,
		CLIInstalled: true,
		CommandHint:  cmdName + " login",
		Status:       "awaiting_browser",
		Message:      fmt.Sprintf("Started `%s login`. Complete authentication in your browser.", cmdName),
	}

	timer := time.NewTimer(2200 * time.Millisecond)
	defer timer.Stop()
	select {
	case d := <-foundCh:
		resp.LoginURL = d.url
		resp.UserCode = d.code
	case waitErr := <-doneCh:
		if waitErr == nil {
			resp.Status = "connected"
			resp.Message = fmt.Sprintf("%s CLI session authenticated.", cmdName)
		} else {
			resp.Started = false
			resp.Status = "failed"
			resp.Message = fmt.Sprintf("Run `%s login` in your terminal or connect with an API token.", cmdName)
		}
	case <-timer.C:
	case <-ctx.Done():
	}

	return resp, nil
}

func (e *Engine) doBearerJSON(ctx context.Context, method, endpoint, token string, body io.Reader) ([]byte, int, error) {
	req, err := http.NewRequestWithContext(ctx, method, endpoint, body)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := e.httpClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	return raw, resp.StatusCode, nil
}

func (e *Engine) emitProgress(ctx context.Context, payload map[string]any) {
	if e.hub != nil {
		_, _ = e.hub.Publish(ctx, domain.EventDeployProgress, payload)
	}
}

func sanitizeTokenErr(err error, tok string) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	if tok != "" {
		msg = strings.ReplaceAll(msg, tok, "[REDACTED]")
	}
	return domain.NewError(domain.ErrValidationFailed, domain.RedactSensitiveText(msg))
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}
